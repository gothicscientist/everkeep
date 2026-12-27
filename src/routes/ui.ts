/**
 * Pine v4 Aurora everyday screens and live status API:
 * - / (landing redirect or calm Ring Appstore entry)
 * - /settings (plan "Paid through", destinations, cameras, save sound, alerts, delete)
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
import { type PcStatus, pcTick } from '../companion/status.js';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml, page } from '../html.js';
import { frontPage, howItWorksPage, howItWorksSteps } from '../ui/front.js';
import { CLOUD, type CloudPlace, type CloudStatus, MONTH_USED, percentUsed, PLAN_LONG, spaceUsed } from '../ui/cloud.js';
import { tour } from '../ui/tour.js';
import type { Sessions } from '../session.js';
import type { CameraRecord, Stores } from '../store/types.js';
import { dateAndTime, DEFAULT_TIME_ZONE, timeRanges } from '../time.js';
import { GOOGLE_STORAGE, isPaid, motionOff } from '../ui/nextStep.js';
import {
  checkButton,
  checkedNotice,
  clipsAfterPlan,
  clipsStay,
  DO_NOT_PAY_AGAIN,
  ENCRYPTED_BEFORE,
  offerFor,
  planLater,
  planSteps,
  planUnknown,
  PLAN_NAME,
  PRICE,
  PRICE_LINE,
} from '../ui/plan.js';
import {
  ALL_ENCRYPTED,
  MISSING_CLIPS,
  cameraOnline,
  offlineLine,
  noCameras,
  THESE_ENCRYPTED,
} from '../ui/ringSettings.js';
import {
  CANCEL_STEPS,
  RING_SIGNED_OUT,
  SIGN_IN,
  timeZoneSelect,
} from './account.js';
import { keepSelect, keepWords } from './keep.js';
import { type AccountState, type PlanState, readAccounts, readPlace, savedPlaces } from './accountState.js';
import { clipStatus, clipTick, clipType, gapTimes } from './archive.js';
import { cameraChoice, choiceLine, skipMark, skipped } from '../ui/whatToSave.js';

export interface UiRouterDeps {
  sessions: Sessions;
  stores: Stores;
  coverage: Coverage;
  drive?: DriveDestination;
  /** True only when COMPANION_ENABLED=true. False = strictly Google Drive only. */
  pc: boolean;
  /** Absent while Everkeep cloud is switched off. */
  cloud?: CloudPlace;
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
  pc?: PcStatus;
}

async function readLiveStatus(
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
  let live = false;
  let driveStatus: LiveStatus['driveStatus'] = 'none';
  let driveFull = false;
  let planActive = false;
  let paidThrough: number | undefined;
  let pcPaired = 0;
  let pc: PcStatus | undefined;

  for (const accountId of accountIds) {
    const place = await readPlace(deps, accountId, now);
    if (place.driveStatus === 'active') driveStatus = 'active';
    else if (place.driveStatus === 'needs_reconnect' && driveStatus !== 'active') {
      driveStatus = 'needs_reconnect';
    }
    driveFull ||= place.driveFull;
    pcPaired += place.pcPaired;
    // The one that needs the customer first, then one that is off.
    if (place.pc && (!pc || (place.pc.bad && !pc.bad) || (!pc.problem && place.pc.problem))) {
      pc = place.pc;
    }
    const billing = await deps.stores.billing.get(accountId);
    const ends = (billing?.coverage ?? []).map((entry) => entry.expiresAt);
    if (ends.length > 0) {
      const until = Math.max(...ends);
      const active = until > now;
      planActive ||= active;
      paidThrough = Math.max(paidThrough ?? until, until);
      // The plan of one Ring account saves nothing to the Google Drive of another.
      live ||= active && place.saving && !place.monthUsed;
    }
  }

  return {
    live,
    copying: counts.copying,
    kept: counts.kept,
    driveStatus,
    driveFull,
    planActive,
    paidThrough,
    pcPaired,
    pc,
  };
}

