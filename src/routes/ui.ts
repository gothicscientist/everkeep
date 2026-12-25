/**
 * Pine v4 Aurora everyday screens and live status API:
 * - / (landing redirect or calm Ring Appstore entry)
 * - /settings (plan "Paid through", destinations, cameras, sound notice, alerts, delete)
 * - /activity (7-day saved/missed bar chart + live chronological activity feed)
 * - /alerts (moved to /settings/emails)
 * - /help & /how-it-works & /onboarding (first-run guide & replayable tour)
 * - /api/status (real server truth for .is-live and .m-live[data-state])
 *
 * Drive-only rule (DEC-005 / Board 003 §9): when `pc` is false, zero pages
 * mention PC or NAS.
 */
import { type Request, Router } from 'express';
import type { Coverage } from '../backup/coverage.js';
import { localDateTime } from '../backup/naming.js';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml, page } from '../html.js';
import { tour } from '../ui/tour.js';
import type { Sessions } from '../session.js';
import type { CameraRecord, Stores } from '../store/types.js';
import { dateAndTime, timeRanges } from '../time.js';
import { allEncrypted, GOOGLE_STORAGE, isPaid } from '../ui/nextStep.js';
import {
  checkedNotice,
  clipsStay,
  NEW_HERE,
  planLater,
  planSteps,
  planUnknown,
  PRICE,
} from '../ui/plan.js';
import { ALL_ENCRYPTED, MISSING_CLIPS, noCameras, OFFLINE_MEANS } from '../ui/ringSettings.js';
import {
  CANCEL_STEPS,
  DEFAULT_TIME_ZONE,
  DELETION_BILLING,
  RING_SIGNED_OUT,
  SIGN_IN,
} from './account.js';
import { clipStatus, clipTick, clipType, gapTimes } from './archive.js';

export interface UiRouterDeps {
  sessions: Sessions;
  stores: Stores;
  coverage: Coverage;
  drive?: DriveDestination;
  /** True only when COMPANION_ENABLED=true. False = strictly Google Drive only. */
  pc: boolean;
  now?: () => number;
}

const DAY_MS = 24 * 60 * 60_000;

export interface LiveStatus {
  live: boolean;
  copying: number;
  kept: number;
  driveStatus: 'none' | 'active' | 'needs_reconnect';
  /** Clips are waiting because Google Drive has no room for them. */
  driveFull: boolean;
  planActive: boolean;
  paidThrough?: number;
  pcPaired: number;
}

export async function readLiveStatus(
  deps: Pick<UiRouterDeps, 'stores' | 'drive' | 'pc'>,
  accountIds: string[],
  now: number,
): Promise<LiveStatus> {
  if (accountIds.length === 0) {
    return {
      live: false,
      copying: 0,
      kept: 0,
      driveStatus: 'none',
      driveFull: false,
      planActive: false,
      pcPaired: 0,
    };
  }
  const counts = await deps.stores.archive.counts(accountIds, now - 180 * DAY_MS);
  let driveStatus: LiveStatus['driveStatus'] = 'none';
  let driveFull = false;
  let planActive = false;
  let paidThrough: number | undefined;
  let pcPaired = 0;

  for (const accountId of accountIds) {
    if (deps.drive) {
      const st = await deps.drive.status(accountId);
      if (st === 'active') {
        driveStatus = 'active';
        // They wait for up to a day, so an older one is not about now.
        driveFull ||= await deps.stores.clips.waitingForSpace(accountId, now - 3 * DAY_MS);
      } else if (st === 'needs_reconnect' && driveStatus !== 'active') {
        driveStatus = 'needs_reconnect';
      }
    }
    const billing = await deps.stores.billing.get(accountId);
    if (billing) {
      for (const entry of billing.coverage) {
        if (entry.expiresAt > now) {
          planActive = true;
          paidThrough = paidThrough === undefined ? entry.expiresAt : Math.max(paidThrough, entry.expiresAt);
        } else if (paidThrough === undefined) {
          paidThrough = entry.expiresAt;
        }
      }
    }
    if (deps.pc) {
      pcPaired += (await deps.stores.companions.listByAccount(accountId)).length;
    }
  }

  const hasDestination = (driveStatus === 'active' && !driveFull) || (deps.pc && pcPaired > 0);
  return {
    live: planActive && hasDestination,
    copying: counts.copying,
    kept: counts.kept,
    driveStatus,
    driveFull,
    planActive,
    paidThrough,
    pcPaired,
  };
}

