/**
 * Calm retention & operations email alert engine (Design Board 004):
 * - Immediate "Saving stopped" alert when the Ring link ends, or Google Drive disconnects,
 *   fills up or was never connected. Again after a week and then monthly, while it lasts.
 * - One "Saving stopped" alert when a PC or NAS has saved nothing for three days and clips are
 *   waiting for it. None again until it has worked.
 * - 15-minute double-check "Camera offline" alert with multi-camera coalescing (Wi-Fi first)
 *   and at most one offline email a day, or a week if the customer prefers that.
 * - Single "Camera back online" recovery email (only if an offline alert went out). Routine.
 * - One "first clip saved" email per customer, ever. It is routine, so it shares the daily limit.
 * - One "not being saved" email per camera added after the plan began and still outside it.
 *   Also routine. The cameras the customer had when they paid are their choice, so never those.
 * - Monthly Backup Health Digest per completed calendar month in the customer's time zone,
 *   also routine, omitting "past 180 days" in month 1 and stating the exact date the first clip turns 180 days old.
 * At most one routine email a day per customer, across all their Ring accounts. Saving stopped
 * and offline alerts are not held back by it.
 */
import { awaitingRenewal } from '../billing/ring.js';
import type { Camera } from '../backup/coverage.js';
import { lastWorked, latestOf, pcStatus, STOPPED_AFTER_MS } from '../companion/status.js';
import type { EverkeepCloud } from '../cloud/everkeepCloud.js';
import type { DriveDestination } from '../drive/destination.js';
import type { EmailTransport } from '../email/ses.js';
import {
  renderBackOnlineEmail,
  renderCameraNotSavedEmail,
  renderFirstClipSavedEmail,
  renderMonthlyDigestEmail,
  renderOfflineGapEmail,
  renderRingLinkEndedEmail,
  renderSavingStoppedEmail,
  type StoppedReason,
} from '../email/templates.js';
import type { Logger } from '../log.js';
import { RING_KEEPS_MS } from '../routes/archive.js';
import type {
  AlertKind,
  CameraRecord,
  ClipRecord,
  OfflineGap,
  PlanCoverage,
  RingConnection,
  Stores,
  User,
} from '../store/types.js';
import { dateAndTime, DEFAULT_TIME_ZONE, timeRanges } from '../time.js';
import { addCamerasAnchor } from '../ui/plan.js';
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
/** A customer who has only just paid may well be busy with connecting Google Drive. */
const NO_DESTINATION_AFTER_MS = 60 * MINUTE_MS;
/** Time to add a new camera to the plan before we mention it. Cameras added together share it. */
const ADDED_CAMERA_AFTER_MS = 30 * MINUTE_MS;
/** Leaves room for the daily limit. After this it is old news. */
const ADDED_CAMERA_NEWS_MS = 7 * DAY_MS;
/** Emails that can wait a day for each other. Only "saving stopped" cannot. */
const ROUTINE: AlertKind[] = [
  'offline_alert',
  'back_online',
  'monthly_digest',
  'first_clip_saved',
  'camera_not_saved',
];

export interface AlertEngineDeps {
  stores: Stores;
  drive?: DriveDestination;
  /** Everkeep cloud, with its switch on. */
  cloud?: Pick<EverkeepCloud, 'destination'>;
  /** Asks Ring now for the cameras and the plan. Undefined when it did not answer about both. */
  askCameras?: (accountId: string) => Promise<Camera[] | undefined>;
  email?: EmailTransport;
  unsubscribe: UnsubscribeTokens;
  publicBaseUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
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
  camera: Pick<CameraRecord, 'deviceId' | 'locationId'>,
  coverage: PlanCoverage[],
  at: number,
): boolean {
  return coverage.some(
    (entry) =>
      entry.expiresAt > at &&
      (entry.deviceIds.includes(camera.deviceId) ||
        (camera.locationId !== undefined && entry.locationIds.includes(camera.locationId))),
  );
}

