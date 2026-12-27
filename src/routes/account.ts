/** The signed-in first screen and Google Drive connection. */
import express, { type Request, type Response, Router } from 'express';
import type { Camera, Coverage } from '../backup/coverage.js';
import { pcStatus, type PcStatus, placeStatus } from '../companion/status.js';
import type { TokenCipher } from '../crypto.js';
import type { DriveDestination } from '../drive/destination.js';
import { NoDestinationError } from '../backup/destination.js';
import { GoogleAuthError, type GoogleOAuth } from '../drive/oauth.js';
import { BASE_CSP } from '../app.js';
import { escapeHtml, page, type PageOptions } from '../html.js';
import { type CloudPlace, cloudPanel, type CloudStatus, leftOut, inCloud, placeRows } from '../ui/cloud.js';
import { tour } from '../ui/tour.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { RingConnection, Stores } from '../store/types.js';
import { dateAndTime, DEFAULT_TIME_ZONE } from '../time.js';
import { allEncrypted, GOOGLE_STORAGE } from '../ui/nextStep.js';
import {
  addCameras,
  checkButton,
  checkedNotice,
  clipsNotSaved,
  clipsStay,
  type SavedPlaces,
  NEW_HERE,
  offerFor,
  planLater,
  planSteps,
  planUnknown,
  PRICE_LINE,
  whatYouGet,
  type PlanAnswer,
} from '../ui/plan.js';
import {
  ALL_ENCRYPTED,
  WORKS_WITH,
  cameraOnline,
  motionOffNotice,
  offlineLine,
  noCameras,
  THESE_ENCRYPTED,
} from '../ui/ringSettings.js';
import { accountLabels, planState, savedPlaces } from './accountState.js';

export interface AccountRouterDeps {
  sessions: Sessions;
  stores: Stores;
  cipher: TokenCipher;
  logger: Logger;
  publicBaseUrl: string;
  coverage: Coverage;
  /** Absent until Google credentials are configured. */
  drive?: {
    destination: DriveDestination;
    oauth: GoogleOAuth;
    authUrl: string;
    /** Drive takes clips from now on, for the first time or again. */
    onConnected: (accountId: string) => void;
  };
  /** Absent while the PC and NAS program is switched off. */
  companionSection?: (
    connection: RingConnection,
    savedZone: string | undefined,
    stepsOnly?: boolean,
  ) => Promise<string>;
  /** Absent while Everkeep cloud is switched off. */
  cloud?: { place: CloudPlace; onStarted: (accountId: string) => void };
  now?: () => number;
}

const DAY_MS = 24 * 60 * 60_000;
const STATE_LIFETIME_MS = 10 * 60_000;
const STATE_CONTEXT = 'drive-state';

/** Shown wherever a page needs a signed-in customer. */
export const SIGN_IN = `<div class="act"><a class="btn" href="/auth/sign-in"><span>Sign in to Everkeep</span></a></div>
${NEW_HERE}`;

export const CANCEL_STEPS = 'Manage or cancel anytime in Ring My Apps.';

export const DELETION_BILLING = 'Deleting your account does not cancel Ring billing.';

export const RING_SIGNED_OUT =
  '<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>Ring signed out · Open Everkeep from Ring</span></span></aside>';

/** Manual time zone selector tucked inside Settings. */
export function timeZoneSelect(saved: string | undefined): string {
  const selected = saved ?? DEFAULT_TIME_ZONE;
  // Intl omits UTC and some accepted aliases. Keep the customer's exact choice.
  const zones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), selected])]
    .map((zone) => `<option${zone === selected ? ' selected' : ''}>${escapeHtml(zone)}</option>`)
    .join('');
  return `<label>Time zone <select name="timeZone"${saved ? '' : ' data-guess-zone'}>${zones}</select></label>`;
}

/** Silent browser-detected time zone input for frictionless onboarding. */
export function timeZoneHidden(saved: string | undefined): string {
  const selected = saved ?? DEFAULT_TIME_ZONE;
  return `<input type="hidden" name="timeZone" value="${escapeHtml(selected)}"${saved ? '' : ' data-guess-zone'}>`;
}

