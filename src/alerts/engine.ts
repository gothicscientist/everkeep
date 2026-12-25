/**
 * Calm retention & operations email alert engine (Design Board 004):
 * - Immediate "Saving stopped" alert when the Ring link ends, or Google Drive disconnects or
 *   fills up (deduped).
 * - 15-minute double-check "Camera offline" alert with multi-camera coalescing (Wi-Fi first)
 *   and at most one offline email a day, or a week if the customer prefers that.
 * - Single "Camera back online" recovery email (only if an offline alert went out).
 * - One "first clip saved" email per customer, ever. It is routine, so it shares the daily limit.
 * - Monthly Backup Health Digest per completed calendar month in the customer's time zone,
 *   omitting "past 180 days" in month 1 and stating the exact date the first clip turns 180 days old.
 */
import type { DriveDestination } from '../drive/destination.js';
import type { EmailTransport } from '../email/ses.js';
import {
  renderBackOnlineEmail,
  renderFirstClipSavedEmail,
  renderMonthlyDigestEmail,
  renderOfflineGapEmail,
  renderRingLinkEndedEmail,
  renderSavingStoppedEmail,
} from '../email/templates.js';
import type { Logger } from '../log.js';
import { DEFAULT_TIME_ZONE } from '../routes/account.js';
import { RING_KEEPS_MS } from '../routes/archive.js';
import type {
  AlertKind,
  CameraRecord,
  ClipRecord,
  OfflineGap,
  RingConnection,
  Stores,
  User,
} from '../store/types.js';
import { dateAndTime, timeRanges } from '../time.js';
import { noPlace, readPlace, savingState } from '../ui/cameraSaving.js';
import { formatDuration, offlineNotes } from './offlineNotes.js';
import type { UnsubscribeCategory, UnsubscribeTokens } from './unsubscribe.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const OFFLINE_CONFIRM_MS = 15 * MINUTE_MS;
const OFFLINE_GROUP_WINDOW_MS = 15 * MINUTE_MS;
/**
 * The first clip is news for a few days. This leaves room for the daily limit, and keeps
 * the email from customers whose first clip was saved long before it existed.
 */
const FIRST_CLIP_NEWS_MS = 3 * DAY_MS;

export interface AlertEngineDeps {
  stores: Stores;
  drive?: DriveDestination;
  email?: EmailTransport;
  unsubscribe: UnsubscribeTokens;
  publicBaseUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
  /** Whether Ring answered the latest question about this plan. Undefined after a restart. */
  planAnswered: (accountId: string) => boolean | undefined;
  logger: Logger;
  now?: () => number;
}

export interface AlertRunResult {
  sent: number;
}

function formatGapWindow(gap: OfflineGap, timeZone: string): string {
  const start = dateAndTime(gap.startedAt, timeZone);
  if (gap.endedAt === undefined) return start.time;
  const end = dateAndTime(gap.endedAt, timeZone);
  const sameDay = start.date === end.date;
  return sameDay ? `${start.time} to ${end.time}` : `${start.date} ${start.time} to ${end.date} ${end.time}`;
}

/** Local YYYY, MM (1..12) for `at` in `timeZone`. */
function localYearMonth(at: number, timeZone: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(at);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return { year, month };
}

function previousMonth(year: number, month: number): {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
} {
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const mm = String(prevMonth).padStart(2, '0');
  const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const dd = String(lastDay).padStart(2, '0');
  const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' }).format(
    Date.UTC(prevYear, prevMonth - 1, 15),
  );
  return {
    key: `${prevYear}-${mm}`,
    label,
    fromDate: `${prevYear}-${mm}-01`,
    toDate: `${prevYear}-${mm}-${dd}`,
  };
}

function isCameraInPlan(
  camera: CameraRecord,
  coverage: { deviceIds: string[]; locationIds: string[]; expiresAt: number }[],
  at: number,
): boolean {
  return coverage.some(
    (entry) =>
      entry.expiresAt > at &&
      (entry.deviceIds.includes(camera.deviceId) ||
        (camera.locationId !== undefined && entry.locationIds.includes(camera.locationId))),
  );
}