/** One camera in Settings: a mark, its name and what Everkeep does with it. */
function cameraState(
  camera: CameraRecord & { online?: boolean },
  paid: boolean,
  signedOut: boolean,
  /** False when Ring did not answer the latest check. */
  current: boolean,
  /** False when Ring did not say whether there is a plan. */
  planKnown: boolean,
): string {
  const [mark, look, words] = camera.encrypted
    ? ['!', 'gap', 'Encrypted · Cannot save while encryption is on']
    : signedOut
      ? ['·', 'muted', 'Not saving while Ring is signed out']
      : !paid
        ? ['·', 'muted', planKnown ? 'Not in your plan · Not saved' : 'Plan not confirmed']
        : current && camera.motionOff
          ? ['!', 'gap', 'In your plan · Motion detection is off in Ring']
          : current && camera.online === false
            ? ['!', 'gap', 'In your plan']
            : camera.encrypted === undefined
              ? ['·', 'muted', 'In your plan · Ring did not say whether it is encrypted']
              : ['✓', '', 'In your plan'];
  // While Ring is signed out or not answering, what it said last may no longer be true.
  const connection =
    signedOut || !current || camera.online === undefined
      ? ''
      : camera.online
        ? ' · Online'
        : ' · Offline now';
  return `<span class="tick ${look}" aria-hidden="true">${mark}</span><div class="grow"><strong>${escapeHtml(camera.name)}</strong><div class="sub">${words}${connection}</div></div>`;
}

