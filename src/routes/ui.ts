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
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml, page } from '../html.js';
import type { Sessions } from '../session.js';
import type { CameraRecord, Stores } from '../store/types.js';
import { dateAndTime } from '../time.js';
import { auroraBannerSvg } from '../ui/pine.js';
import { isPaid } from '../ui/nextStep.js';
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
function cameraState(camera: CameraRecord & { online?: boolean }, paid: boolean): string {
  const [mark, look, words] = camera.encrypted
    ? ['!', 'gap', 'Encrypted · Cannot save while encryption is on']
    : !paid
      ? ['·', 'muted', 'Not in your plan · Not saved']
      : camera.online === false
        ? ['!', 'gap', 'In your plan · Offline now']
        : camera.encrypted === undefined
          ? ['·', 'muted', 'In your plan · Ring did not say whether it is encrypted']
          : ['✓', '', 'In your plan'];
  return `<span class="tick ${look}" aria-hidden="true">${mark}</span><div class="grow"><strong>${escapeHtml(camera.name)}</strong><div class="sub">${words}</div></div>`;
}

export function uiRouter(deps: UiRouterDeps): Router {
  const { sessions, stores, pc } = deps;
  const now = deps.now ?? Date.now;
  const router = Router();

  async function signedIn(req: Request) {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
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
          `<p>Every new Ring clip, saved automatically to ${pc ? 'your own computer and Google Drive' : 'your own Google Drive'}. Plain MP4s. Yours to keep, even if you cancel.</p>
<p class="sub">$2.99 per camera, per month. Open Everkeep from the Ring app to connect your cameras.</p>
<div class="row">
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
    if (!status.planActive) {
      // "Check my plan" leads here, often right after paying: ask Ring now. When Ring
      // does not answer, the page shows what Ring said before.
      await Promise.all(accountIds.map((id) => deps.coverage.list(id).catch(() => undefined)));
      status = await readLiveStatus(deps, accountIds, now());
    }
    const connections = await stores.connections.listByUser(user.id);
    const cameras = (await stores.cameras.list(accountIds)).filter((c) => !c.removedAt);

    const billing = new Map(
      await Promise.all(accountIds.map(async (id) => [id, await stores.billing.get(id)] as const)),
    );
    const paid = (camera: CameraRecord) => isPaid(camera, billing.get(camera.accountId), now());
    const paidCount = cameras.filter(paid).length;

    // Billing status: "Paid through [date]" (never "Renews").
    let planCopy: string;
    let planSteps = `<h3>Change or cancel</h3>
  <p>${CANCEL_STEPS} Saved clips stay where they are.</p>`;
    if (status.planActive && status.paidThrough) {
      const until = dateAndTime(status.paidThrough, timeZone).date;
      planCopy = `<span class="chip">Active</span> <strong>Paid through ${escapeHtml(until)}</strong>`;
    } else if (status.planActive) {
      planCopy = '<span class="chip">Active</span>';
    } else if (status.paidThrough && status.paidThrough <= now()) {
      const ended = dateAndTime(status.paidThrough, timeZone).date;
      planCopy = `<span class="chip warn">Saving is paused</span> Your plan ended ${escapeHtml(ended)}.`;
      planSteps = `<h3>Restart your plan in Ring My Apps</h3>
  <p>Open Ring My Apps in the Ring app, restart your Everkeep plan, then come back to this page. Saved clips stay where they are.</p>`;
    } else {
      planCopy = `<span class="chip off">Saving is paused</span> Start your plan in Ring My Apps.`;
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
                `<li>${cameraState(c, paid(c))}<a href="/ring/linked">Details</a></li>`,
            )
            .join('')}</ul>`
        : '<p class="sub">No cameras synced yet. <a href="/ring/linked">Check cameras</a></p>';

    const signedOut = connections.some((c) => c.status === 'needs_relink');
    const body = `${signedOut ? RING_SIGNED_OUT : ''}
<section class="panel">
  <h2>Plan · Automatic backup</h2>
  <p>${planCopy}</p>
  <p class="sub">${paidCount ? `${paidCount} ${paidCount === 1 ? 'camera' : 'cameras'} in your plan. ` : ''}$2.99 per camera, per month.</p>
  ${planSteps}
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
    const accountIds = (await stores.connections.listByUser(user.id)).map((c) => c.accountId);
    const cameras = await stores.cameras.list(accountIds);
    const byId = new Map(cameras.map((c) => [c.deviceId, c]));
    const items = await stores.archive.search({ accountIds, limit: 60 });

    // Real 7-day saved vs missed bar chart (zero fake counts).
    const todayStart = now() - 6 * DAY_MS;
    const days = Array.from({ length: 7 }, (_, idx) => {
      const ts = todayStart + idx * DAY_MS;
      const label = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(ts);
      const key = dateAndTime(ts, timeZone).date;
      return { key, label, saved: 0, missed: 0 };
    });
    const dayByKey = new Map(days.map((d) => [d.key, d]));
    for (const item of items) {
      if (!item.clip) continue;
      const bucket = dayByKey.get(dateAndTime(item.time, timeZone).date);
      if (!bucket) continue;
      if (item.clip.status === 'saved') bucket.saved += 1;
      else if (item.clip.status === 'not_saved') bucket.missed += 1;
    }
    const maxSaved = Math.max(1, ...days.map((d) => d.saved));
    const barsHtml = `<div class="bars">${days
      .map((d) => {
        const level = d.saved > 0 ? Math.max(1, Math.min(10, Math.round((d.saved / maxSaved) * 10))) : 0;
        return `<div class="bar-col"><span>${d.saved}</span><div class="bar-fill h-${level}" title="${d.saved} saved"></div>${d.missed > 0 ? `<div class="bar-miss" title="${d.missed} not saved"></div>` : ''}<span>${escapeHtml(d.label)}</span></div>`;
      })
      .join('')}</div>`;

    const feedHtml =
      items.length > 0
        ? `<ul class="rows">${items
            .slice(0, 30)
            .map((item) => {
              const when = dateAndTime(item.time, timeZone);
              if (item.gap) {
                const name = byId.get(item.gap.deviceId)?.name ?? 'Camera';
                return `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow"><strong>${escapeHtml(name)} offline</strong><div class="sub">${escapeHtml(gapTimes(item.gap, timeZone))}</div></div><span class="muted">${escapeHtml(when.date)}</span></li>`;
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
        : '<div class="panel"><p>No activity recorded yet. New clips and offline gaps appear here automatically.</p></div>';

    const body = `<section class="panel">
  <h2>Past 7 days</h2>
  <p class="sub">Saved clips per day${days.some((d) => d.missed > 0) ? ' · ember marks any clip that could not be saved' : ''}.</p>
  ${barsHtml}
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
      <li><span class="tick" aria-hidden="true">${pc ? '3' : '2'}</span><div class="grow"><strong>A quiet camera</strong><div class="sub">Check two Ring settings: Motion Recording is turned on, and the camera is included in your Everkeep plan in Ring My Apps.</div></div><a href="/ring/linked">Cameras</a></li>
      <li><span class="tick" aria-hidden="true">${pc ? '4' : '3'}</span><div class="grow"><strong>Encrypted camera</strong><div class="sub">Pause TAKE or turn off video encryption in the Ring app, then tap Check again. Or drop your own MP4 into an Incident.</div></div><a href="/incidents">Incidents</a></li>
      <li><span class="tick" aria-hidden="true">${pc ? '5' : '4'}</span><div class="grow"><strong>A camera is not in the list</strong><div class="sub">Ring does not share cameras with end-to-end encryption. Turn it off for that camera in the Ring app, then check again.</div></div><a href="/ring/linked">Cameras</a></li>
    </ul>
  </div>
  <div class="panel">
    <h2>How Everkeep works</h2>
    <p class="sub">Replay the 3-step setup guide anytime.</p>
    <div class="row">
      <a class="btn soft sm" href="/how-it-works"><span>Replay tour</span></a>
      <a class="btn soft sm" href="/onboarding"><span>Setup checklist</span></a>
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
</section>`;

    res.status(200).type('html').send(page('Help', body, { nav: 'help' }));
  });

  router.get('/how-it-works', async (req, res) => {
    const user = await signedIn(req);
    const destText = pc ? 'To your own computer and Google Drive' : 'To your own Google Drive';
    const body = `<div class="stack">
  <div class="vault">
    ${auroraBannerSvg(880, 180, 'hw')}
    <div>
      <p class="what">Own your Ring footage</p>
      <p class="sub">Plain MP4 files. Yours to keep, even if you cancel.</p>
    </div>
  </div>
  <div class="panel">
    <ul class="rows">
      <li><span class="tick" aria-hidden="true">1</span><div class="grow"><strong>Pick your cameras</strong><div class="sub">Connect once from the Ring app. Only cameras in your $2.99/camera/month plan are saved.</div></div></li>
      <li><span class="tick" aria-hidden="true">2</span><div class="grow"><strong>${destText}</strong><div class="sub">Every new motion and doorbell clip saves automatically as a normal MP4. Everkeep keeps zero video library on its servers.</div></div></li>
      <li><span class="tick" aria-hidden="true">3</span><div class="grow"><strong>One tap for a clear case record</strong><div class="sub">Group clips and offline gaps into an Incident, add your notes or MP4s, and download plain MP4s with a clear summary PDF.</div></div></li>
    </ul>
    <div class="row">
      <a class="btn" href="${user ? '/clips' : '/auth/sign-in'}"><span>${user ? 'Go to Clips' : 'Sign in'}</span></a>
      ${user ? '<a class="btn soft" href="/help"><span>Back to Help</span></a>' : ''}
    </div>
  </div>
</div>`;

    res
      .status(200)
      .type('html')
      .send(page('How it works', body, user ? { nav: 'help' } : { standalone: true }));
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
    const status = await readLiveStatus(deps, accountIds, now());
    const step1 = true;
    const step2 = status.driveStatus === 'active' || (pc && status.pcPaired > 0);
    const step3 = status.kept > 0;
    const destLabel = pc ? 'Connect Google Drive or your PC' : 'Connect Google Drive';

    const body = `<section class="panel">
  <div class="steps" role="img" aria-label="Setup progress: ${[step1, step2, step3].filter(Boolean).length} of 3 steps done">
    <i class="${step1 ? 'on' : ''}"></i>
    <i class="${step2 ? 'on' : ''}"></i>
    <i class="${step3 ? 'on' : ''}"></i>
  </div>
  <h2>First-run setup</h2>
  <ul class="rows">
    <li><span class="tick" aria-hidden="true">✓</span><div class="grow"><strong>1. Ring account linked</strong><div class="sub">Your cameras are connected.</div></div><span class="chip">Done</span></li>
    <li><span class="tick ${step2 ? '' : 'busy'}" aria-hidden="true">${step2 ? '✓' : '2'}</span><div class="grow"><strong>2. ${destLabel}</strong><div class="sub">${step2 ? 'Destination connected and ready.' : 'Pick where your plain MP4 clips should land.'}</div></div>${step2 ? '<span class="chip">Done</span>' : '<a class="btn gold sm" href="/ring/linked"><span>Connect</span></a>'}</li>
    <li><span class="tick ${step3 ? '' : 'muted'}" aria-hidden="true">${step3 ? '✓' : '3'}</span><div class="grow"><strong>3. First clip saved</strong><div class="sub">${step3 ? `${status.kept.toLocaleString('en-US')} clips kept.` : 'Ring a doorbell or trigger motion to test automatic saving.'}</div></div>${step3 ? '<span class="chip">Done</span>' : '<a class="btn soft sm" href="/clips"><span>Watch Clips</span></a>'}</li>
  </ul>
  <div class="row">
    <a class="btn" href="/clips"><span>Open Clips</span></a>
    <a class="btn soft" href="/settings"><span>Settings</span></a>
  </div>
</section>`;

    res.status(200).type('html').send(page('Setup', body, { nav: 'help' }));
  });

  return router;
}