export function send(
  res: Response,
  status: number,
  title: string,
  body: string,
  options?: PageOptions,
): void {
  res.status(status).type('html').send(page(title, body, options));
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const CHECK_AFTER_RELINK =
  '<p>Your cameras and plan can be checked after Ring is linked again.</p>';

type CameraPlanMode = 'active' | 'none' | 'unknown';

function cameraLine(
  camera: Camera,
  accountId: string,
  planMode: CameraPlanMode,
  signedOut: boolean,
  answered: boolean,
  planAnswered: boolean,
  destinationReady: boolean,
): { html: string; saving: boolean } {
  // The chip is about the plan. Whether Ring can reach the camera stands under its name.
  const offline = answered && camera.online === false;
  let chip: string;
  let saving = false;
  if (camera.encrypted === true) {
    chip = '<span class="chip warn">Encrypted</span>';
  } else if (signedOut) {
    chip = '<span class="chip off">Signed out</span>';
  } else if (planMode === 'unknown') {
    chip = '<span class="chip warn">Unconfirmed</span>';
  } else if (!camera.inPlan) {
    chip = !camera.isCamera
      ? '<span class="chip off">Not a camera</span>'
      : `<span class="chip off">${planMode === 'active' && !planAnswered ? 'Unconfirmed' : 'Not in plan'}</span>`;
  } else if (offline) {
    chip = '<span class="chip off">In plan</span>';
  } else if (answered && camera.motionOff) {
    chip = '<span class="chip warn">Motion off</span>';
  } else if (camera.encrypted === undefined) {
    chip = '<span class="chip off">Unverified</span>';
  } else {
    saving = destinationReady;
    chip = `<span class="chip">${saving ? 'Saving' : 'In plan'}</span>`;
  }

  const check =
    signedOut || camera.encrypted === false
      ? ''
      : `<form class="inline" method="post" action="/api/cameras/check">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
<input type="hidden" name="deviceId" value="${escapeHtml(camera.id)}">
<button class="cam-recheck" type="submit">Recheck<span class="sr-only"> ${escapeHtml(camera.name)}</span></button>
</form>`;

  // Helps choose which camera to add. While Ring is silent, it may be in the plan by now.
  const missed =
    planMode === 'active' && planAnswered && isWorthAdding(camera) && camera.missed > 0
      ? `<div class="sub">${clipsNotSaved(camera.missed)} in 7 days</div>`
      : '';
  const html = `<li><div class="grow${offline ? ' cam-off' : ''}"><strong>${escapeHtml(camera.name)}</strong>${answered && !signedOut ? cameraOnline(camera.online) : ''}${missed}</div><div class="cam-row-actions">${chip}${check}</div></li>`;
  return { html, saving };
}

const isWorthAdding = (camera: Pick<Camera, 'inPlan' | 'isCamera' | 'encrypted'>) =>
  !camera.inPlan && camera.isCamera && camera.encrypted === false;

const ENCRYPTION_STEPS = `<details class="quiet-disclosure">
<summary>How to enable encrypted cameras</summary>
<div class="quiet-disclosure-body">
<ol class="ring-steps" role="list"><li>Open the Ring app</li><li>Pause TAKE or turn off video encryption</li><li>Tap Recheck above</li></ol>
<p class="sub"><a href="https://ring.com/support/articles/m508l/Using-TAKE-Throw-Away-the-Key-Encryption">Ring encryption guide</a></p>
</div>
</details>`;

const SHARED_GOOGLE_LOGIN = 'Other Ring accounts on this Google login stop saving too.';
const DISCONNECT_KEEPS = 'Saved clips stay in Drive. Ring billing continues.';

export function accountRouter(deps: AccountRouterDeps): Router {
  const router = Router();
  const now = deps.now ?? Date.now;
  const form = express.urlencoded({ extended: false, limit: '4kb' });
  const back = '<p><a href="/ring/linked">Back to your cameras</a></p>';
  const toClips = '<p><a href="/clips">Back to Clips</a></p>';

  async function signedIn(req: Request) {
    const userId = deps.sessions.read(req);
    return userId ? await deps.stores.users.findById(userId) : undefined;
  }

  async function ownConnection(userId: string, accountId: unknown) {
    const own = await deps.stores.connections.listByUser(userId);
    return own.find((connection) => connection.accountId === accountId);
  }

  /** Two taps, because it stops the backup. */
  const disconnectForm = (accountId: string) => `<details class="quiet-disclosure">
<summary>Disconnect Google Drive</summary>
<form class="quiet-disclosure-body" method="post" action="/api/drive/disconnect">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
<p class="sub">${DISCONNECT_KEEPS} ${SHARED_GOOGLE_LOGIN}</p>
<div><button class="btn danger sm" type="submit"><span>Disconnect</span></button></div>
</form>
</details>`;

  async function driveSection(
    accountId: string,
    savedZone: string | undefined,
    next: boolean,
    afterPlan: boolean,
    label: string,
    /** Clips go to a computer already, so Google Drive is a choice and not a step. */
    pc: PcStatus | undefined,
  ): Promise<{ html: string; todo: boolean; isNew: boolean }> {
    if (!deps.drive) return { html: '', todo: false, isNew: false };
    const status = await deps.drive.destination.status(accountId);
    if (status === 'active') {
      const full = await deps.stores.clips.waitingForSpace(accountId, now() - 3 * DAY_MS);
      const html = `<div class="spread"><h2>Google Drive</h2><span class="chip${full ? ' warn' : ''}">${full ? 'Full' : 'Connected'}</span></div>${full ? label : ''}${
        full
          ? `<p class="sub">Free up space to save waiting clips.</p>
<div class="act"><a class="btn ${next ? 'gold' : 'soft'}" href="${GOOGLE_STORAGE}"><span>Manage storage</span></a></div>`
          : '<p class="sub">Plain MP4s in your Everkeep folder.</p>'
      }${disconnectForm(accountId)}`;
      return { html, todo: full, isNew: false };
    }
    // Before a plan this is only what comes after it: one quiet row, so the plan stays the one thing
    // to do. The same while a computer saves the clips.
    const pcSaves = pc?.bad === false;
    if (status === 'none' && (afterPlan || pcSaves)) {
      const html = `<form class="next-row" method="post" action="/api/drive/connect">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
${timeZoneHidden(savedZone)}
<div class="grow"><h2>${pc ? 'Google Drive' : 'Then connect Google Drive'}</h2>${label}</div>
<button class="btn soft sm" type="submit"><span>Connect<span class="sr-only"> Google Drive</span></span></button>
</form>`;
      return { html, todo: afterPlan, isNew: true };
    }
    const heading = status === 'needs_reconnect' ? 'Reconnect Google Drive' : 'Connect Google Drive';
    const sub =
      status === 'needs_reconnect'
        ? 'Google signed Everkeep out.'
        : 'Saves clips as plain MP4s in your Everkeep folder.';
    const html = `<h2>${heading}</h2>${label}<p class="sub">${sub}</p>
<form class="stack-sm" method="post" action="/api/drive/connect">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
${timeZoneHidden(savedZone)}
<div class="act"><button class="btn ${next ? 'gold' : 'soft'}" type="submit"><span>${status === 'needs_reconnect' ? 'Reconnect' : 'Connect'} Google Drive</span></button></div>
</form>${status === 'needs_reconnect' ? disconnectForm(accountId) : ''}`;
    return { html, todo: true, isNew: status === 'none' };
  }

  /** The places this Ring account does not use yet, once there are several to choose from. */
  async function placeChoice(
    connection: RingConnection,
    savedZone: string | undefined,
    cloud: CloudStatus,
    hasComputer: boolean,
  ) {
    const { accountId } = connection;
    const driveOpen =
      deps.drive !== undefined && (await deps.drive.destination.status(accountId)) === 'none';
    const cloudOpen = !cloud.chosen && cloud.downloadUntil === undefined;
    const computer = hasComputer
      ? undefined
      : await deps.companionSection?.(connection, savedZone, true);
    return {
      driveOpen,
      /** At least one place is used already. */
      used: !cloudOpen || hasComputer || (deps.drive !== undefined && !driveOpen),
      /** At least one is left to add. */
      open: cloudOpen || driveOpen || computer !== undefined,
      rows: (lead: boolean) =>
        placeRows({
          accountId,
          zone: timeZoneHidden(savedZone),
          cloud: cloudOpen ? deps.cloud?.place.limits : undefined,
          drive: driveOpen,
          computer,
          lead,
        }),
    };
  }

  async function cameraSection(
    accountId: string,
    timeZone: string,
    destinationReady: boolean,
  ): Promise<{
    html: string;
    plan: PlanAnswer;
    planActive: boolean;
    until?: number;
    savable?: boolean;
    /** Video encryption is on for every camera, so no plan could save one. */
    encrypted: boolean;
    /** Tells this Ring account from another one. */
    names: string[];
    /** With a plan, new clips would be saved, and nothing on the page warns that they are not. */
    working?: boolean;
    allSaving?: boolean;
    signedOut: boolean;
  }> {
    let cameras: Camera[] | undefined;
    let asOf: number | undefined;
    try {
      ({ cameras, asOf } = await deps.coverage.list(accountId));
    } catch (error) {
      deps.logger.error('camera list failed', {
        accountId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
    // Asking Ring above is what tells us whether it still accepts us.
    const signedOut = (await deps.stores.connections.get(accountId))?.status === 'needs_relink';
    const coverage = (await deps.stores.billing.get(accountId))?.coverage ?? [];
    const until = coverage.length
      ? Math.max(...coverage.map((entry) => entry.expiresAt))
      : undefined;
    const planActive = until !== undefined && until > now();
    const answered = cameras !== undefined && asOf === undefined;
    const planAnswered = deps.coverage.isPlanCurrent(accountId);
    const plan: PlanAnswer =
      !planAnswered || (planActive && !answered) ? 'no_answer' : planActive ? 'active' : 'none';
    const facts = {
      plan,
      planActive,
      until,
      signedOut,
      encrypted: allEncrypted(cameras ?? []),
      names: (cameras ?? []).map(({ name }) => name),
    };
    if (cameras === undefined) {
      return {
        html: signedOut
          ? CHECK_AFTER_RELINK
          : '<p>We could not read your cameras from Ring. Reload this page in a few minutes.</p>',
        ...facts,
      };
    }
    if (cameras.length === 0) {
      const html = signedOut
        ? CHECK_AFTER_RELINK
        : // Without a plan, the panel above already says how to start in Ring.
          noCameras(planActive ? '/ring/linked' : undefined);
      return { html, ...facts, savable: false };
    }
    const planMode: CameraPlanMode =
      signedOut || (!planAnswered && !planActive) ? 'unknown' : planActive ? 'active' : 'none';
    // Only what Ring confirmed counts, and only that is worth paying for.
    const covered = cameras.filter((camera) => camera.inPlan && camera.encrypted === false).length;
    // An encrypted camera is paid for too, although nothing of it can be saved.
    const paid = cameras.filter((camera) => camera.inPlan && camera.encrypted !== undefined).length;
    const total = cameras.filter((camera) => camera.inPlan || camera.isCamera).length;
    // Without a confirmed active plan, the panel above (or the signed-out banner) says what to do.
    // While Ring is silent, a camera may be in the plan by now: say nothing about paying for it.
    const canAdd = planMode === 'active' && planAnswered && cameras.some(isWorthAdding);
    const paidButUnsavable =
      planMode === 'active' && cameras.some((camera) => camera.inPlan && camera.encrypted);
    // Before a plan, every camera that could be in it counts.
    const working =
      !paidButUnsavable &&
      cameras.some(
        (camera) =>
          (planActive ? camera.inPlan : camera.isCamera) &&
          camera.encrypted === false &&
          camera.online !== false &&
          !camera.motionOff,
      );
    const old = !signedOut && asOf !== undefined ? dateAndTime(asOf, timeZone) : undefined;
    const rows = cameras.map((camera) =>
      cameraLine(camera, accountId, planMode, signedOut, answered, planAnswered, destinationReady),
    );
    const saving = rows.filter((row) => row.saving).length;
    // One working camera is not "all set" while another paid one is offline.
    const allSaving = saving > 0 && rows.every((row, at) => row.saving || !cameras[at]!.inPlan);
    const headerMeta = signedOut
      ? 'Ring signed out'
      : planMode === 'unknown'
        ? 'Plan unconfirmed'
        : total > 0 && planMode === 'active'
          ? `${destinationReady ? saving : paid} of ${total} ${destinationReady ? 'saving' : 'in plan'}`
          : '';
    const html = [
      `<div class="spread"><h2>Cameras</h2>${headerMeta ? `<span class="muted">${escapeHtml(headerMeta)}</span>` : ''}</div>`,
      old ? `<p class="sub">Last checked ${old.date}, ${old.time}.</p>` : '',
      // Setup is when it matters which cameras can be saved, and later when one cannot.
      !destinationReady || cameras.some((camera) => camera.encrypted || !camera.isCamera)
        ? `<p class="sub">${WORKS_WITH}</p>`
        : '',
      `<ul class="rows bare">${rows.map((row) => row.html).join('')}</ul>`,
      offlineLine(answered && !signedOut && cameras.some(({ online }) => online === false)),
      answered && planMode === 'active'
        ? motionOffNotice(
            cameras
              .filter((camera) => camera.motionOff && camera.inPlan && !camera.encrypted)
              .map((camera) => camera.name),
          )
        : '',
      canAdd
        ? addCameras(accountId)
        : '',
      paidButUnsavable
        ? `<p class="sub"><strong class="bad">Encrypted camera in plan.</strong> ${CANCEL_STEPS}</p>`
        : '',
      cameras.some((camera) => camera.encrypted) ? ENCRYPTION_STEPS : '',
    ].join('');
    return { html, ...facts, savable: covered > 0, working, allSaving };
  }

  /**
   * The first thing to do: nothing is saved before it is done. One panel for all Ring accounts
   * that need the same, because the steps are the same.
   */
  function planPanel(
    kind: 'unknown' | 'ended' | 'new',
    accounts: { until?: number; label: string; encrypted: boolean; kept: number }[],
    timeZone: string,
    checked: boolean,
    /** There are more Ring accounts, so this must say which it is about. */
    several: boolean,
    /** The first panel has the page's one gold button. */
    first: boolean,
    places: SavedPlaces,
  ): string {
    const endOf = (until?: number) =>
      until === undefined ? undefined : dateAndTime(until, timeZone).date;
    const alone = accounts.length === 1;
    const ended = alone ? endOf(accounts[0]!.until) : undefined;
    const whose = !several
      ? ''
      : alone
        ? `<p class="sub">For the ${escapeHtml(accounts[0]!.label)}.</p>`
        : `<p class="sub">Each Ring account has its own plan:</p><ul>${accounts
            .map(
              ({ label, until }) =>
                `<li>${escapeHtml(label)}${until === undefined ? '' : `: ended ${endOf(until)}`}</li>`,
            )
            .join('')}</ul>`;
    const open = `<div class="panel${first ? ' todo' : ''}">`;
    if (kind === 'unknown') {
      return `${open}<h2>${alone ? 'Your plan is' : 'Your plans are'} not confirmed</h2>
${whose}${planUnknown({ page: '/ring/linked', ended, offer: offerFor(accounts), encrypted: accounts.every(({ encrypted }) => encrypted), first })}</div>`;
    }
    const kept = accounts.reduce((sum, account) => sum + account.kept, 0);
    const why =
      kind === 'ended'
        ? `${alone ? `Ended ${ended}.` : 'Plans ended.'} ${clipsStay(kept, places, (time) => endOf(time)!)}`.trim()
        : whatYouGet(deps.cloud !== undefined);
    const plans = alone ? 'your plan' : 'your plans';
    return `${open}<h2>${kind === 'ended' ? 'Restart' : 'Start'} ${plans}</h2>
${whose}${checked ? checkedNotice('none') : ''}
<p class="sub">${why}</p>
${PRICE_LINE}
${planSteps(kind === 'ended', '/ring/linked', checked, first ? 'gold' : 'soft')}</div>`;
  }

  router.get('/ring/linked', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const connections = await deps.stores.connections.listByUser(user.id);
    const panels: string[] = [];
    const checked = req.query.checked === '1';
    /** Ring did not say whether there is a plan, so steps cannot be counted. */
    let planOpen = false;
    let toStart = false;
    let toConnect = false;
    let ready = connections.length > 0;
    let noCamera = false;
    let signedOut = false;
    // The page says that something is wrong, so nothing on it may say that all is well.
    let trouble = connections.length === 0;
    let allSaving = true;
    /** Drive or a computer takes clips right now. One that is only off does not. */
    let placesSave = true;
    const answers: PlanAnswer[] = [];
    // Two Ring accounts can both need Google Drive. Only the first is the next thing to do.
    let marked = false;
    let paidUntil: number | undefined;
    const several = connections.length > 1;
    const unpaid = { unknown: [], ended: [], new: [] } as Record<
      'unknown' | 'ended' | 'new',
      Parameters<typeof planPanel>[1]
    >;
    const sections = [];
    const read = [];
    for (const connection of connections) {
      const driveOk =
        deps.drive !== undefined &&
        (await deps.drive.destination.status(connection.accountId)) === 'active' &&
        !(await deps.stores.clips.waitingForSpace(connection.accountId, now() - 3 * DAY_MS));
      const computers = deps.companionSection
        ? await deps.stores.companions.listByAccount(connection.accountId)
        : [];
      const pc = placeStatus(computers, now());
      trouble ||= computers.some((computer) => pcStatus(computer, now()).bad);
      const cloud = await deps.cloud?.place.status(connection.accountId);
      const saves =
        driveOk || (pc !== undefined && !pc.problem) || (inCloud(cloud) && cloud?.month !== 'used');
      placesSave &&= saves;
      read.push({
        connection,
        pc,
        cloud,
        cameras: await cameraSection(connection.accountId, timeZone, saves),
      });
    }
    const labels = accountLabels(
      read.map(({ connection: { accountId, linkedAt }, cameras: { names } }) => ({
        accountId,
        linkedAt,
        names,
      })),
      timeZone,
    );
    for (const { connection, cameras, pc, cloud } of read) {
      const label = labels.get(connection.accountId)!;
      const plan = planState({
        ...cameras,
        answered: deps.coverage.isPlanCurrent(connection.accountId),
        now: now(),
      });
      const unknown = plan === 'unknown';
      // No plan could save these, so the cameras come first and nothing asks for money.
      const blocked = plan === 'blocked';
      const needsPlan = plan === 'unknown' || plan === 'new' || plan === 'ended';
      if (needsPlan) {
        const kind = plan;
        const { until, encrypted } = cameras;
        const { kept } =
          kind === 'ended'
            ? await deps.stores.archive.counts([connection.accountId], 0)
            : { kept: 0 };
        unpaid[kind].push({ until, label, encrypted, kept });
      }
      sections.push({ connection, cameras, pc, cloud, label, unknown, blocked, needsPlan });
    }
    // What needs the customer comes first and stands alone. One thing at a time is marked.
    const places = await savedPlaces(
      { stores: deps.stores, cloud: deps.cloud?.place },
      unpaid.ended.length > 0 ? connections.map(({ accountId }) => accountId) : [],
    );
    for (const kind of ['unknown', 'ended', 'new'] as const) {
      if (unpaid[kind].length > 0) {
        panels.push(planPanel(kind, unpaid[kind], timeZone, checked, several, panels.length === 0, places));
      }
    }
    const showedPlanPanel = panels.length > 0;
    for (const { connection, cameras, pc, cloud, label, unknown, blocked, needsPlan } of sections) {
      signedOut ||= cameras.signedOut;
      const noSavableCamera =
        blocked || (!cameras.signedOut && cameras.planActive && !cameras.savable);
      const next: boolean = !showedPlanPanel && !cameras.signedOut && !marked;
      const forWhom = several ? `<p class="sub">For the ${escapeHtml(label)}.</p>` : '';
      const afterPlan = needsPlan && !unknown;
      const choice = cloud && (await placeChoice(connection, user.timeZone, cloud, pc !== undefined));
      const drive =
        choice && !choice.used
          ? {
              html: afterPlan
                ? `<div class="next-row"><div class="grow"><h2>Then choose where your clips go</h2>${forWhom}</div></div>`
                : `<h2>Where should we keep your clips?</h2>${forWhom}${choice.rows(next && !noSavableCamera)}`,
              todo: true,
              isNew: true,
            }
          : choice?.driveOpen
            ? { html: '', todo: false, isNew: false }
            : await driveSection(
                connection.accountId,
                user.timeZone,
                next && !noSavableCamera,
                afterPlan,
                forWhom,
                pc,
              );
      const todo: string = next && (noSavableCamera || drive.todo) ? ' todo' : '';
      marked ||= todo !== '';
      const whose = several ? `<p class="sub"><strong>${escapeHtml(label)}</strong></p>` : '';
      // With a choice of places, the way to connect a first computer is one of its rows.
      const computer =
        choice && !pc ? undefined : await deps.companionSection?.(connection, user.timeZone);
      const cloudHtml =
        deps.cloud && cloud && (inCloud(cloud) || cloud.downloadUntil !== undefined)
          ? `<div class="panel">${cloudPanel(
              deps.cloud.place,
              connection.accountId,
              cloud,
              forWhom,
              (time) => dateAndTime(time, timeZone).date,
            )}</div>`
          : '';
      // The clips there have a last day, so this comes before the cameras.
      const cloudFirst = cloud?.downloadUntil !== undefined;
      if (cloudFirst) panels.push(cloudHtml);
      planOpen ||= unknown;
      toStart ||= needsPlan && cameras.until === undefined;
      toConnect ||= drive.isNew && (!deps.companionSection || choice !== undefined);
      // Then the title counts no steps: Google Drive alone would save nothing.
      noCamera ||= noSavableCamera;
      trouble ||=
        cameras.signedOut ||
        cameras.plan === 'no_answer' ||
        !cameras.working ||
        (cameras.until !== undefined && !cameras.planActive) || // the plan ended
        (drive.todo && !drive.isNew); // full, or signed out
      allSaving &&= cameras.allSaving === true;
      ready &&= cameras.planActive && !drive.todo && !noSavableCamera && !cameras.signedOut;
      answers.push(cameras.plan);
      paidUntil = cameras.until;
      const noneReadable = noSavableCamera && cameras.encrypted;
      if (noneReadable || (noSavableCamera && drive.isNew)) {
        const lead = noneReadable
          ? `<h2>No camera to save</h2><p class="sub">${several ? THESE_ENCRYPTED : ALL_ENCRYPTED}</p>`
          : '';
        const later = blocked
          ? planLater(
              cameras.until === undefined ? undefined : dateAndTime(cameras.until, timeZone).date,
            )
          : '';
        panels.push(
          `<div class="panel${todo}">${lead}${whose}${cameras.html}${later}</div>`,
        );
        if (drive.html) panels.push(`<div class="panel">${drive.html}</div>`);
      } else {
        if (drive.todo) {
          panels.push(`<div class="panel${todo}">${drive.html}</div>`);
        }
        panels.push(`<div class="panel${drive.todo ? '' : todo}">${whose}${cameras.html}</div>`);
        if (!cloudFirst) panels.push(cloudHtml);
        if (!drive.todo && drive.html) {
          panels.push(`<div class="panel">${drive.html}</div>`);
        }
      }
      if (computer) panels.push(`<div class="panel">${whose}${computer}</div>`);
      if (choice?.used && choice.open && !afterPlan) {
        panels.push(
          `<div class="panel"><h2>Add another place</h2>${forWhom}${choice.rows(false)}</div>`,
        );
      }
    }
    if (deps.drive) {
      // The Drive form redirects to Google, which browsers check against form-action.
      res.set(
        'Content-Security-Policy',
        BASE_CSP.replace(
          "form-action 'self'",
          `form-action 'self' ${new URL(deps.drive.authUrl).origin}`,
        ),
      );
    }
    // With "no-referrer" browsers send "Origin: null" on form posts.
    res.set('Referrer-Policy', 'same-origin');
    const left = signedOut || noCamera || planOpen ? 0 : Number(toStart) + Number(toConnect);
    // Someone who just paid sees that it worked, and where the clips will be.
    const goToClips = ready && !signedOut;
    // Which Ring account this is, and what is already done.
    const paidChip =
      left > 0 && connections.length === 1 && paidUntil !== undefined && paidUntil > now()
        ? `<span class="chip">✓ Paid through ${dateAndTime(paidUntil, timeZone).date}</span>`
        : '';
    const done =
      connections.length > 0 && !signedOut
        ? `<div class="row linked"><span class="chip">✓ Ring linked</span><span class="muted">${escapeHtml(user.email)}</span>${paidChip}${
            goToClips && !trouble && allSaving ? '<span class="chip">✓ All set</span>' : ''
          }</div>`
        : '';
    // One silent answer leaves the whole check open. Different answers are never told as one.
    const answer = answers.includes('no_answer')
      ? 'no_answer'
      : answers.every((one) => one === answers[0])
        ? (answers[0] ?? 'active')
        : 'mixed';
    const showChecked = checked && !signedOut && !showedPlanPanel;
    const clipsButton = '<div class="act"><a class="btn" href="/clips"><span>Go to Clips</span></a></div>\n';
    send(
      res,
      200,
      ['Your cameras', 'One step left', 'Two steps left'][left]!,
      `${signedOut ? RING_SIGNED_OUT : ''}
${showChecked ? checkedNotice(answer, goToClips && !trouble && placesSave, answers.length) : ''}
${showChecked && answer === 'no_answer' ? checkButton('/ring/linked', true, 'soft') : ''}
${showChecked && goToClips ? clipsButton : ''}
${done}
${panels.join('')}
${user.tourSeen || connections.length === 0 ? '' : tour({ auto: true, pc: deps.companionSection !== undefined, cloud: deps.cloud !== undefined, end: left > 0 ? 'Finish setup' : 'Done' })}`,
      { nav: 'settings' },
    );
  });

  /** The tour just opened by itself. From now on it opens only from Help. */
  router.post('/api/tour/seen', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || req.get('origin') !== deps.publicBaseUrl) {
      res.status(403).end();
      return;
    }
    await deps.stores.users.setTourSeen(user.id);
    res.status(204).end();
  });

  /** The customer changed a camera's encryption in the Ring app: ask Ring right now. */
  router.post('/api/cameras/check', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const connection = await ownConnection(user.id, req.body?.accountId);
    const deviceId: unknown = req.body?.deviceId;
    let camera;
    try {
      camera =
        connection && typeof deviceId === 'string'
          ? await deps.coverage.recheck(connection.accountId, deviceId)
          : undefined;
    } catch (error) {
      deps.logger.error('camera check failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      send(res, 502, 'Ring did not answer', `<p>Try again in a few minutes.</p>${back}`);
      return;
    }
    if (!camera) {
      send(res, 400, 'Something is missing', back);
      return;
    }
    if (camera.encrypted === undefined) {
      const title = `Ring did not say whether ${camera.name} is encrypted`;
      send(res, 200, title, `<p>Check it again in a few minutes.</p>${back}`);
    } else if (camera.encrypted) {
      const title = `${camera.name} is still encrypted`;
      send(res, 200, title, `${ENCRYPTION_STEPS}${back}`);
    } else {
      const { accountId } = connection!;
      const plans = (await deps.stores.billing.get(accountId))?.coverage ?? [];
      const next = camera.inPlan
        ? 'New clips will be saved.'
        : !isWorthAdding(camera)
          ? 'Ring did not say whether it is a camera.'
          : plans.some(({ expiresAt }) => expiresAt > now())
            ? 'It is not in your Everkeep plan yet. To add it, open Ring My Apps in the Ring app and change your plan.'
            : deps.coverage.isPlanCurrent(accountId)
              ? 'Everkeep can save it with an active plan. Your cameras shows how.'
              : 'Everkeep could not check your plan. Your cameras lets you check it again.';
      send(res, 200, `${camera.name} is not encrypted`, `<p>${next}</p>${back}`);
    }
  });

  router.post('/api/settings/timezone', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const timeZone: unknown = req.body?.timeZone;
    if (typeof timeZone !== 'string' || !isTimeZone(timeZone)) {
      send(res, 400, 'Invalid time zone', '<p><a href="/settings">Back to Settings</a></p>');
      return;
    }
    await deps.stores.users.setTimeZone(user.id, timeZone);
    res.redirect(303, '/settings?tz=1');
  });

  router.post('/api/settings/sound', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const sound: unknown = req.body?.sound;
    if (sound !== 'on' && sound !== 'off') {
      send(res, 400, 'Invalid choice', '<p><a href="/settings">Back to Settings</a></p>');
      return;
    }
    await deps.stores.users.setSaveSound(user.id, sound === 'on');
    res.redirect(303, '/settings?sound=1');
  });

  router.post('/api/drive/connect', form, async (req, res) => {
    const user = await signedIn(req);
    if (!deps.drive || !user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const connection = await ownConnection(user.id, req.body?.accountId);
    const timeZone: unknown = req.body?.timeZone;
    if (!connection || typeof timeZone !== 'string' || !isTimeZone(timeZone)) {
      send(res, 400, 'Something is missing', back);
      return;
    }
    await deps.stores.users.setTimeZone(user.id, timeZone);
    // Sealed, so the answer from Google can only complete this user's request.
    const state = deps.cipher.seal(
      JSON.stringify({
        userId: user.id,
        accountId: connection.accountId,
        expiresAt: now() + STATE_LIFETIME_MS,
      }),
      STATE_CONTEXT,
    );
    res.redirect(303, deps.drive.oauth.authorizeUrl(state));
  });

  /** The customer's own tap. Nothing else starts saving to Everkeep cloud. */
  router.post('/api/cloud/start', form, async (req, res) => {
    const user = await signedIn(req);
    if (!deps.cloud || !user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const connection = await ownConnection(user.id, req.body?.accountId);
    const timeZone: unknown = req.body?.timeZone;
    if (!connection || typeof timeZone !== 'string' || !isTimeZone(timeZone)) {
      send(res, 400, 'Something is missing', back);
      return;
    }
    await deps.stores.users.setTimeZone(user.id, timeZone);
    await deps.cloud.place.start(connection.accountId);
    deps.cloud.onStarted(connection.accountId);
    // Clips says what happens next, in every state.
    res.redirect(303, '/clips');
  });

  /** A clip that the monthly space left out, saved because the customer asks for it. */
  router.post('/api/cloud/save', form, async (req, res) => {
    const user = await signedIn(req);
    if (!deps.cloud || !user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const clipId: unknown = req.body?.clipId;
    const clip = typeof clipId === 'string' ? await deps.stores.clips.get(clipId) : undefined;
    if (!clip || !leftOut(clip) || !(await ownConnection(user.id, clip.accountId))) {
      send(res, 400, 'Something is missing', toClips);
      return;
    }
    if (!(await deps.cloud.place.save(clip))) {
      send(res, 409, 'Ring no longer has this clip', toClips);
      return;
    }
    res.redirect(303, '/clips');
  });

  router.post('/api/cloud/stop', form, async (req, res) => {
    const user = await signedIn(req);
    if (!deps.cloud || !user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const connection = await ownConnection(user.id, req.body?.accountId);
    if (!connection) {
      send(res, 400, 'Something is missing', back);
      return;
    }
    await deps.cloud.place.stop(connection.accountId);
    // That page shows where clips go now, or asks again.
    res.redirect(303, '/ring/linked');
  });

  router.post('/api/drive/disconnect', form, async (req, res) => {
    const user = await signedIn(req);
    if (!deps.drive || !user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const connection = await ownConnection(user.id, req.body?.accountId);
    if (!connection) {
      send(res, 400, 'Something is missing', back);
      return;
    }
    // A second click finds nothing and ends on the same page.
    await deps.drive.destination.disconnect(connection.accountId);
    send(
      res,
      200,
      'Google Drive is disconnected',
      `<p>New clips are not saved there until you connect it again. ${SHARED_GOOGLE_LOGIN}</p><p>${DISCONNECT_KEEPS}</p>${back}`,
    );
  });

  function openState(value: unknown) {
    if (typeof value !== 'string') return undefined;
    try {
      const state = JSON.parse(deps.cipher.open(value, STATE_CONTEXT)) as {
        userId: string;
        accountId: string;
        expiresAt: number;
      };
      return state.expiresAt > now() ? state : undefined;
    } catch {
      return undefined;
    }
  }

  router.get('/api/drive/callback', async (req, res) => {
    const user = await signedIn(req);
    const state = openState(req.query.state);
    if (!deps.drive || !user || !state || state.userId !== user.id) {
      send(res, 400, 'Google Drive was not connected', `<p>Please start again.</p>${back}`);
      return;
    }
    const connection = await ownConnection(user.id, state.accountId);
    const code: unknown = req.query.code;
    if (!connection || typeof code !== 'string' || !code) {
      send(res, 400, 'Google Drive was not connected', `<p>Please start again.</p>${back}`);
      return;
    }
    try {
      const { destination } = deps.drive;
      await deps.stores.watchErasures((watch) =>
        destination.connect(connection.accountId, code, watch),
      );
      deps.drive.onConnected(connection.accountId);
    } catch (error) {
      const refused = error instanceof GoogleAuthError;
      const unexpected = !refused && !(error instanceof NoDestinationError);
      if (unexpected) {
        deps.logger.error('google drive not connected', {
          accountId: connection.accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
      const reason = unexpected
        ? 'Please try again.'
        : refused && error.code === 'scope_not_granted'
          ? 'Everkeep needs the Google Drive permission. Try again and leave it ticked.'
          : 'Google did not accept the request. Please try again.';
      send(res, 400, 'Google Drive was not connected', `<p>${reason}</p>${back}`);
      return;
    }
    // Clips says what happens next, in every state.
    res.redirect(303, '/clips');
  });

  return router;
}