export function uiRouter(deps: UiRouterDeps): Router {
  const { sessions, stores, pc } = deps;
  const now = deps.now ?? Date.now;
  const router = Router();

  async function signedIn(req: Request) {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
  }

  /** Whether Ring answered. When it does not, pages show what Ring said before. */
  async function askRing(accountIds: string[]): Promise<boolean> {
    const answers = await Promise.all(
      accountIds.map((id) =>
        deps.coverage.list(id).then(
          ({ asOf }) => asOf === undefined,
          () => false,
        ),
      ),
    );
    return answers.every(Boolean);
  }

  router.get('/', async (req, res) => {
    if (await signedIn(req)) {
      res.redirect(303, '/clips');
      return;
    }
    res
      .status(200)
      .type('html')
      .send(
        page(
          'Own your Ring footage',
          `<p>New motion and doorbell clips from the cameras in your plan, saved automatically to ${pc ? 'your own computer and Google Drive' : 'your own Google Drive'}. Plain MP4s. Yours to keep, even if you cancel.</p>
<p><strong>${PRICE}.</strong> Billed by Ring. Cancel anytime in Ring My Apps.</p>
${NEW_HERE}
<div class="row act">
  <a class="btn" href="/how-it-works"><span>How it works</span></a>
  <a class="btn soft" href="/auth/sign-in"><span>Sign in</span></a>
</div>`,
          { standalone: true },
        ),
      );
  });

  router.get('/api/status', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      res.status(401).json({ error: 'not_signed_in' });
      return;
    }
    const accountIds = (await stores.connections.listByUser(user.id)).map((c) => c.accountId);
    const status = await readLiveStatus(deps, accountIds, now());
    res.json(status);
  });

  router.get('/settings', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      res
        .status(401)
        .type('html')
        .send(
          page('Not signed in', SIGN_IN, { standalone: true }),
        );
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const accountIds = (await stores.connections.listByUser(user.id)).map((c) => c.accountId);
    let status = await readLiveStatus(deps, accountIds, now());
    const checked = req.query.checked === '1';
    let answered = true;
    const known = await stores.cameras.list(accountIds);
    // Only Ring can say what is true after a restart. A customer who asks for a check gets a full one.
    const first = checked ? [] : accountIds.filter((id) => !deps.coverage.wasChecked(id));
    // "Check my plan" leads back here, often right after paying: ask Ring now.
    // And only Ring can say that it shares no cameras.
    const again =
      !status.planActive || checked || known.every((c) => c.removedAt)
        ? accountIds.filter((id) => !first.includes(id))
        : [];
    if (first.length + again.length > 0) {
      const [, answeredAgain] = await Promise.all([
        deps.coverage.checkFirst(first),
        askRing(again),
      ]);
      answered = answeredAgain && first.every((id) => deps.coverage.isCurrent(id));
      status = await readLiveStatus(deps, accountIds, now());
    }
    const connections = await stores.connections.listByUser(user.id);
    const signedOut = connections.some((c) => c.status === 'needs_relink');
    const cameras = (await stores.cameras.list(accountIds)).filter((c) => !c.removedAt);

    const billing = new Map(
      await Promise.all(accountIds.map(async (id) => [id, await stores.billing.get(id)] as const)),
    );
    const paid = (camera: CameraRecord) => isPaid(camera, billing.get(camera.accountId), now());
    const paidCount = cameras.filter(paid).length;
    const current = (camera: CameraRecord) => deps.coverage.isCurrent(camera.accountId);
    const planKnown = (camera: CameraRecord) =>
      status.planActive || deps.coverage.isPlanCurrent(camera.accountId);
    const unknown =
      !signedOut && !status.planActive && !accountIds.every((id) => deps.coverage.isPlanCurrent(id));
    const blocked = !signedOut && !status.planActive && !unknown && allEncrypted(cameras);
    const ended =
      !status.planActive && status.paidThrough !== undefined
        ? dateAndTime(status.paidThrough, timeZone).date
        : undefined;

    // Billing status: "Paid through [date]" (never "Renews").
    let planCopy: string;
    let steps = `<h3>Change or cancel</h3>
  <p>${CANCEL_STEPS} Saved clips stay where they are.</p>`;
    if (signedOut) {
      planCopy =
        '<span class="chip off">Saving is paused</span> Your plan can be checked after Ring is linked again.';
    } else if (status.planActive && status.paidThrough) {
      const until = dateAndTime(status.paidThrough, timeZone).date;
      planCopy = `<span class="chip">Active</span> <strong>Paid through ${escapeHtml(until)}</strong>`;
    } else if (status.planActive) {
      planCopy = '<span class="chip">Active</span>';
    } else if (unknown) {
      planCopy = '<span class="chip warn">Plan not confirmed</span>';
      steps = `${planUnknown('/settings', ended, !allEncrypted(cameras))}
  ${steps}`;
    } else if (blocked) {
      planCopy = `<span class="chip off">No camera to save</span> ${ALL_ENCRYPTED}`;
      steps = `${planLater(ended)}
  <div class="act"><a class="btn gold" href="/ring/linked"><span>Review cameras</span></a></div>`;
    } else if (ended) {
      const counts = await stores.archive.counts(accountIds, 0);
      planCopy = `<span class="chip warn">Saving is paused</span> Your plan ended ${escapeHtml(ended)}. ${clipsStay(counts.kept)}`;
      steps = `<h3>Restart your plan in Ring My Apps</h3>
  ${planSteps(true, '/settings', checked)}`;
    } else {
      planCopy = `<span class="chip off">Not saving yet</span>${checked ? '' : ' Ring shows no active plan.'}`;
      steps = `<h3>Start your plan in the Ring Appstore</h3>
  ${planSteps(false, '/settings', checked)}`;
    }

    const driveRow =
      status.driveStatus === 'active' && status.driveFull
        ? `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow"><strong>Google Drive</strong><div class="bad">Full · Free up space today to save waiting clips</div></div><a href="/ring/linked">Manage</a></li>`
        : status.driveStatus === 'active'
          ? `<li><span class="tick" aria-hidden="true">✓</span><div class="grow"><strong>Google Drive</strong><div class="sub">Connected · Plain MP4s in the Everkeep folder</div></div><a href="/ring/linked">Manage</a></li>`
          : status.driveStatus === 'needs_reconnect'
            ? `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow"><strong>Google Drive</strong><div class="bad">Signed out · Reconnect today to save waiting clips</div></div><a class="btn gold sm" href="/ring/linked"><span>Reconnect</span></a></li>`
            : `<li><span class="tick muted" aria-hidden="true">·</span><div class="grow"><strong>Google Drive</strong><div class="sub">Not connected yet</div></div><a class="btn sm" href="/ring/linked"><span>Connect Google Drive</span></a></li>`;

    const pcRow = pc
      ? `<li><span class="tick ${status.pcPaired > 0 ? '' : 'muted'}" aria-hidden="true">${status.pcPaired > 0 ? '✓' : '·'}</span><div class="grow"><strong>PC or NAS</strong><div class="sub">${status.pcPaired > 0 ? `${status.pcPaired} connected` : 'Not connected yet'}</div></div><a href="/ring/linked">Manage</a></li>`
      : '';

    const cameraListHtml =
      cameras.length > 0
        ? `<ul class="rows">${cameras
            .map(
              (c) =>
                `<li>${cameraState(c, paid(c), signedOut, current(c), planKnown(c))}<a href="/ring/linked">Details</a></li>`,
            )
            .join('')}</ul>${
            !signedOut && cameras.some((c) => current(c) && c.online === false)
              ? `<p class="sub">${OFFLINE_MEANS}</p>`
              : ''
          }${
            !signedOut && !cameras.every(current)
              ? '<p class="sub">Ring did not answer the last time we asked, so camera details may be out of date.</p>'
              : ''
          }`
        : signedOut
          ? '<p class="sub">Your cameras can be checked after Ring is linked again.</p>'
          : !answered
            ? '<p class="sub">We could not read your cameras from Ring. Try again in a few minutes.</p>'
            : // Without a plan, the plan panel above already says how to start in Ring.
              noCameras(status.planActive ? '/settings' : undefined);

    const body = `${signedOut ? RING_SIGNED_OUT : ''}
<section class="panel">
  <h2>Plan · Automatic backup</h2>
  ${checked && !signedOut && !unknown ? checkedNotice(status.planActive ? (answered ? 'active' : 'no_answer') : 'none') : ''}
  <p>${planCopy}</p>
  <p class="sub">${!signedOut && paidCount ? `${paidCount} ${paidCount === 1 ? 'camera' : 'cameras'} in your plan. ` : ''}${unknown || blocked ? '' : `${PRICE}. Billed by Ring.`}</p>
  ${steps}
</section>

<section class="stack-sm">
  <h2>Where clips are saved</h2>
  <ul class="rows">
    ${driveRow}
    ${pcRow}
  </ul>
</section>

<section class="stack-sm">
  <div class="spread">
    <h2>Cameras</h2>
    <a href="/ring/linked">Add another camera</a>
  </div>
  ${cameraListHtml}
</section>

<section class="panel">
  <h2>Sound and alerts</h2>
  <p>Clips are saved without sound.</p>
  <p class="sub">Time zone: <strong>${escapeHtml(timeZone)}</strong> · Signed in as <strong>${escapeHtml(user.email)}</strong></p>
  <div class="row">
    <a class="btn soft sm" href="/settings/emails"><span>Email alerts</span></a>
    <a class="btn soft sm" href="/onboarding"><span>Setup guide</span></a>
  </div>
</section>

<section class="panel">
  <h2>Account</h2>
  <p class="sub">${DELETION_BILLING}</p>
  <div class="row"><a class="btn danger sm" href="/account/delete"><span>Delete my account</span></a> <a href="/delete-data">What gets deleted</a></div>
</section>`;

    res.status(200).type('html').send(page('Settings', body, { nav: 'settings' }));
  });

  router.get('/activity', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      res
        .status(401)
        .type('html')
        .send(
          page('Not signed in', SIGN_IN, { standalone: true }),
        );
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const connections = await stores.connections.listByUser(user.id);
    const accountIds = connections.map((c) => c.accountId);
    const signedOut = new Set(
      connections.filter(({ status }) => status === 'needs_relink').map((c) => c.accountId),
    );
    await deps.coverage.checkFirst(accountIds.filter((id) => !signedOut.has(id)));
    const current = (accountId: string) =>
      deps.coverage.isCurrent(accountId) && !signedOut.has(accountId);
    const cameras = await stores.cameras.list(accountIds);
    const byId = new Map(cameras.map((c) => [c.deviceId, c]));
    const items = await stores.archive.search({ accountIds, limit: 30 });

    // The last seven dates on the customer's clock. A date is not always 24 hours long.
    const today = Date.parse(`${localDateTime(now(), timeZone).date}T00:00:00Z`);
    const days = await Promise.all(
      Array.from({ length: 7 }, async (_, index) => {
        const day = today - (6 - index) * DAY_MS;
        const date = new Date(day).toISOString().slice(0, 10);
        const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(day);
        const ranges = timeRanges({ from: date, to: date }, timeZone) ?? [];
        return { label, ...(await stores.archive.tally(accountIds, ranges)) };
      }),
    );
    const maxSaved = Math.max(1, ...days.map((d) => d.saved));
    const count = (n: number) => n.toLocaleString('en-US');
    const saved = days.reduce((sum, d) => sum + d.saved, 0);
    const missed = days.reduce((sum, d) => sum + d.missed, 0);
    // An empty place under the other days keeps all bars on one line.
    const missedHtml = (n: number) =>
      missed ? `<span class="bar-miss" aria-hidden="true">${n ? count(n) : ''}</span>` : '';
    const barsHtml = `<ul class="bars">${days
      .map((d) => {
        const level = d.saved > 0 ? Math.max(1, Math.min(10, Math.round((d.saved / maxSaved) * 10))) : 0;
        const summary = `${escapeHtml(d.label)}: ${count(d.saved)} saved${d.missed ? `, ${count(d.missed)} not saved` : ''}`;
        return `<li class="bar-col"><span class="sr-only">${summary}</span><span aria-hidden="true">${count(d.saved)}</span><div class="bar-fill h-${level}" aria-hidden="true"></div>${missedHtml(d.missed)}<span aria-hidden="true">${escapeHtml(d.label)}</span></li>`;
      })
      .join('')}</ul>`;
    const keyHtml = missed
      ? `<p class="sub bar-key"><span><i aria-hidden="true"></i>${count(saved)} saved</span> <span><i class="missed" aria-hidden="true"></i>${count(missed)} not saved</span></p>`
      : '<p class="sub">Saved clips per day.</p>';

    const feedHtml =
      items.length > 0
        ? `<ul class="rows">${items
            .map((item) => {
              const when = dateAndTime(item.time, timeZone);
              if (item.gap) {
                const name = byId.get(item.gap.deviceId)?.name ?? 'Camera';
                return `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow"><strong>${escapeHtml(name)} offline</strong><div class="sub">${escapeHtml(gapTimes(item.gap, timeZone, current(item.gap.accountId)))}</div></div><span class="muted">${escapeHtml(when.date)}</span></li>`;
              }
              const { clip } = item;
              const name = byId.get(clip.deviceId)?.name ?? clip.deviceName ?? 'Camera';
              const statusText = pc
                ? clipStatus(clip, item.onPc)
                : clip.status === 'saved'
                  ? 'In Google Drive'
                  : clip.status === 'waiting' && clip.reason !== 'storage_full'
                    ? 'Saving clip'
                    : clipStatus(clip, false);
              return `<li>${clipTick(clip.status)}<div class="grow"><strong>${escapeHtml(name)} · ${escapeHtml(clipType(clip))}</strong><div class="sub">${escapeHtml(statusText)}</div></div><span class="muted">${escapeHtml(when.date)}, ${escapeHtml(when.time)}</span></li>`;
            })
            .join('')}</ul>`
        : '<div class="panel"><p>Nothing yet. Clips and offline times show here.</p></div>';

    const body = `<section class="panel">
  <h2>Past 7 days</h2>
  ${saved + missed > 0 ? `${keyHtml}\n  ${barsHtml}` : '<p class="sub">No clips saved.</p>'}