function explainFailure(
  clips: ClipRecord[],
  timeZone: string,
  cameraName: (clip: ClipRecord) => string,
): string | undefined {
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
    case 'not_subscribed': {
      const names = new Map(
        failed.filter((c) => c.reason === reason).map((c) => [c.deviceId, cameraName(c)]),
      );
      return names.size === 1
        ? `${[...names.values()][0]} wasn't in your plan.`
        : `${names.size} cameras weren't in your plan.`;
    }
    case 'no_recording':
      return 'Ring had no video ready.';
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

  /**
   * The key to send this under, or undefined while it is not due. One email is easily missed and
   * the customer goes on paying, so it is sent again after a week and then every 30 days.
   */
  async function dueKey(accountId: string, problem: string, at: number) {
    const sent = (await deps.stores.alerts.listDeliveries(accountId, 'saving_stopped')).filter(
      ({ dedupeKey }) => dedupeKey === problem || dedupeKey.startsWith(`${problem}#`),
    );
    if (sent.length === 0) return problem;
    const last = Math.max(...sent.map(({ sentAt }) => sentAt));
    const pause = sent.length === 1 ? 7 * DAY_MS : 30 * DAY_MS;
    return at - last >= pause ? `${problem}#${sent.length + 1}` : undefined;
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
    const dedupeKey = await dueKey(accountId, `ring_link_ended:${linkedAt}`, at);
    if (!dedupeKey) return 0;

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

  /**
   * Whether this customer already had a routine email in the last day, for any of their Ring
   * accounts. An offline alert does not count: news that the camera is back may follow it.
   */
  async function routineToday(user: User, at: number): Promise<boolean> {
    const accountIds = (await deps.stores.connections.listByUser(user.id)).map((c) => c.accountId);
    return sentLately(accountIds, ROUTINE.filter((kind) => kind !== 'offline_alert'), at);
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
    if (await sentLately(accountIds, ROUTINE, at)) return 0;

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

  /**
   * Remembers when each camera of an account with a plan was first there, and returns those
   * added since. The first look only remembers: those cameras were there when they paid.
   */
  async function addedCameras(accountId: string, at: number) {
    const cameras = (await deps.stores.cameras.list([accountId])).filter((c) => !c.removedAt);
    const seen = new Map(
      (await deps.stores.alerts.listDeliveries(accountId, 'camera_seen')).map((d) => [d.dedupeKey, d]),
    );
    const atStart = seen.size === 0;
    const added: { camera: CameraRecord; since: number }[] = [];
    for (const camera of cameras) {
      const before = seen.get(camera.deviceId);
      if (!before) {
        await deps.stores.alerts.recordDelivery({
          accountId,
          kind: 'camera_seen',
          dedupeKey: camera.deviceId,
          sentAt: at,
          data: { atStart },
        });
      }
      if (before ? !before.data?.atStart : !atStart) {
        added.push({ camera, since: before?.sentAt ?? at });
      }
    }
    return added;
  }

  /** Tells a customer once that a camera they added is outside the plan, so nothing is saved. */
  async function processAddedCameras(
    accountId: string,
    user: User,
    added: { camera: CameraRecord; since: number }[],
    coverage: PlanCoverage[],
    at: number,
  ): Promise<number> {
    if (!deps.email || !deps.askCameras) return 0;
    const outside: typeof added = [];
    for (const item of added) {
      const { camera, since } = item;
      // An encrypted camera cannot be saved, in the plan or not.
      if (!camera.isCamera || camera.encrypted !== false) continue;
      if (at - since > ADDED_CAMERA_NEWS_MS || isCameraInPlan(camera, coverage, at)) continue;
      if (await deps.stores.alerts.hasDelivered(accountId, 'camera_not_saved', camera.deviceId)) continue;
      outside.push(item);
    }
    if (outside.length === 0) return 0;
    // Without a place for clips, adding this camera would save nothing yet.
    if (
      (await deps.stores.drive.get(accountId))?.status !== 'active' &&
      (await deps.stores.companions.listByAccount(accountId)).length === 0 &&
      !(await deps.cloud?.destination.ready(accountId))
    ) {
      return 0;
    }
    if (at - Math.max(...outside.map(({ since }) => since)) < ADDED_CAMERA_AFTER_MS) return 0;
    const accountIds = (await deps.stores.connections.listByUser(user.id)).map((c) => c.accountId);
    if (await sentLately(accountIds, ROUTINE, at)) return 0;

    // They may have paid a moment ago, so only what Ring says now counts.
    const ids = new Set(outside.map(({ camera }) => camera.deviceId));
    const cameras = ((await deps.askCameras(accountId)) ?? []).filter(
      (c) => ids.has(c.id) && c.isCamera && c.encrypted === false && !c.inPlan,
    );
    if (cameras.length === 0) return 0;

    const rendered = renderCameraNotSavedEmail({
      cameras: cameras.map(({ name }) => name),
      addUrl: `${deps.publicBaseUrl}/ring/linked#${addCamerasAnchor(accountId)}`,
      emailsUrl: `${deps.publicBaseUrl}/settings/emails`,
      stopUrl: stopUrlFor(user.id, 'saving_stopped'),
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
    for (const { id } of cameras) {
      await deps.stores.alerts.recordDelivery({
        accountId,
        kind: 'camera_not_saved',
        dedupeKey: id,
        sentAt: at,
      });
    }
    return 1;
  }

  /**
   * Tells a customer that cameras from an offline email are back. Closed gaps wait here for the
   * daily limit, so a later email can cover more than one.
   */
  async function processBackOnline(accountId: string, user: User, at: number): Promise<number> {
    if (!deps.email) return 0;
    if (!(await deps.stores.alerts.getPrefs(user.id)).cameraOffline) return 0;
    const billing = await deps.stores.billing.get(accountId);
    const activeCoverage = (billing?.coverage ?? []).filter((c) => c.expiresAt > at);
    const byId = new Map(
      (await deps.stores.cameras.list([accountId]))
        .filter((c) => !c.removedAt && isCameraInPlan(c, activeCoverage, at))
        .map((c) => [c.deviceId, c]),
    );
    const gaps = await deps.stores.archive.gaps(accountId, at - 30 * DAY_MS, at + 1);
    // After a wait the camera may be offline again, and then this is not true.
    const offlineNow = new Set(gaps.filter((g) => g.endedAt === undefined).map((g) => g.deviceId));
    const recovered: OfflineGap[] = [];
    for (const gap of gaps) {
      if (gap.endedAt === undefined) continue;
      if (!byId.has(gap.deviceId) || offlineNow.has(gap.deviceId)) continue;
      const gapKey = `${gap.deviceId}:${gap.startedAt}`;
      if (!(await deps.stores.alerts.hasDelivered(accountId, 'offline_gap', gapKey))) continue;
      if (await deps.stores.alerts.hasDelivered(accountId, 'back_online', gapKey)) continue;
      recovered.push(gap);
    }
    if (recovered.length === 0) return 0;
    if (await routineToday(user, at)) return 0;

    // One line for each camera: the last time it was offline.
    const latest = new Map<string, OfflineGap>();
    for (const gap of recovered) {
      const other = latest.get(gap.deviceId);
      if (!other || gap.startedAt > other.startedAt) latest.set(gap.deviceId, gap);
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const rendered = renderBackOnlineEmail({
      cameras: [...latest.values()].map((g) => ({
        camera: byId.get(g.deviceId)!.name,
        times: formatGapWindow(g, timeZone),
        duration: formatDuration((g.endedAt ?? at) - g.startedAt),
      })),
      openUrl: `${deps.publicBaseUrl}/clips`,
      emailsUrl: `${deps.publicBaseUrl}/settings/emails`,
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
    return 1;
  }

  /** No Google Drive and no computer, and a clip has waited for one for a while. */
  async function hasNowhereToSave(accountId: string, at: number): Promise<boolean> {
    if ((await deps.stores.companions.listByAccount(accountId)).length > 0) return false;
    if (await deps.cloud?.destination.ready(accountId)) return false;
    return (await deps.stores.clips.listScheduled(accountId)).some(
      ({ reason, createdAt }) =>
        reason === 'no_destination' && at - createdAt >= NO_DESTINATION_AFTER_MS,
    );
  }

  /**
   * The computer to write about, when clips are at risk because none of them can save. A clip
   * that is safe anywhere else, such as in Google Drive, is not at risk.
   */
  async function stoppedComputer(accountId: string, coverage: PlanCoverage[], at: number) {
    if (!deps.pc) return undefined;
    const computers = await deps.stores.companions.listByAccount(accountId);
    const computer = latestOf(computers);
    if (!computer || at - lastWorked(computer) < STOPPED_AFTER_MS) return undefined;
    const { problem } = pcStatus(computer, at);
    if (!problem) return undefined;
    const clips = await deps.stores.companions.unsaved(
      accountId,
      at - RING_KEEPS_MS,
      at - STOPPED_AFTER_MS,
    );
    if (!clips.some((clip) => isCameraInPlan(clip, coverage, at))) return undefined;
    // Also when the problem has changed since, or another computer was removed.
    const told = (await deps.stores.alerts.listDeliveries(accountId, 'saving_stopped')).some(
      ({ dedupeKey, sentAt }) => dedupeKey.startsWith('pc:') && sentAt > lastWorked(computer),
    );
    return { name: computer.name, reason: `pc_${problem}` as const, told };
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
    let savingStopped = false;
    // Also while emails are off, so that turning them on brings no old news.
    const added = hasActivePlan ? await addedCameras(accountId, at) : [];

    // 1. Immediate "Saving stopped" alert (Google Drive disconnected, missing or full).
    if (hasActivePlan && prefs.savingStopped) {
      let stopped: { reason: StoppedReason; dedupeKey: string | undefined } | undefined;
      if (deps.drive) {
        const driveRecord = await deps.stores.drive.get(accountId);
        if (driveRecord?.status === 'needs_reconnect') {
          stopped = {
            reason: 'drive_disconnected',
            dedupeKey: await dueKey(
              accountId,
              `drive_disconnected:${driveRecord.connectedAt}`,
              at,
            ),
          };
        } else if (!driveRecord && (await hasNowhereToSave(accountId, at))) {
          stopped = {
            reason: 'no_destination',
            dedupeKey: await dueKey(accountId, `no_destination:${connection.linkedAt}`, at),
          };
        }
      }
      if (!stopped) {
        // Clips wait up to a day for space. Once Drive has room they stop waiting,
        // so a problem the customer already fixed never triggers another email.
        if (await deps.stores.clips.waitingForSpace(accountId, at - 3 * DAY_MS)) {
          const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
          stopped = {
            reason: 'storage_full',
            dedupeKey: `storage_full:${dayKey}`,
          };
        }
      }

      savingStopped = stopped !== undefined;
      if (
        stopped?.dedupeKey &&
        !(await deps.stores.alerts.hasDelivered(accountId, 'saving_stopped', stopped.dedupeKey))
      ) {
        const rendered = renderSavingStoppedEmail({
          reason: stopped.reason,
          openUrl: `${deps.publicBaseUrl}/ring/linked`,
          emailsUrl,
          stopUrl: stopUrlFor(user.id, 'saving_stopped'),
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
          kind: 'saving_stopped',
          dedupeKey: stopped.dedupeKey,
          sentAt: at,
          data: { reason: stopped.reason },
        });
        sent += 1;
      }
    }

    // 1b. The same for a PC or NAS. On its own: Google Drive can be in trouble at the same time.
    if (hasActivePlan && prefs.savingStopped) {
      const stopped = await stoppedComputer(accountId, activeCoverage, at);
      savingStopped ||= stopped !== undefined;
      if (stopped && !stopped.told) {
        const { subject, html, text, headers } = renderSavingStoppedEmail({
          reason: stopped.reason,
          computer: stopped.name,
          openUrl: `${deps.publicBaseUrl}/ring/linked`,
          emailsUrl,
          stopUrl: stopUrlFor(user.id, 'saving_stopped'),
          companyName: deps.companyName,
          postalAddress: deps.postalAddress,
        });
        await deps.email.send({ to: user.email, subject, html, text, headers });
        await deps.stores.alerts.recordDelivery({
          accountId,
          kind: 'saving_stopped',
          dedupeKey: `pc:${at}`,
          sentAt: at,
          data: { reason: stopped.reason },
        });
        sent += 1;
      }
    }

    // 2. Camera offline (15-min double-check + grouped coalescing).
    if (hasActivePlan && prefs.cameraOffline) {
      const allCameras = (await deps.stores.cameras.list([accountId])).filter((c) => !c.removedAt);
      const inPlanCameras = allCameras.filter((c) => isCameraInPlan(c, activeCoverage, at));
      const byId = new Map(inPlanCameras.map((c) => [c.deviceId, c]));
      const gaps = await deps.stores.archive.gaps(accountId, at - 30 * DAY_MS, at + 1);

      // Open gaps confirmed offline for >= 15 minutes.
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
          !(await sentLately([accountId], ['first_clip_saved', 'camera_not_saved'], at))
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
    }

    // 3. First clip saved. No setting of its own: any email still on allows it.
    if (hasActivePlan && (prefs.savingStopped || prefs.cameraOffline || prefs.monthlyDigest)) {
      sent += await processFirstClip(accountId, user, at);
    }

    // 4. A camera added outside the plan. While nothing is saved at all, that comes first.
    const renewalDue = awaitingRenewal(billing, at).length > 0;
    if (hasActivePlan && prefs.savingStopped && !savingStopped && !renewalDue) {
      sent += await processAddedCameras(accountId, user, added, activeCoverage, at);
    }

    // 5. Monthly Backup Health Digest (once per completed calendar month in customer's time zone).
    //    It can wait a day for the daily limit, and for a plan that Ring is probably renewing.
    //    After a plan ended, its last month is the last one, until a plan is active again.
    const renewing = !hasActivePlan && renewalDue;
    if (prefs.monthlyDigest && !renewing && !(await routineToday(user, at))) {
      const ym = localYearMonth(at, timeZone);
      const prev = previousMonth(ym.year, ym.month);
      const ranges = timeRanges({ from: prev.fromDate, to: prev.toDate }, timeZone);
      const monthStart = ranges?.[0]?.from;
      const monthEnd = ranges?.[ranges.length - 1]?.before;

      if (
        monthStart !== undefined &&
        monthEnd !== undefined &&
        connection.linkedAt < monthEnd &&
        !(await deps.stores.alerts.hasDelivered(accountId, 'monthly_digest', prev.key)) &&
        !(await deps.stores.alerts.hasDelivered(accountId, 'month_without_plan', prev.key))
      ) {
        const monthClips = await deps.stores.clips.listByAccount(accountId, {
          from: monthStart,
          before: monthEnd,
        });
        const savedMonth = monthClips.filter((c) => c.status === 'saved');
        const failedMonth = monthClips.filter((c) => c.status === 'not_saved');
        const counts = await deps.stores.archive.counts([accountId], at - RING_KEEPS_MS);
        const cameras = (await deps.stores.cameras.list([accountId])).filter((c) => !c.removedAt);
        const byId = new Map(cameras.map((c) => [c.deviceId, c]));

        // Per-camera counts for the month.
        const perCam = new Map<string, number>();
        const nameOf = (clip: ClipRecord) =>
          byId.get(clip.deviceId)?.name ?? clip.deviceName ?? 'Camera';
        for (const clip of savedMonth) {
          const name = nameOf(clip);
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

        // A plan can still be paid with no matching cameras. Only date an end
        // Ring has already confirmed for every subscription on this account.
        const lastEnd = Math.max(...(billing?.coverage ?? []).map((entry) => entry.expiresAt));
        const endConfirmed =
          billing !== undefined &&
          !hasActivePlan &&
          Number.isFinite(lastEnd) &&
          lastEnd <= billing.updatedAt;

        if (endConfirmed && lastEnd <= monthStart && savedMonth.length === 0) {
          // Remembered, so a new plan does not bring the summary of a month without one.
          await deps.stores.alerts.recordDelivery({
            accountId,
            kind: 'month_without_plan',
            dedupeKey: prev.key,
            sentAt: at,
          });
        } else if (savedMonth.length > 0 || failedMonth.length > 0 || counts.kept > 0) {
          const activeCameras = cameras.filter((c) => isCameraInPlan(c, activeCoverage, at)).length;
          const planEnded = endConfirmed
            ? {
                on: dateAndTime(lastEnd, timeZone).date,
                restartUrl: `${deps.publicBaseUrl}/ring/linked`,
              }
            : undefined;
          const inDrive = savedMonth.filter((c) => c.saved).length;
          const inCloud = savedMonth.filter((c) => c.cloud).length;
          const rendered = renderMonthlyDigestEmail({
            monthLabel: prev.label,
            monthCount: savedMonth.length,
            totalSaved: counts.kept,
            past180Days: counts.older,
            first180Date,
            activeCameras,
            planEnded,
            failedCount: failedMonth.length,
            // After the end of a plan, the email says that first.
            failedNote: planEnded ? undefined : explainFailure(failedMonth, timeZone, nameOf),
            cameraCounts,
            notes: gapNotes,
            openUrl,
            failedUrl: `${deps.publicBaseUrl}/clips?show=not_saved`,
            emailsUrl,
            stopUrl: stopUrlFor(user.id, 'monthly_digest'),
            companyName: deps.companyName,
            postalAddress: deps.postalAddress,
            savedIn:
              inCloud > 0
                ? inCloud === savedMonth.length
                  ? 'cloud'
                  : 'several'
                : !deps.pc || inDrive === savedMonth.length ? 'drive' : inDrive === 0 ? 'pc' : 'either',
            quiet: hasActivePlan && monthClips.length === 0,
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
    const process = async (
      connection: RingConnection,
      work: (user: User) => Promise<number>,
    ): Promise<void> => {
      const user = await deps.stores.users.findById(connection.userId);
      if (!user) return;
      try {
        totalSent += await work(user);
      } catch (error) {
        deps.logger.error('alert processing failed', {
          accountId: connection.accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    };
    for (const connection of connections) {
      await process(connection, (user) =>
        connection.status === 'active'
          ? processAccount(connection, user, at)
          : processEndedLink(connection, user, at),
      );
    }
    // Last, for every account: a camera that drops each day would otherwise take the one routine
    // email a day, and the monthly summary would never go out.
    for (const connection of connections) {
      if (connection.status !== 'active') continue;
      await process(connection, (user) => processBackOnline(connection.accountId, user, at));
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