/** The first Ring accounts that need the customer, all with the same need. Unknown plans come first. */
function firstNeed(accounts: AccountState[]): AccountState[] {
  const having = (plan: PlanState) => accounts.filter((account) => account.plan === plan);
  // Someone with an active plan may well have left the other account without one on purpose.
  const order: PlanState[] =
    having('active').length > 0
      ? ['unknown', 'active']
      : ['unknown', 'ended', 'new', 'blocked', 'signed_out'];
  return order.map(having).find((group) => group.length > 0) ?? [];
}

/** One camera in Settings: its name, whether Ring can reach it, and a 1-2 word plan chip. */
function cameraState(
  camera: CameraRecord & { online?: boolean },
  paid: boolean,
  signedOut: boolean,
  current: boolean,
  planKnown: boolean,
  destinationReady: boolean,
): string {
  const online = current && !signedOut ? camera.online : undefined;
  const [cls, label] = camera.encrypted
    ? ['warn', 'Encrypted']
    : signedOut
      ? ['off', 'Signed out']
      : !paid
        ? [planKnown ? 'off' : 'warn', planKnown ? 'Not in plan' : 'Unconfirmed']
        : online === false
          ? ['off', 'In plan']
          : current && camera.motionOff
            ? ['warn', 'Motion off']
            : camera.encrypted === undefined
              ? ['off', 'Unverified']
              : ['', destinationReady ? 'Saving' : 'In plan'];
  const choosable = paid && !signedOut && camera.encrypted === false && camera.isCamera;
  const row = `<div class="grow${online === false ? ' cam-off' : ''}"><strong>${escapeHtml(camera.name)}</strong>${cameraOnline(online)}${choosable ? choiceLine(camera) : ''}</div><span class="chip${cls ? ` ${cls}` : ''}">${label}</span>`;
  return choosable ? cameraChoice(camera, row) : `<li>${row}</li>`;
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
      .send(frontPage({ pc, app: true }));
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
    const connections = await stores.connections.listByUser(user.id);
    const accountIds = connections.map((c) => c.accountId);
    const checked = req.query.checked === '1';
    let answered = true;
    // Only Ring can say what is true after a restart. A customer who asks for a check gets a full one.
    const first = checked ? [] : accountIds.filter((id) => !deps.coverage.wasChecked(id));
    // "Check my plan" leads back here, often right after paying: ask Ring now.
    // And only Ring can say that it shares no cameras.
    const again = (await readAccounts(deps, connections, timeZone, now()))
      .filter(
        ({ accountId, plan, cameras }) =>
          !first.includes(accountId) && (checked || plan !== 'active' || cameras.length === 0),
      )
      .map(({ accountId }) => accountId);
    if (first.length + again.length > 0) {
      const [, answeredAgain] = await Promise.all([
        deps.coverage.checkFirst(first),
        askRing(again),
      ]);
      answered = answeredAgain && first.every((id) => deps.coverage.isCurrent(id));
    }
    // Asking Ring is what tells us whether it still accepts us.
    const accounts = await readAccounts(
      deps,
      await stores.connections.listByUser(user.id),
      timeZone,
      now(),
    );
    const status = await readLiveStatus(deps, accountIds, now());
    const several = accounts.length > 1;
    const signedOut = accounts.some(({ plan }) => plan === 'signed_out');
    const cameras = accounts.flatMap((account) => account.cameras);

    const billing = new Map(
      await Promise.all(accountIds.map(async (id) => [id, await stores.billing.get(id)] as const)),
    );
    const paid = (camera: CameraRecord) => isPaid(camera, billing.get(camera.accountId), now());
    const paidCount = accounts
      .filter(({ plan }) => plan === 'active')
      .flatMap((account) => account.cameras)
      .filter(paid).length;
    const current = (camera: CameraRecord) => deps.coverage.isCurrent(camera.accountId);
    const signedOutOf = (camera: CameraRecord) =>
      accounts.some((a) => a.accountId === camera.accountId && a.plan === 'signed_out');

    const day = (until?: number) =>
      until === undefined ? undefined : dateAndTime(until, timeZone).date;
    const encryptedWords = several ? THESE_ENCRYPTED : ALL_ENCRYPTED;
    /** Billing status: "Paid through [date]" (never "Renews"). */
    async function planWords({ accountId, plan, until, encrypted }: AccountState): Promise<string> {
      switch (plan) {
        case 'signed_out':
          return '<span class="chip off">Paused</span> Ring signed out.';
        case 'active':
          return `<span class="chip">Active</span> <strong>Paid through ${day(until)}</strong>${
            encrypted ? ' <span class="chip warn">Encrypted</span>' : ''
          }`;
        case 'unknown':
          return '<span class="chip warn">Unconfirmed</span>';
        case 'blocked':
          return `<span class="chip warn">Encrypted</span> ${encryptedWords}`;
        case 'ended': {
          const { kept } = await stores.archive.counts([accountId], 0);
          return `<span class="chip warn">Ended ${day(until)}</span> ${clipsStay(kept, await savedPlaces(deps, [accountId]), (time) => day(time)!)}`;
        }
        case 'new':
          return '<span class="chip off">No plan</span>';
      }
    }

    const group = firstNeed(accounts);
    const need = group[0]?.plan ?? 'new';
    const ended = group.length === 1 ? day(group[0]!.until) : undefined;
    const whose = several
      ? `<p class="sub">${group.map(({ label }) => escapeHtml(label)).join(' & ')}</p>`
      : '';
    const kinds = await savedPlaces(deps, accounts.map(({ accountId }) => accountId));
    // Before a place is chosen, there is nothing to say about it.
    const stay =
      deps.cloud && !kinds.cloud && !kinds.drive && !kinds.pc
        ? ''
        : `<span class="whole">${clipsAfterPlan(kinds)}</span>`;
    const cancelSteps = `${CANCEL_STEPS} <span class="whole">In the Ring app: My Apps → Everkeep.</span>`;
    const cancel = `<p class="sub">${cancelSteps} ${stay}</p>`;
    const reviewCameras = (look: string) =>
      `<div class="act"><a class="btn ${look}" href="/ring/linked"><span>Review cameras</span></a></div>`;
    const steps = {
      signed_out: cancel,
      active: `${!several && group[0]?.encrypted ? `${reviewCameras('gold')}\n  ` : ''}<p class="sub">${cancelSteps}</p>
  <p class="sub">If you cancel, new clips save through the paid date. ${stay}</p>`,
      unknown: `${whose}${planUnknown({
        page: '/settings',
        ended,
        offer: offerFor(group),
        encrypted: group.every(({ encrypted }) => encrypted),
      })}
  ${cancel}`,
      blocked: `${planLater(ended)}
  ${reviewCameras('gold')}`,
      ended: `${whose}${planSteps(true, '/settings', checked)}`,
      new: `${whose}${planSteps(false, '/settings', checked)}`,
    }[need];
    const wayOn = (account: AccountState): string => {
      const label =
        account.plan === 'blocked' || (account.plan === 'active' && account.encrypted)
          ? 'Review'
          : group.includes(account)
            ? undefined
            : { ended: 'Restart', new: 'Start' }[account.plan as string];
      return label ? `<a href="/ring/linked">${label}</a>` : '';
    };
    const planCopy = several
      ? `<ul class="rows bare">${(
          await Promise.all(
            accounts.map(
              async (account) =>
                `<li><div class="grow"><strong>${escapeHtml(account.label)}</strong><p>${await planWords(account)}</p></div>${wayOn(account)}</li>`,
            ),
          )
        ).join('')}</ul>`
      : `<div class="row">${accounts[0] ? await planWords(accounts[0]) : '<span class="chip off">No plan</span>'}</div>`;

    const asked = accounts.filter(({ plan }) => plan !== 'signed_out');
    const active = asked.filter(({ plan }) => plan === 'active');
    let notice = '';
    if (checked && !signedOut && need !== 'unknown') {
      if (active.some(({ accountId }) => !deps.coverage.isCurrent(accountId))) {
        notice = `${checkedNotice('no_answer')}\n  ${checkButton('/settings', true, 'soft')}`;
      } else if (active.length === 0) notice = checkedNotice('none');
      else if (active.length < asked.length) notice = checkedNotice('mixed');
      else notice = checkedNotice('active', false, active.length);
    }
    const planNamed = accounts.some(({ plan }) => plan === 'active' || plan === 'ended');
    const showPrice = need !== 'unknown' && need !== 'blocked';

    // With several places to choose from, the first one leads. Once one is used, the rest are extras.
    const placeUsed = accounts.some(({ place }) => place.ready);
    const cloudRowOf = (cloud: CloudStatus, label?: string) => {
      const row = (tick: string, words: string, way: string) =>
        `<li>${tick}<div class="grow"><strong>${CLOUD}</strong>${label ? `<div class="sub">${escapeHtml(label)}</div>` : ''}${words}</div>${way}</li>`;
      const manage = '<a href="/ring/linked">Manage</a>';
      if (cloud.downloadUntil !== undefined) {
        return row(
          '<span class="tick gap" aria-hidden="true">!</span>',
          `<div class="bad">Download by ${day(cloud.downloadUntil)}</div>`,
          manage,
        );
      }
      if (!cloud.chosen) {
        return row(
          '<span class="tick muted" aria-hidden="true">·</span>',
          '<div class="sub">Not used</div>',
          `<a class="btn${need === 'active' && !placeUsed ? '' : ' soft'} sm" href="/ring/linked"><span>Choose</span></a>`,
        );
      }
      return cloud.month === 'used'
        ? row('<span class="tick gap" aria-hidden="true">!</span>', `<div class="bad">${MONTH_USED}</div>`, manage)
        : row(
            '<span class="tick" aria-hidden="true">✓</span>',
            `<div class="sub">${cloud.month === 'high' ? percentUsed(cloud) : spaceUsed(cloud)}</div>`,
            manage,
          );
    };
    const clouds = accounts.flatMap(({ place: { cloud }, label }) => (cloud ? [{ cloud, label }] : []));
    const cloudRow = clouds.every(({ cloud }) => !cloud.chosen && cloud.downloadUntil === undefined)
      ? clouds.slice(0, 1).map(({ cloud }) => cloudRowOf(cloud)).join('')
      : clouds.map(({ cloud, label }) => cloudRowOf(cloud, several ? label : undefined)).join('');

    const driveRowOf = (
      { driveStatus, driveFull }: Pick<AccountState['place'], 'driveStatus' | 'driveFull'>,
      label?: string,
    ) => {
      const name = `<strong>Google Drive</strong>${label ? `<div class="sub">${escapeHtml(label)}</div>` : ''}`;
      return driveStatus === 'active' && driveFull
        ? `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow">${name}<div class="bad">Full</div></div><a href="/ring/linked">Manage</a></li>`
        : driveStatus === 'active'
          ? `<li><span class="tick" aria-hidden="true">✓</span><div class="grow">${name}<div class="sub">Connected</div></div><a href="/ring/linked">Manage</a></li>`
          : driveStatus === 'needs_reconnect'
            ? `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow">${name}<div class="bad">Signed out</div></div><a class="btn sm" href="/ring/linked"><span>Reconnect</span></a></li>`
            : `<li><span class="tick muted" aria-hidden="true">·</span><div class="grow">${name}<div class="sub">Not connected</div></div><a class="btn${need === 'active' && !deps.cloud ? '' : ' soft'} sm" href="/ring/linked"><span>Connect</span></a></li>`;
    };
    const sameDrive = accounts.every(
      ({ place }) =>
        place.driveStatus === accounts[0]!.place.driveStatus &&
        place.driveFull === accounts[0]!.place.driveFull,
    );
    const driveRow = sameDrive
      ? driveRowOf(accounts[0]?.place ?? status)
      : accounts.map(({ place, label }) => driveRowOf(place, label)).join('');

    const pcRow = pc
      ? `<li>${status.pc ? pcTick(status.pc) : '<span class="tick muted" aria-hidden="true">·</span>'}<div class="grow"><strong>PC or NAS</strong><div class="${status.pc?.bad ? 'bad' : 'sub'}">${status.pc?.problem ? status.pc.label : status.pcPaired > 0 ? `${status.pcPaired} connected` : 'Not connected'}</div></div><a href="/ring/linked">Manage</a></li>`
      : '';

    const readyByAccount = new Map(accounts.map(({ accountId, place }) => [accountId, place.saving && !place.resting && !place.monthUsed]));
    const cameraRows = (list: CameraRecord[]) =>
      `<ul class="rows">${list
        .map(
          (c) =>
            cameraState(c, paid(c), signedOutOf(c), current(c), deps.coverage.isPlanCurrent(c.accountId), readyByAccount.get(c.accountId) ?? false),
        )
        .join('')}</ul>`;
    const cameraListHtml =
      cameras.length > 0
        ? `${
            several
              ? accounts
                  .map(
                    (account) =>
                      `<h3>${escapeHtml(account.label)}</h3>${account.cameras.length > 0 ? cameraRows(account.cameras) : ''}`,
                  )
                  .join('')
              : cameraRows(cameras)
          }${offlineLine(cameras.some((c) => current(c) && !signedOutOf(c) && c.online === false))}`
        : signedOut
          ? '<p class="sub">Link Ring to view cameras.</p>'
          : !answered
            ? '<p class="sub">Could not load cameras. Try again shortly.</p>'
            : noCameras(status.planActive ? '/settings' : undefined);

    // Everkeep cloud keeps clips while the plan runs. Where it is the only place, that is the longest.
    const cloudHolds = accounts.some(
      ({ place: { cloud } }) => cloud?.chosen || cloud?.hasClips || cloud?.downloadUntil !== undefined,
    );
    const elsewhere = accounts.some(({ place }) => place.driveStatus !== 'none' || place.pcPaired > 0);
    // Before a place is chosen, how long clips stay is not known either.
    const placeOpen = deps.cloud !== undefined && !cloudHolds && !elsewhere;
    const planLong = `${PLAN_LONG[0]!.toUpperCase()}${PLAN_LONG.slice(1)}`;
    const longest = cloudHolds && !elsewhere ? planLong : undefined;
    const keeps = user.keepMonths ? keepWords(user.keepMonths) : (longest ?? keepWords(undefined));
    const kept = user.keepMonths ? `for ${keeps}` : longest ? PLAN_LONG : 'forever';
    const saved =
      req.query.tz === '1'
        ? '<p class="notice" role="status">Time zone updated.</p>'
        : req.query.keep === '1'
          ? `<p class="notice" role="status">Clips are kept ${kept}.</p>`
          : '';

    const keepHtml = placeOpen
      ? ''
      : `<details class="panel inc-disclosure">
    <summary><span>Keep clips</span><span class="inc-summary-hint">${keeps}</span></summary>
    <div class="inc-disclosure-body">
      <form class="stack-sm" method="post" action="/api/settings/keep">
        ${keepSelect(user.keepMonths, longest)}
        ${cloudHolds && !longest ? `<p class="sub">${CLOUD}: ${PLAN_LONG}.</p>\n        ` : ''}<button class="btn sm" type="submit"><span>Save</span></button>
      </form>
    </div>
  </details>
  `;
    const body = `${signedOut ? RING_SIGNED_OUT : ''}${saved}
<section class="panel">
  <div class="spread"><h2>Plan</h2>${planNamed ? `<span class="muted">${PLAN_NAME}</span>` : ''}</div>
  ${notice}
  ${planCopy}
  ${paidCount ? `<p class="sub">${paidCount} ${paidCount === 1 ? 'camera' : 'cameras'}${showPrice ? ` · ${PRICE} · Billed by Ring` : ''}</p>` : showPrice ? PRICE_LINE : ''}
  ${steps}
</section>

<section class="stack-sm">
  <h2>Storage</h2>
  <ul class="rows">
    ${cloudRow}${driveRow}
    ${pcRow}
  </ul>
</section>

<section class="stack-sm">
  <div class="spread">
    <h2>Cameras</h2>
    <a href="/ring/linked">Manage</a>
  </div>
  ${cameraListHtml}
</section>

<section class="stack-sm">
  <h2>Preferences</h2>
  <div class="group">
  <ul class="rows">
    <li><div class="grow"><strong>Email alerts</strong></div><a href="/settings/emails">Manage</a></li>
    <li><div class="grow"><strong>Setup checklist</strong></div><a href="/onboarding">Open</a></li>
    <li><form class="grow" method="post" action="/api/settings/sound">
      <button class="switch" type="submit" role="switch" aria-checked="${user.saveSound}" name="sound" value="${user.saveSound ? 'off' : 'on'}"${req.query.sound === '1' ? ' autofocus' : ''}><strong>Save sound</strong><span aria-hidden="true"></span></button>
    </form></li>
  </ul>
  ${keepHtml}<details class="panel inc-disclosure">
    <summary><span>Time zone</span><span class="inc-summary-hint">${escapeHtml(timeZone)}</span></summary>
    <div class="inc-disclosure-body">
      <form class="stack-sm" method="post" action="/api/settings/timezone">
        ${timeZoneSelect(user.timeZone)}
        <button class="btn sm" type="submit"><span>Save time zone</span></button>
      </form>
    </div>
  </details>
  </div>
</section>

<section class="stack-sm">
  <h2>Account</h2>
  <div class="group"><ul class="rows">
    <li><div class="grow">${escapeHtml(user.email)}</div></li>
    <li><a class="bad" href="/account/delete"><span>Delete my account</span></a></li>
  </ul></div>
</section>`;

    res.set('Referrer-Policy', 'same-origin');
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
      ? `<p class="sub bar-key"><span><i aria-hidden="true"></i>${count(saved)} saved</span> <span><i class="missed" aria-hidden="true"></i>${count(missed)} missed</span></p>`
      : '';

    const feedHtml =
      items.length > 0
        ? `<ul class="rows">${items
            .map((item) => {
              const when = dateAndTime(item.time, timeZone);
              if (item.gap) {
                const name = byId.get(item.gap.deviceId)?.name ?? 'Camera';
                return `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow"><strong>${escapeHtml(name)} · Offline</strong><div class="sub">${escapeHtml(gapTimes(item.gap, timeZone, current(item.gap.accountId)))}</div></div><span class="act-time">${escapeHtml(when.date)}</span></li>`;
              }
              const { clip } = item;
              const name = byId.get(clip.deviceId)?.name ?? clip.deviceName ?? 'Camera';
              const extra =
                clip.status === 'saved'
                  ? pc && item.onPc && !clip.saved
                    ? 'On PC · '
                    : ''
                  : `${clipStatus(clip, item.onPc)} · `;
              return `<li>${skipped(clip) ? skipMark : clipTick(clip.status)}<div class="grow"><strong>${escapeHtml(clipType(clip))} · ${escapeHtml(name)}</strong><div class="sub">${escapeHtml(extra)}${escapeHtml(when.time)} · ${escapeHtml(when.date)}</div></div></li>`;
            })
            .join('')}</ul>`
        : '<div class="panel"><p class="sub">No activity yet.</p></div>';

    const body = `<section class="panel">
  <div class="spread"><h2>Past 7 days</h2>${saved > 0 ? `<span class="chip">${count(saved)} saved</span>` : ''}</div>
  ${saved + missed > 0 ? `${keyHtml}\n  ${barsHtml}` : '<p class="sub">No clips saved.</p>'}