</section>
<section class="stack-sm">
  <h2>Recent activity</h2>
  ${feedHtml}
</section>`;

    res.status(200).type('html').send(page('Activity', body, { nav: 'activity' }));
  });

  // The old address of the email settings.
  router.get('/alerts', (_req, res) => res.redirect(301, '/settings/emails'));

  router.get('/help', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      res
        .status(401)
        .type('html')
        .send(
          page('Not signed in', SIGN_IN, { standalone: true }),
        );
      return;
    }
    const body = `<section class="stack">
  <div class="panel">
    <h2>Quick checks</h2>
    <ul class="rows">
      <li><span class="tick" aria-hidden="true">1</span><div class="grow"><strong>Reconnect Google Drive</strong><div class="sub">If Google Drive signed out, reconnect today so waiting clips can finish saving.</div></div><a href="/ring/linked">Open</a></li>
      ${
        pc
          ? '<li><span class="tick" aria-hidden="true">2</span><div class="grow"><strong>My PC was off</strong><div class="sub">When your computer is back on, it catches up automatically on clips still available in Ring.</div></div><a href="/ring/linked">Check</a></li>'
          : ''
      }
      <li><span class="tick" aria-hidden="true">${pc ? '3' : '2'}</span><div class="grow"><strong>A quiet camera or a missing clip</strong><div class="sub">${MISSING_CLIPS} Also check in Ring My Apps that the camera is in your Everkeep plan.</div></div><a href="/ring/linked">Cameras</a></li>
      <li><span class="tick" aria-hidden="true">${pc ? '4' : '3'}</span><div class="grow"><strong>Encrypted camera</strong><div class="sub">Pause TAKE or turn off video encryption in the Ring app, then tap Check again. Or drop your own MP4 into an Incident.</div></div><a href="/incidents">Incidents</a></li>
      <li><span class="tick" aria-hidden="true">${pc ? '5' : '4'}</span><div class="grow"><strong>A camera is not in the list</strong><div class="sub">Ring does not share cameras with end-to-end encryption. Turn it off for that camera in the Ring app, then check again.</div></div><a href="/ring/linked">Cameras</a></li>
    </ul>
  </div>
  <div class="panel">
    <h2>How Everkeep works</h2>
    <p class="sub">See how saving works, or check what is left to set up.</p>
    <div class="row">
      <a class="btn soft sm" href="/how-it-works"><span>How it works</span></a>
      <a class="btn soft sm" href="/onboarding"><span>Setup checklist</span></a>
      <button class="btn soft sm" type="button" data-tour-open hidden><span>Quick tour</span></button>
    </div>
  </div>
  <div class="panel">
    <h2>Contact and policies</h2>
    <div class="row">
      <a class="btn soft sm" href="/support"><span>Contact support</span></a>
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/delete-data">Delete data</a>
    </div>
  </div>