function explainFailure(clips: ClipRecord[], timeZone: string): string | undefined {
  const failed = clips.filter((c) => c.status === 'not_saved');
  if (failed.length === 0) return undefined;
  const counts = new Map<string, { count: number; latestAt: number }>();
  for (const clip of failed) {
    const key = clip.reason ?? 'failed';
    const prev = counts.get(key);
    counts.set(key, {
      count: (prev?.count ?? 0) + 1,
      latestAt: Math.max(prev?.latestAt ?? 0, clip.eventTime),
    });
  }
  const top = [...counts.entries()].sort((a, b) => b[1].count - a[1].count)[0];
  if (!top) return undefined;
  const [reason, info] = top;
  const onDate = dateAndTime(info.latestAt, timeZone).date;
  switch (reason) {
    case 'storage_full':
      return `Google Drive was full on ${onDate}.`;
    case 'relink_needed':
      return `Ring needed to be reconnected on ${onDate}.`;
    case 'encrypted':
      return 'Video encryption was turned on for a camera.';
    case 'no_destination':
      return 'Google Drive was not connected yet.';
    default:
      return undefined;
  }
}

export function createAlertEngine(deps: AlertEngineDeps) {
  const now = deps.now ?? Date.now;
  let running: Promise<AlertRunResult> | undefined;

  function stopUrlFor(userId: string, category: UnsubscribeCategory): string {
    const token = deps.unsubscribe.issue(userId, category);
    return `${deps.publicBaseUrl}/alerts/unsubscribe?token=${encodeURIComponent(token)}`;
  }

  /** Ring no longer accepts our access, so nothing is saved until the customer links again. */
  async function processEndedLink(
    { accountId, linkedAt }: RingConnection,
    user: User,
    at: number,
  ): Promise<number> {
    if (!deps.email) return 0;
    if (!(await deps.stores.alerts.getPrefs(user.id)).savingStopped) return 0;
    // The plan cannot be read any more, so what counts is what Ring said last.
    const billing = await deps.stores.billing.get(accountId);
    const paid = billing?.coverage.some(
      ({ expiresAt, deviceIds, locationIds }) =>
        expiresAt > billing.updatedAt && deviceIds.length + locationIds.length > 0,
    );
    if (!paid) return 0;
    const dedupeKey = `ring_link_ended:${linkedAt}`;
    if (await deps.stores.alerts.hasDelivered(accountId, 'saving_stopped', dedupeKey)) return 0;

    const rendered = renderRingLinkEndedEmail({
      emailsUrl: `${deps.publicBaseUrl}/settings/emails`,
      stopUrl: stopUrlFor(user.id, 'saving_stopped'),
      companyName: deps.companyName,
      postalAddress: deps.postalAddress,
      pc: deps.pc,
    });
    await deps.email.send({
      to: user.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      headers: rendered.headers,
    });
    await deps.stores.alerts.recordDelivery({
      accountId,
      kind: 'saving_stopped',
      dedupeKey,
      sentAt: at,
      data: { reason: 'ring_link_ended' },
    });
    return 1;
  }

  /** Whether any of these routine emails went out in the last day, or in `within`. */
  async function sentLately(
    accountIds: string[],
    kinds: AlertKind[],
    at: number,
    within = DAY_MS,
  ): Promise<boolean> {
    for (const accountId of accountIds) {
      for (const kind of kinds) {
        const last = await deps.stores.alerts.latestDelivery(accountId, kind);
        if (last && at - last.sentAt < within) return true;
      }
    }
    return false;
  }

  /** Tells a customer once, ever, that saving to Google Drive works. The caller checks the plan. */
  async function processFirstClip(accountId: string, user: User, at: number): Promise<number> {
    if (!deps.email) return 0;
    // One email per customer, also with a second Ring account.
    const accountIds = (await deps.stores.connections.listByUser(user.id)).map((c) => c.accountId);
    for (const id of accountIds) {
      if (await deps.stores.alerts.latestDelivery(id, 'first_clip_saved')) return 0;
    }
    // It says that new clips are saved automatically, so that has to be true now.
    if ((await deps.stores.drive.get(accountId))?.status !== 'active') return 0;
    if (await deps.stores.clips.waitingForSpace(accountId, at - 3 * DAY_MS)) return 0;

    const clip = await deps.stores.clips.firstInDrive(accountId);
    if (!clip) return 0;
    const savedAt = clip.saved?.files?.[0]?.savedAt ?? clip.eventTime;
    if (at - savedAt > FIRST_CLIP_NEWS_MS) return 0;
    if (await sentLately(accountIds, ['offline_alert', 'back_online', 'monthly_digest'], at)) return 0;

    const camera = (await deps.stores.cameras.list([accountId])).find(
      (c) => c.deviceId === clip.deviceId,
    );
    const { date, time } = dateAndTime(clip.eventTime, user.timeZone ?? DEFAULT_TIME_ZONE);
    const rendered = renderFirstClipSavedEmail({
      camera: camera?.name ?? clip.deviceName ?? 'Camera',
      timeText: `${date}, ${time}`,
      openUrl: `${deps.publicBaseUrl}/clips`,
      emailsUrl: `${deps.publicBaseUrl}/settings/emails`,
      stopUrl: stopUrlFor(user.id, 'all'),
      companyName: deps.companyName,
      postalAddress: deps.postalAddress,
    });
    await deps.email.send({
      to: user.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      headers: rendered.headers,
    });
    await deps.stores.alerts.recordDelivery({
      accountId,
      kind: 'first_clip_saved',
      dedupeKey: 'once',
      sentAt: at,
    });
    return 1;
  }

  async function processAccount(
    connection: RingConnection,
    user: User,
    at: number,
  ): Promise<number> {
    if (!deps.email) return 0;
    const accountId = connection.accountId;
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const billing = await deps.stores.billing.get(accountId);
    const activeCoverage = (billing?.coverage ?? []).filter((c) => c.expiresAt > at);
    const hasActivePlan = activeCoverage.length > 0;
    const prefs = await deps.stores.alerts.getPrefs(user.id);

    const openUrl = `${deps.publicBaseUrl}/clips`;
    const emailsUrl = `${deps.publicBaseUrl}/settings/emails`;
    let sent = 0;

    // 1. Immediate "Saving stopped" alert (Google Drive disconnected or storage full).
    if (hasActivePlan && prefs.savingStopped) {
      let stoppedReason: { reason: 'drive_disconnected' | 'storage_full'; dedupeKey: string } | undefined;
      if (deps.drive) {
        const driveRecord = await deps.stores.drive.get(accountId);
        if (driveRecord?.status === 'needs_reconnect') {
          stoppedReason = {
            reason: 'drive_disconnected',
            dedupeKey: `drive_disconnected:${driveRecord.connectedAt}`,
          };
        }
      }
      if (!stoppedReason) {
        // Clips wait up to a day for space. Once Drive has room they stop waiting,
        // so a problem the customer already fixed never triggers another email.
        if (await deps.stores.clips.waitingForSpace(accountId, at - 3 * DAY_MS)) {
          const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
          stoppedReason = {
            reason: 'storage_full',
            dedupeKey: `storage_full:${dayKey}`,
          };
        }
      }

      if (
        stoppedReason &&
        !(await deps.stores.alerts.hasDelivered(accountId, 'saving_stopped', stoppedReason.dedupeKey))
      ) {
        const rendered = renderSavingStoppedEmail({
          reason: stoppedReason.reason,
          openUrl: `${deps.publicBaseUrl}/ring/linked`,
          emailsUrl,
          stopUrl: stopUrlFor(user.id, 'saving_stopped'),
          companyName: deps.companyName,
          postalAddress: deps.postalAddress,
          pc: deps.pc,
        });
        await deps.email.send({
          to: user.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          headers: rendered.headers,
        });
        await deps.stores.alerts.recordDelivery({
          accountId,
          kind: 'saving_stopped',
          dedupeKey: stoppedReason.dedupeKey,
          sentAt: at,
          data: { reason: stoppedReason.reason },
        });
        sent += 1;
      }
    }

    // 2. Camera offline (15-min double-check + grouped coalescing) & Back online recovery.
    if (hasActivePlan && prefs.cameraOffline) {
      const allCameras = (await deps.stores.cameras.list([accountId])).filter((c) => !c.removedAt);
      const inPlanCameras = allCameras.filter((c) => isCameraInPlan(c, activeCoverage, at));
      const byId = new Map(inPlanCameras.map((c) => [c.deviceId, c]));
      const gaps = await deps.stores.archive.gaps(accountId, at - 30 * DAY_MS, at + 1);

      // 2a. Open gaps confirmed offline for >= 15 minutes.
      const openEligible: OfflineGap[] = [];
      /** Named in an earlier email, and offline ever since. */
      const stillOffline: OfflineGap[] = [];
      for (const gap of gaps) {
        if (gap.endedAt !== undefined) continue;
        if (!byId.has(gap.deviceId)) continue;
        if (at - gap.startedAt < OFFLINE_CONFIRM_MS) continue;
        const gapKey = `${gap.deviceId}:${gap.startedAt}`;
        if (await deps.stores.alerts.hasDelivered(accountId, 'offline_gap', gapKey)) {
          stillOffline.push(gap);
        } else {
          openEligible.push(gap);
        }
      }

      if (openEligible.length > 0) {
        const weekly = prefs.offlineEvery === 'week';
        if (
          !(await sentLately([accountId], ['offline_alert'], at, weekly ? 7 * DAY_MS : DAY_MS)) &&
          !(await sentLately([accountId], ['first_clip_saved'], at))
        ) {
          openEligible.sort((a, b) => a.startedAt - b.startedAt);
          stillOffline.sort((a, b) => a.startedAt - b.startedAt);
          const anchor = openEligible[0]!.startedAt;
          // Cameras dropping within 15 minutes of each other share one email. A weekly
          // email names every camera, because the next one is a week away. That includes
          // those from an earlier email, so that its number of cameras is the real one.
          const dropped = openEligible.filter(
            (g) => Math.abs(g.startedAt - anchor) <= OFFLINE_GROUP_WINDOW_MS,
          );
          const grouped = weekly ? openEligible : dropped;
          const offlineIds = new Set([...grouped, ...stillOffline].map((g) => g.deviceId));
          const offlineNames = grouped.map((g) => byId.get(g.deviceId)!.name);
          const activeOthers = inPlanCameras
            .filter((c) => !offlineIds.has(c.deviceId) && c.online !== false)
            .map((c) => c.name);
          const today = dateAndTime(at, timeZone).date;
          const since = (startedAt: number) => {
            const { date, time } = dateAndTime(startedAt, timeZone);
            return date === today ? time : `${date}, ${time}`;
          };
          const rendered = renderOfflineGapEmail({
            cameras: offlineNames,
            sinceText: since(anchor),
            sinceEach:
              grouped.length > dropped.length ? grouped.map((g) => since(g.startedAt)) : undefined,
            stillOffline: weekly
              ? stillOffline.map((g) => byId.get(g.deviceId)!.name)
              : undefined,
            activeOthers,
            openUrl,
            emailsUrl,
            stopUrl: stopUrlFor(user.id, 'camera_offline'),
            companyName: deps.companyName,
            postalAddress: deps.postalAddress,
            pc: deps.pc,
          });
          await deps.email.send({
            to: user.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            headers: rendered.headers,
          });
          await deps.stores.alerts.recordDelivery({
            accountId,
            kind: 'offline_alert',
            dedupeKey: `${anchor}:${grouped.map((g) => g.deviceId).sort().join(',')}`,
            sentAt: at,
            data: { cameras: offlineNames },
          });
          for (const g of grouped) {
            await deps.stores.alerts.recordDelivery({
              accountId,
              kind: 'offline_gap',
              dedupeKey: `${g.deviceId}:${g.startedAt}`,
              sentAt: at,
              data: { deviceId: g.deviceId, startedAt: g.startedAt },
            });
          }
          sent += 1;
        }
      }

      // 2b. Closed gaps that previously triggered an offline alert -> send ONE recovery email.
      const recovered: OfflineGap[] = [];
      for (const gap of gaps) {
        if (gap.endedAt === undefined) continue;
        if (!byId.has(gap.deviceId)) continue;
        const gapKey = `${gap.deviceId}:${gap.startedAt}`;
        const wasAlerted = await deps.stores.alerts.hasDelivered(accountId, 'offline_gap', gapKey);
        if (!wasAlerted) continue;
        const alreadyRecovered = await deps.stores.alerts.hasDelivered(
          accountId,
          'back_online',
          gapKey,
        );
        if (alreadyRecovered) continue;
        recovered.push(gap);
      }

      if (recovered.length > 0) {
        const rendered = renderBackOnlineEmail({
          cameras: recovered.map((g) => ({
            camera: byId.get(g.deviceId)!.name,
            times: formatGapWindow(g, timeZone),
            duration: formatDuration((g.endedAt ?? at) - g.startedAt),
          })),
          openUrl,
          emailsUrl,
          stopUrl: stopUrlFor(user.id, 'camera_offline'),
          companyName: deps.companyName,
          postalAddress: deps.postalAddress,
        });
        await deps.email.send({
          to: user.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          headers: rendered.headers,
        });
        for (const g of recovered) {
          await deps.stores.alerts.recordDelivery({
            accountId,
            kind: 'back_online',
            dedupeKey: `${g.deviceId}:${g.startedAt}`,
            sentAt: at,
            data: { endedAt: g.endedAt },
          });
        }
        sent += 1;
      }
    }

    // 3. First clip saved. No setting of its own: any email still on allows it.
    if (hasActivePlan && (prefs.savingStopped || prefs.cameraOffline || prefs.monthlyDigest)) {
      sent += await processFirstClip(accountId, user, at);
    }

    // 4. Monthly Backup Health Digest (once per completed calendar month in customer's time zone).
    //    It can wait a day for the daily limit.
    if (prefs.monthlyDigest && !(await sentLately([accountId], ['first_clip_saved'], at))) {
      const ym = localYearMonth(at, timeZone);
      const prev = previousMonth(ym.year, ym.month);
      const ranges = timeRanges({ from: prev.fromDate, to: prev.toDate }, timeZone);
      const monthStart = ranges?.[0]?.from;
      const monthEnd = ranges?.[ranges.length - 1]?.before;

      if (
        monthStart !== undefined &&
        monthEnd !== undefined &&
        connection.linkedAt < monthEnd &&
        !(await deps.stores.alerts.hasDelivered(accountId, 'monthly_digest', prev.key))
      ) {
        const monthClips = await deps.stores.clips.listByAccount(accountId, {
          from: monthStart,
          before: monthEnd,
        });
        const savedMonth = monthClips.filter((c) => c.status === 'saved');

        const counts = await deps.stores.archive.counts([accountId], at - RING_KEEPS_MS);
        const cameras = (await deps.stores.cameras.list([accountId])).filter((c) => !c.removedAt);
        const byId = new Map(cameras.map((c) => [c.deviceId, c]));

        const place = await readPlace(deps, accountId, at);
        const nothingSaves =
          hasActivePlan && !place.ready && place.state !== 'ready'
            ? noPlace(place.state, deps.pc)
            : undefined;
        // Only what Ring confirmed. While it is silent, a camera may well be paid for by now.
        const planKnown = deps.planAnswered(accountId) === true;
        const states = cameras.map((camera) => ({
          camera,
          state: savingState(camera, {
            paid: isCameraInPlan(camera, activeCoverage, at),
            planKnown,
            current: true,
            place: place.state,
          }),
        }));
        // Clips of a camera that is not in the plan are no failure: the email names that camera.
        const unpaid = new Set(
          hasActivePlan || !planKnown
            ? states
                .filter(({ camera }) => !isCameraInPlan(camera, activeCoverage, at))
                .map(({ camera }) => camera.deviceId)
            : [],
        );
        const failedMonth = monthClips.filter(
          (c) =>
            c.status === 'not_saved' && !(c.reason === 'not_subscribed' && unpaid.has(c.deviceId)),
        );
        // Without a plan, nothing is saved at all, so no single camera is named.
        const notSaving = hasActivePlan
          ? states.flatMap(({ camera: { name, isCamera }, state }) =>
              isCamera && (state === 'encrypted' || state === 'not_in_plan')
                ? [{ camera: name, why: state }]
                : [],
            )
          : [];
        const unconfirmed = states
          .filter(({ camera, state }) => camera.isCamera && state === 'plan_unknown')
          .map(({ camera }) => camera.name);

        // Per-camera counts for the month.
        const perCam = new Map<string, number>();
        for (const clip of savedMonth) {
          const name = byId.get(clip.deviceId)?.name ?? clip.deviceName ?? 'Camera';
          perCam.set(name, (perCam.get(name) ?? 0) + 1);
        }
        const cameraCounts = [...perCam.entries()]
          .map(([camera, clips]) => ({ camera, clips }))
          .sort((a, b) => b.clips - a.clips || a.camera.localeCompare(b.camera));

        // Earliest saved clip date -> first-month 180-day milestone note.
        const earliestSaved = (await deps.stores.clips.firstSaved(accountId))?.eventTime;
        const first180Date =
          counts.older === 0 && earliestSaved !== undefined
            ? dateAndTime(earliestSaved + RING_KEEPS_MS, timeZone).date
            : undefined;

        // Offline times of 15 minutes or more. One can begin before the month or end after it.
        const longGaps = (await deps.stores.archive.gaps(accountId, monthStart, monthEnd)).filter(
          (g) => (g.endedAt ?? at) - g.startedAt >= OFFLINE_CONFIRM_MS,
        );
        const gapNotes = offlineNotes(
          longGaps,
          { from: monthStart, before: monthEnd },
          timeZone,
          (deviceId) => byId.get(deviceId)?.name ?? 'Camera',
        );

        const anyFailed = monthClips.some((c) => c.status === 'not_saved');
        if (savedMonth.length > 0 || anyFailed || counts.kept > 0) {
          // A number that may have changed is not worth a big one.
          const activeCameras =
            unconfirmed.length > 0
              ? 0
              : cameras.filter((c) => isCameraInPlan(c, activeCoverage, at)).length;
          const rendered = renderMonthlyDigestEmail({
            monthLabel: prev.label,
            monthCount: savedMonth.length,
            totalSaved: counts.kept,
            past180Days: counts.older,
            first180Date,
            activeCameras,
            failedCount: failedMonth.length,
            failedNote: explainFailure(failedMonth, timeZone),
            cameraCounts,
            notes: gapNotes,
            notSaving,
            nothingSaves,
            unconfirmed,
            camerasUrl: `${deps.publicBaseUrl}/ring/linked`,
            openUrl,
            failedUrl: `${deps.publicBaseUrl}/clips?show=not_saved`,
            emailsUrl,
            stopUrl: stopUrlFor(user.id, 'monthly_digest'),
            companyName: deps.companyName,
            postalAddress: deps.postalAddress,
            pc: deps.pc,
          });
          await deps.email.send({
            to: user.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            headers: rendered.headers,
          });
          await deps.stores.alerts.recordDelivery({
            accountId,
            kind: 'monthly_digest',
            dedupeKey: prev.key,
            sentAt: at,
            data: { monthCount: savedMonth.length, totalSaved: counts.kept },
          });
          sent += 1;
        }
      }
    }

    return sent;
  }

  async function runPass(): Promise<AlertRunResult> {
    let totalSent = 0;
    const at = now();
    const connections = await deps.stores.connections.list();
    for (const connection of connections) {
      const user = await deps.stores.users.findById(connection.userId);
      if (!user) continue;
      try {
        totalSent +=
          connection.status === 'active'
            ? await processAccount(connection, user, at)
            : await processEndedLink(connection, user, at);
      } catch (error) {
        deps.logger.error('alert processing failed', {
          accountId: connection.accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
    return { sent: totalSent };
  }

  return {
    async runDue(): Promise<AlertRunResult> {
      if (!deps.email || running) return { sent: 0 };
      const pass = runPass().finally(() => {
        running = undefined;
      });
      running = pass;
      return pass;
    },

    /** Resolves once an in-flight alert pass, if any, has finished writing deliveries. */
    async idle(): Promise<void> {
      await running?.catch(() => {});
    },
  };
}

export type AlertEngine = ReturnType<typeof createAlertEngine>;