</section>
<section class="stack-sm">
  <h2>Recent</h2>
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
${tour({ pc, cloud: deps.cloud !== undefined })}`;

    res.status(200).type('html').send(page('Help', body, { nav: 'help' }));
  });

  router.get('/how-it-works', async (req, res) => {
    if (!(await signedIn(req))) {
      res.status(200).type('html').send(howItWorksPage(pc));
      return;
    }
    const steps = howItWorksSteps(pc)
      .map(
        ({ title, words }, index) =>
          `<li><span class="tick" aria-hidden="true">${index + 1}</span><div class="grow"><strong>${title}</strong><div class="sub">${words}</div></div></li>`,
      )
      .join('');
    res
      .status(200)
      .type('html')
      .send(
        page(
          'How it works',
          `<div class="panel"><ol class="rows bare">${steps}</ol>
<p class="sub">Need to show someone what happened? Put the clips in an Incident and download them with a PDF summary.</p>
<div class="row act"><a class="btn" href="/clips"><span>Go to Clips</span></a><a class="btn soft" href="/help"><span>Back to Help</span></a></div></div>`,
          { nav: 'help' },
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
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const read = async () =>
      readAccounts(deps, await stores.connections.listByUser(user.id), timeZone, now());
    let accounts = await read();
    const accountIds = accounts.map(({ accountId }) => accountId);
    const unpaid = accounts.filter(({ plan }) => plan !== 'active');
    if (unpaid.length > 0) {
      // Asking Ring is what tells us whether it still accepts us.
      await askRing(unpaid.map(({ accountId }) => accountId));
      accounts = await read();
    }
    const { kept } = await stores.archive.counts(accountIds, now() - 180 * DAY_MS);
    const linked = accounts.length > 0 && accounts.every(({ plan }) => plan !== 'signed_out');
    // A plan is not done while Ring is silent about another one: that may be paid too.
    const group = firstNeed(accounts);
    const need = group[0]?.plan ?? 'new';
    const paidThrough = [
      ...new Set(
        group
          .filter(({ until }) => until !== undefined && until > now())
          .map(({ until }) => dateAndTime(until!, timeZone).date),
      ),
    ];
    // While Ring is signed out, the days that are paid for still count.
    const planDone = need === 'active' || (need === 'signed_out' && paidThrough.length > 0);
    const ended =
      group.length === 1 && group[0]!.until !== undefined
        ? dateAndTime(group[0]!.until, timeZone).date
        : undefined;
    // Clips of an account need a place of their own, so one that is connected does not do for two.
    const paying = accounts.filter(({ plan }) => plan === 'active');
    const saving = paying.length > 0 ? paying : accounts;
    const placeDone = saving.length > 0 && saving.every(({ place }) => place.ready);
    // One that broke comes before one that was never connected: its clips may be waiting.
    const unplaced = saving.filter(({ place }) => !place.ready);
    const broken = ({ place }: AccountState) => place.driveFull || place.driveStatus === 'needs_reconnect';
    const waiting = unplaced.find(broken) ?? unplaced[0] ?? saving[0];
    const { driveStatus, driveFull } = waiting?.place ?? { driveStatus: 'none', driveFull: false };
    const alike = unplaced.filter(
      ({ place }) => place.driveStatus === driveStatus && place.driveFull === driveFull,
    );
    const nameOf = (some: AccountState[]) =>
      some.length > 0 && some.length < accounts.length
        ? `For the ${some.map(({ label }) => escapeHtml(label)).join(' and the ')}. `
        : '';
    // An active plan must not lose clips because another step comes first.
    const fixDrive = alike.some((account) => account.plan === 'active' && broken(account));
    const whose = nameOf(group);
    const present = saving.flatMap(({ cameras }) => cameras);
    // Said before the plan and before Google Drive: neither would save anything.
    const noCamera =
      linked && (need === 'blocked' || (planDone && saving.every(({ savable }) => savable.length === 0)));
    const noCameraWords =
      present.length === 0
        ? 'Everkeep has no camera from Ring right now.'
        : saving.every(({ encrypted }) => encrypted)
          ? saving.length < accounts.length
            ? `${nameOf(saving)}${THESE_ENCRYPTED}`
            : ALL_ENCRYPTED
          : 'None of your cameras can be saved right now.';

    const motion = motionOff(
      saving
        .filter(({ accountId }) => deps.coverage.isCurrent(accountId))
        .flatMap(({ savable }) => savable),
    );

    // Ring said this before it went silent. The plan may still be paid, so that stays the next step.
    const encryptedBefore = need === 'unknown' && group.every(({ encrypted }) => encrypted);

    const steps: {
      title: string;
      done: boolean;
      words: string;
      action?: [string, string];
      urgent?: boolean;
    }[] = [
      {
        title: 'Ring linked',
        done: linked,
        words: linked ? '' : 'Open Everkeep from Ring',
      },
      {
        title: planDone && paying.length > 1 ? 'Plans active' : 'Plan active',
        done: planDone,
        words: {
          active: `${whose}Paid through ${paidThrough.join(' & ')}`,
          signed_out: planDone ? `Paid through ${paidThrough.join(' & ')}` : 'Link Ring to check',
          unknown: `${whose}Plan unconfirmed. ${DO_NOT_PAY_AGAIN}${encryptedBefore ? ` ${ENCRYPTED_BEFORE}` : ''}`,
          blocked: 'Turn off encryption first',
          ended: `${whose}${ended ? `Ended ${ended}` : 'Ended'}<br>${PRICE}`,
          new: `${whose}${PRICE}`,
        }[need],
        action:
          need === 'unknown'
            ? ['Check again', '/settings?checked=1']
            : [need === 'ended' ? 'How to restart' : 'How to start', '/settings'],
      },
      {
        title: deps.cloud ? 'Place for clips' : pc ? 'Drive or PC' : 'Google Drive',
        done: placeDone,
        words: `${nameOf(alike)}${
          driveFull
            ? 'Full · Free up space'
            : driveStatus === 'needs_reconnect'
              ? 'Signed out'
              : placeDone
                ? 'Connected'
                : deps.cloud
                  ? 'You choose where'
                  : 'Everkeep folder'
        }`,
        action: driveFull
          ? ['Manage storage', GOOGLE_STORAGE]
          : [
              driveStatus === 'needs_reconnect' ? 'Reconnect' : deps.cloud ? 'Choose' : 'Connect',
              '/ring/linked',
            ],
        urgent: fixDrive,
      },
      {
        title: 'First clip',
        done: kept > 0,
        words:
          kept > 0
            ? `${kept.toLocaleString('en-US')} saved`
            : noCamera || accounts.every(({ encrypted }) => encrypted)
              ? 'Needs readable camera'
              : motion.walkPast
                ? `Walk past ${escapeHtml(motion.walkPast)}`
                : motion.off.length > 0
                  ? 'Turn motion on in the Ring app'
                  : 'Walk past a camera',
        action: ['Open Clips', '/clips'],
      },
    ];
    const left = steps.filter(({ done }) => !done).length;
    const next = noCamera ? -1 : steps.findIndex(({ done }) => !done);

    const body = `<section class="panel">
  <div class="steps" role="img" aria-label="${steps.length - left} of ${steps.length} steps done">${steps
    .map(({ done }) => `<i${done ? ' class="on"' : ''}></i>`)
    .join('')}</div>
  ${
    noCamera
      ? `<h2>No camera to save</h2>
  <p class="sub">${noCameraWords}</p>
  <div class="act"><a class="btn gold" href="/ring/linked"><span>Review cameras</span></a></div>`
      : `<h2>${left === 0 ? 'All set' : `${['1 step', '2 steps', '3 steps', '4 steps'][left - 1]} left`}</h2>`
  }
  <ol class="rows bare">${steps
    .map(({ title, done, words, action, urgent }, index) => {
      const look = done ? '' : index === next ? ' busy' : ' muted';
      const button =
        index === next && action
          ? `<a class="btn gold sm" href="${action[1]}"><span>${action[0]}</span></a>`
          : urgent && action
            ? `<a href="${action[1]}">${action[0]}</a>`
            : '';
      return `<li><span class="tick${look}" aria-hidden="true">${done ? '✓' : index + 1}</span><div class="grow"><strong>${title}</strong><span class="sr-only">${done ? ', done' : ', not done yet'}</span>${words ? `<div class="sub">${words}</div>` : ''}</div>${button}</li>`;
    })
    .join('')}</ol>
  ${left === 0 && !noCamera ? '<div class="act"><a class="btn" href="/clips"><span>Open Clips</span></a></div>' : ''}
</section>`;

    res.status(200).type('html').send(page('Setup', body, { nav: 'help' }));
  });

  return router;
}