</section>
${tour({ pc })}`;

    res.status(200).type('html').send(page('Help', body, { nav: 'help' }));
  });

  router.get('/how-it-works', async (req, res) => {
    const user = await signedIn(req);
    const steps = [
      [
        'Choose your cameras',
        `Open the Ring app, find Everkeep in the Ring Appstore and pick the cameras to save. ${PRICE}, billed by Ring.`,
      ],
      [
        pc ? 'Connect Google Drive or your computer' : 'Connect your Google Drive',
        'Everkeep only sees the files it creates there.',
      ],
      [
        'New clips save themselves',
        'Motion and doorbell clips, as plain MP4s without sound. Yours to keep, even if you cancel.',
      ],
    ];
    const body = `<ol class="rows bare">${steps
      .map(
        ([title, words], index) =>
          `<li><span class="tick" aria-hidden="true">${index + 1}</span><div class="grow"><strong>${title}</strong><div class="sub">${words}</div></div></li>`,
      )
      .join('')}</ol>
<p class="sub">Need to show someone what happened? Put the clips in an Incident and download them with a PDF summary.</p>`;

    res
      .status(200)
      .type('html')
      .send(
        user
          ? page(
              'How it works',
              `<div class="panel">${body}
<div class="row act"><a class="btn" href="/clips"><span>Go to Clips</span></a><a class="btn soft" href="/help"><span>Back to Help</span></a></div></div>`,
              { nav: 'help' },
            )
          : page(
              'How it works',
              `${body}
<p>Already use Everkeep? <a href="/auth/sign-in">Sign in</a></p>`,
              { standalone: true },
            ),
      );
  });

  router.get('/onboarding', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      res
        .status(401)
        .type('html')
        .send(
          page('Not signed in', SIGN_IN, { standalone: true }),
        );
      return;
    }
    const accountIds = (await stores.connections.listByUser(user.id)).map((c) => c.accountId);
    let status = await readLiveStatus(deps, accountIds, now());
    if (!status.planActive) {
      await askRing(accountIds);
      status = await readLiveStatus(deps, accountIds, now());
    }
    // Asking Ring is what tells us whether it still accepts us.
    const connections = await stores.connections.listByUser(user.id);
    const cameras = (await stores.cameras.list(accountIds)).filter((c) => !c.removedAt);
    const billing = new Map(
      await Promise.all(accountIds.map(async (id) => [id, await stores.billing.get(id)] as const)),
    );
    const savable = cameras.filter(
      (c) => c.encrypted !== true && isPaid(c, billing.get(c.accountId), now()),
    );
    const unknown =
      !status.planActive && !accountIds.every((id) => deps.coverage.isPlanCurrent(id));
    const blocked = !status.planActive && !unknown && allEncrypted(cameras);
    const noSavableCamera = blocked || (status.planActive && savable.length === 0);
    const until =
      status.paidThrough === undefined
        ? undefined
        : dateAndTime(status.paidThrough, user.timeZone ?? DEFAULT_TIME_ZONE).date;
    const { driveStatus, driveFull, kept } = status;
    const linked =
      connections.length > 0 && connections.every((c) => c.status !== 'needs_relink');

    const steps: { title: string; done: boolean; words: string; action?: [string, string] }[] = [
      {
        title: 'Ring linked',
        done: linked,
        words: linked ? '' : 'Open Everkeep from the Ring app.',
      },
      {
        title: 'Plan active',
        done: status.planActive,
        words: status.planActive
          ? `Paid through ${until}.`
          : !linked
            ? 'Your plan can be checked after Ring is linked again.'
            : unknown
              ? `Ring did not answer, so your plan is not confirmed.${until ? ` Ring last showed a plan that ended ${until}.` : ''}`
              : blocked
                ? `${ALL_ENCRYPTED} A plan would not save anything now.`
                : `${until ? `Your plan ended ${until}. ` : ''}${PRICE}, billed by Ring.`,
        action: unknown
          ? ['Check again', '/settings?checked=1']
          : blocked
            ? ['Review cameras', '/ring/linked']
            : [until ? 'How to restart' : 'How to start', '/settings'],
      },
      {
        title: pc ? 'Google Drive or your PC connected' : 'Google Drive connected',
        done: (driveStatus === 'active' && !driveFull) || (pc && status.pcPaired > 0),
        words: driveFull
          ? 'It is full. Free up space today to save waiting clips.'
          : driveStatus === 'needs_reconnect'
            ? 'Google signed Everkeep out.'
            : 'Clips go to a folder called Everkeep.',
        action: driveFull
          ? ['See what fills it', GOOGLE_STORAGE]
          : [driveStatus === 'needs_reconnect' ? 'Reconnect' : 'Connect', '/ring/linked'],
      },
      {
        title: 'First clip saved',
        done: kept > 0,
        words:
          kept > 0
            ? `${kept.toLocaleString('en-US')} ${kept === 1 ? 'clip' : 'clips'} saved.`
            : noSavableCamera
              ? cameras.length === 0
                ? 'Everkeep has no camera from Ring right now.'
                : 'None of your cameras can be saved right now.'
              : 'Press your doorbell or walk past a camera. It takes a few minutes.',
        action: noSavableCamera ? ['Review cameras', '/ring/linked'] : ['Open Clips', '/clips'],
      },
    ];
    const left = steps.filter(({ done }) => !done).length;
    const next = steps.findIndex(({ done }) => !done);

    const body = `<section class="panel">
  <div class="steps" role="img" aria-label="${steps.length - left} of ${steps.length} steps done">${steps
    .map(({ done }) => `<i${done ? ' class="on"' : ''}></i>`)
    .join('')}</div>
  <h2>${left === 0 ? 'Everkeep is set up' : `${['One step', 'Two steps', 'Three steps', 'Four steps'][left - 1]} left`}</h2>
  <ol class="rows bare">${steps
    .map(({ title, done, words, action }, index) => {
      const look = done ? '' : index === next ? ' busy' : ' muted';
      const button =
        index === next && action
          ? `<div class="act"><a class="btn gold sm" href="${action[1]}"><span>${action[0]}</span></a></div>`
          : '';
      return `<li><span class="tick${look}" aria-hidden="true">${done ? '✓' : index + 1}</span><div class="grow"><strong>${title}</strong><span class="sr-only">${done ? ', done' : ', not done yet'}</span>${words ? `<div class="sub">${words}</div>` : ''}${button}</div></li>`;
    })
    .join('')}</ol>
  ${left === 0 ? '<div class="act"><a class="btn" href="/clips"><span>Open Clips</span></a></div>' : ''}
</section>`;

    res.status(200).type('html').send(page('Setup', body, { nav: 'help' }));
  });

  return router;
}
