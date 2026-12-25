/** The signed-in first screen and Google Drive connection. */
import express, { type Request, type Response, Router } from 'express';
import type { Camera, Coverage } from '../backup/coverage.js';
import type { TokenCipher } from '../crypto.js';
import type { DriveDestination } from '../drive/destination.js';
import { NoDestinationError } from '../backup/destination.js';
import { GoogleAuthError, type GoogleOAuth } from '../drive/oauth.js';
import { BASE_CSP } from '../app.js';
import { escapeHtml, page, type PageOptions } from '../html.js';
import { tour } from '../ui/tour.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { RingConnection, Stores } from '../store/types.js';
import { dateAndTime } from '../time.js';
import {
  howToAdd,
  isWorthAdding,
  noPlace,
  NOT_SHARED,
  placeFirst,
  type Place,
  PRESSES_ONLY,
  readPlace,
  savingState,
} from '../ui/cameraSaving.js';
import { allEncrypted, GOOGLE_STORAGE } from '../ui/nextStep.js';
import {
  checkButton,
  checkedNotice,
  clipsStay,
  DO_NOT_PAY_AGAIN,
  NEW_HERE,
  offerFor,
  planLater,
  planSteps,
  planUnknown,
  PRICE,
  WHAT_YOU_GET,
  type PlanAnswer,
} from '../ui/plan.js';
import {
  ALL_ENCRYPTED,
  MISSING_CLIPS,
  motionOffNotice,
  noCameras,
  OFFLINE_MEANS,
  THESE_ENCRYPTED,
} from '../ui/ringSettings.js';
import { accountLabels, planState } from './accountState.js';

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
  };
  /** Absent while the PC and NAS program is switched off. */
  companionSection?: (connection: RingConnection, timeZone: string) => Promise<string>;
  now?: () => number;
}

const DAY_MS = 24 * 60 * 60_000;
const STATE_LIFETIME_MS = 10 * 60_000;
const STATE_CONTEXT = 'drive-state';
export const DEFAULT_TIME_ZONE = 'America/New_York';

/** Shown wherever a page needs a signed-in customer. */
export const SIGN_IN = `<div class="act"><a class="btn" href="/auth/sign-in"><span>Sign in to Everkeep</span></a></div>
${NEW_HERE}`;

/** Ring runs billing. We only point the customer at it. */
export const CANCEL_STEPS =
  'To stop paying, open Ring My Apps in the Ring app and change or cancel your Everkeep plan. ' +
  'The change takes effect at the end of the billing period.';

/** The same words everywhere: nobody should delete the account to stop paying. */
export const DELETION_BILLING = 'Deleting your account does not stop Ring from charging you.';

/** Shown when Ring no longer accepts our access. Only opening Everkeep from Ring fixes it. */
export const RING_SIGNED_OUT =
  '<aside class="notice warn"><strong>Ring is signed out</strong><p>New clips are not saved. Open Everkeep from the Ring app to link it again.</p></aside>';

/** Without a `saved` zone, app.js picks the browser's own. */
export function timeZoneSelect(saved: string | undefined): string {
  const selected = saved ?? DEFAULT_TIME_ZONE;
  const zones = Intl.supportedValuesOf('timeZone')
    .map((zone) => `<option${zone === selected ? ' selected' : ''}>${escapeHtml(zone)}</option>`)
    .join('');
  return `<label>Your time zone, used in folder and file names <select name="timeZone"${saved ? '' : ' data-guess-zone'}>${zones}</select></label>`;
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
  /** Ring answered just now. */
  answered: boolean,
  /** Ring said just now what is in the plan. */
  planKnown: boolean,
  place: Place,
): string {
  const missed = camera.missed === 1 ? '1 event was' : `${camera.missed} events were`;
  const status =
    camera.encrypted === true
      ? 'Video encryption is on, so Everkeep cannot save this camera.'
      : !camera.inPlan && !camera.isCamera
        ? 'Ring did not say whether this is a camera.'
        : planMode === 'unknown'
          ? ''
          : !camera.inPlan
            ? !planKnown
              ? 'Plan not confirmed.'
              : `${planMode === 'none' ? 'Not saved.' : 'Not in your plan.'}${
                  camera.missed ? ` ${missed} not saved in the past 7 days.` : ''
                }`
            : camera.encrypted === false
              ? 'In your plan.'
              : 'In your plan. Ring did not say whether video encryption is on.';
  // Without a plan or an answer, the page says why above the list.
  const state =
    planMode === 'active' && answered && (camera.inPlan || camera.isCamera)
      ? savingState(camera, { paid: camera.inPlan, planKnown, current: answered, place: place.state })
      : undefined;
  const saving =
    state === 'saving'
      ? '<span class="chip">Saving</span>'
      : state === 'encrypted' || state === 'not_in_plan' || state === 'no_place'
        ? '<span class="chip off">Not saving</span>'
        : state === 'motion_off'
          ? '<span class="chip off">Motion off</span>'
          : '';
  // The label carries the meaning; its color only repeats it.
  // While Ring is signed out or not answering, what it said last may no longer be true.
  const connection =
    signedOut || !answered || camera.online === undefined
      ? ''
      : camera.online
        ? '<span class="chip">Online</span>'
        : '<span class="chip off">Offline now</span>';
  const detail = [status, saving, connection].filter(Boolean).join(' ');
  const check =
    signedOut || camera.encrypted === false
      ? ''
      : `<form method="post" action="/api/cameras/check">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
<input type="hidden" name="deviceId" value="${escapeHtml(camera.id)}">
<button class="btn soft sm" type="submit"><span>Check ${escapeHtml(camera.name)} again</span></button>
</form>`;
  return `<li><strong>${escapeHtml(camera.name)}</strong>${detail ? `: ${detail}` : ''}${check}</li>`;
}

/** Settings links here. The page gives one of them the address. */
const ADD_CAMERA = '<h3>Add a camera</h3>';

const ENCRYPTION_STEPS = `<p>To save an encrypted camera:</p>
<ol><li>Open the Ring app.</li><li>Pause TAKE, or turn off end-to-end encryption.</li><li>Come back and check the camera again.</li></ol>
<p><a href="https://ring.com/support/articles/m508l/Using-TAKE-Throw-Away-the-Key-Encryption">What this changes in Ring</a></p>`;

// Google ends the whole grant, so every Ring account that saves to this login stops too.
const SHARED_GOOGLE_LOGIN = 'Other Ring accounts using the same Google login also lose Drive access.';
const DISCONNECT_KEEPS = 'Saved clips stay in your Drive. Ring billing continues.';

export function accountRouter(deps: AccountRouterDeps): Router {
  const router = Router();
  const now = deps.now ?? Date.now;
  const form = express.urlencoded({ extended: false, limit: '4kb' });
  const back = '<p><a href="/ring/linked">Back to your cameras</a></p>';

  async function signedIn(req: Request) {
    const userId = deps.sessions.read(req);
    return userId ? await deps.stores.users.findById(userId) : undefined;
  }

  async function ownConnection(userId: string, accountId: unknown) {
    const own = await deps.stores.connections.listByUser(userId);
    return own.find((connection) => connection.accountId === accountId);
  }

  /** Two taps, because it stops the backup. */
  const disconnectForm = (accountId: string) => `<details>
<summary>Disconnect Google Drive</summary>
<form class="stack-sm" method="post" action="/api/drive/disconnect">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
<p>Everkeep stops saving there. ${SHARED_GOOGLE_LOGIN}</p>
<p>${DISCONNECT_KEEPS}</p>
<div><button class="btn danger sm" type="submit"><span>Disconnect</span></button></div>
</form>
</details>`;

  /** `todo` is true while Google Drive is the thing the customer has to fix. */
  async function driveSection(
    accountId: string,
    savedZone: string | undefined,
    /** Its button is gold only when it is the next thing to do. */
    next: boolean,
    /** The plan comes first, and the panel above says how to get one. */
    afterPlan: boolean,
    /** Says which Ring account this is for, when there are more. */
    label: string,
  ): Promise<{ html: string; todo: boolean; isNew: boolean }> {
    if (!deps.drive) return { html: '', todo: false, isNew: false };
    const status = await deps.drive.destination.status(accountId);
    if (status === 'active') {
      const full = await deps.stores.clips.waitingForSpace(accountId, now() - 3 * DAY_MS);
      const html = `<h2>Google Drive</h2>${full ? label : ''}${
        full
          ? `<p>Full. Free up space today and the waiting clips are saved.</p>
<div><a class="btn ${next ? 'gold' : 'soft'}" href="${GOOGLE_STORAGE}"><span>See what fills it</span></a></div>`
          : '<p>Connected. Clips are saved in a folder called Everkeep.</p>'
      }${disconnectForm(accountId)}`;
      return { html, todo: full, isNew: false };
    }
    const notice =
      status === 'needs_reconnect'
        ? '<p>Google Drive stopped accepting saves. Connect it again.</p>'
        : '<p>Everkeep can only see the files it creates there. An average home may use about 11 GB a month, so check your free space.</p>';
    const html = `<h2>${afterPlan && status === 'none' ? 'Then connect Google Drive' : 'Google Drive'}</h2>${label}${notice}
<form class="stack" method="post" action="/api/drive/connect">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
${timeZoneSelect(savedZone)}
<div><button class="btn ${next ? 'gold' : 'soft'}" type="submit"><span>${status === 'needs_reconnect' ? 'Reconnect' : 'Connect'} Google Drive</span></button></div>
</form>${status === 'needs_reconnect' ? disconnectForm(accountId) : ''}`;
    return { html, todo: true, isNew: status === 'none' };
  }

  async function cameraSection(
    accountId: string,
    timeZone: string,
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
    signedOut: boolean;
    /** One more paid camera would be saved. */
    canAdd?: boolean;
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
    const total = cameras.filter((camera) => camera.inPlan || camera.isCamera).length;
    // Without a confirmed active plan, the panel above (or the signed-out banner) says what to do.
    const pc = deps.companionSection !== undefined;
    const place = await readPlace(
      { stores: deps.stores, drive: deps.drive?.destination, pc },
      accountId,
      now(),
    );
    const states = cameras.map((camera) =>
      savingState(camera, {
        paid: camera.inPlan,
        planKnown: planAnswered,
        current: answered,
        place: place.state,
      }),
    );
    const saving = states.filter((state) => state === 'saving').length;
    const pressesOnly = saving === 0 && states.includes('motion_off');
    // While Ring is silent, a camera may be in the plan by now: say nothing about paying for it.
    const unconfirmed =
      planMode === 'active' &&
      cameras.some((camera, index) => camera.isCamera && states[index] === 'plan_unknown');
    // An answer from before may miss what was added since. With no place to save to, that comes
    // first: one more paid camera would not be saved either.
    const addable = cameras.filter((camera) => isWorthAdding(camera, camera.inPlan));
    const howTo =
      place.state !== 'ready'
        ? placeFirst(place.state, pc)
        : !answered || !planAnswered
          ? `Ring did not answer. <a href="/ring/linked?checked=1">Check again</a> before you add a camera.`
          : `${addable.length > 0 ? `${howToAdd(addable.map(({ name }) => name))}</p><p>` : ''}${NOT_SHARED}`;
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
    const planLine = signedOut
      ? '<p>Your plan can be checked after Ring is linked again.</p>'
      : planMode === 'unknown'
        ? '<p>We could not check your plan.</p>'
        : total > 0 && planMode === 'active'
          ? !answered
            ? `<p>When Ring last answered: ${cameras.filter((camera) => camera.inPlan).length} of ${total} ${total === 1 ? 'camera' : 'cameras'} in your plan.${unconfirmed ? ` ${DO_NOT_PAY_AGAIN}` : ''}</p>`
            : place.state !== 'ready' && covered > 0
              ? `<p><strong>No camera is being saved right now.</strong> ${noPlace(place.state, pc)}.</p>`
              : pressesOnly
                ? `<p>${PRESSES_ONLY}</p>`
                : `<p>Everkeep is saving ${saving} of ${total} ${total === 1 ? 'camera' : 'cameras'}.</p>`
          : '';
    const html = [
      old ? `<p>Ring is not answering. This is from ${old.date}, ${old.time}.</p>` : '',
      planLine,
      `<ul>${cameras.map((camera) => cameraLine(camera, accountId, planMode, signedOut, answered, planAnswered, place)).join('')}</ul>`,
      !signedOut && answered && cameras.some((camera) => camera.online === false)
        ? `<p>${OFFLINE_MEANS}</p>`
        : '',
      // Only what Ring said just now, and only for cameras Everkeep saves.
      answered && planMode === 'active'
        ? motionOffNotice(
            cameras
              .filter((camera) => camera.motionOff && camera.inPlan && !camera.encrypted)
              .map((camera) => camera.name),
            place.ready,
          )
        : '',
      cameras.some((camera) => camera.encrypted) ? ENCRYPTION_STEPS : '',
      paidButUnsavable
        ? `<p><strong>You are paying for a camera that cannot be saved.</strong> ${CANCEL_STEPS}</p>`
        : '',
      // Without a plan, or signed out of Ring, those are the reason and not the camera's settings.
      planMode === 'active'
        ? `<details><summary>Is a clip missing?</summary><p>${MISSING_CLIPS}</p></details>`
        : '',
      planMode === 'active' ? `${ADD_CAMERA}<p>${howTo}</p>` : '',
      '<p class="sub"><a href="/help">Is a camera missing here?</a></p>',
    ].join('');
    return { html, ...facts, savable: covered > 0, working, canAdd: planMode === 'active' && answered && place.ready };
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
        ? `${alone ? `Your plan ended ${ended}.` : 'Your plans ended.'} New clips are not saved. ${clipsStay(kept)}`.trim()
        : WHAT_YOU_GET;
    const plans = alone ? 'your plan' : 'your plans';
    return `${open}<h2>${kind === 'ended' ? 'Restart' : 'Start'} ${plans}</h2>
${whose}${checked ? checkedNotice('none') : ''}
<p>${why}</p>
<p><strong>${PRICE}.</strong> Billed by Ring.</p>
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
    // The page says that something is wrong. The tour must not say "Saved" over that.
    let trouble = connections.length === 0;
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
      read.push({ connection, cameras: await cameraSection(connection.accountId, timeZone) });
    }
    const labels = accountLabels(
      read.map(({ connection: { accountId, linkedAt }, cameras: { names } }) => ({
        accountId,
        linkedAt,
        names,
      })),
      timeZone,
    );
    for (const { connection, cameras } of read) {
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
      sections.push({ connection, cameras, label, unknown, blocked, needsPlan });
    }
    // What needs the customer comes first and stands alone. One thing at a time is marked.
    for (const kind of ['unknown', 'ended', 'new'] as const) {
      if (unpaid[kind].length > 0) {
        panels.push(planPanel(kind, unpaid[kind], timeZone, checked, several, panels.length === 0));
      }
    }
    const showedPlanPanel = panels.length > 0;
    // Settings leads to "Add a camera", so the best of them has the address.
    const target =
      sections.find(({ cameras }) => cameras.canAdd) ??
      sections.find(({ cameras }) => cameras.html.includes(ADD_CAMERA));
    if (target) {
      target.cameras.html = target.cameras.html.replace(ADD_CAMERA, '<h3 id="add-camera">Add a camera</h3>');
    }
    for (const { connection, cameras, label, unknown, blocked, needsPlan } of sections) {
      signedOut ||= cameras.signedOut;
      const noSavableCamera =
        blocked || (!cameras.signedOut && cameras.planActive && !cameras.savable);
      const next: boolean = !showedPlanPanel && !cameras.signedOut && !marked;
      const drive = await driveSection(
        connection.accountId,
        user.timeZone,
        next && !noSavableCamera,
        needsPlan && !unknown,
        several ? `<p class="sub">For the ${escapeHtml(label)}.</p>` : '',
      );
      const todo: string = next && (noSavableCamera || drive.todo) ? ' todo' : '';
      marked ||= todo !== '';
      const whose = several ? `<p class="sub"><strong>${escapeHtml(label)}</strong></p>` : '';
      const computer = (await deps.companionSection?.(connection, timeZone)) ?? '';
      planOpen ||= unknown;
      toStart ||= needsPlan && cameras.until === undefined;
      toConnect ||= drive.isNew && !deps.companionSection;
      // Then the title counts no steps: Google Drive alone would save nothing.
      noCamera ||= noSavableCamera;
      trouble ||=
        cameras.signedOut ||
        cameras.plan === 'no_answer' ||
        !cameras.working ||
        (cameras.until !== undefined && !cameras.planActive) || // the plan ended
        (drive.todo && !drive.isNew); // full, or signed out
      ready &&= cameras.planActive && !drive.todo && !noSavableCamera && !cameras.signedOut;
      answers.push(cameras.plan);
      paidUntil = cameras.until;
      const noneReadable = noSavableCamera && cameras.encrypted;
      if (noneReadable || (noSavableCamera && drive.isNew)) {
        const lead = noneReadable
          ? `<h2>No camera to save</h2><p>${several ? THESE_ENCRYPTED : ALL_ENCRYPTED} You can keep it on, or change it in the Ring app.</p>`
          : '';
        const later = blocked
          ? planLater(
              cameras.until === undefined ? undefined : dateAndTime(cameras.until, timeZone).date,
            )
          : '';
        panels.push(
          `<div class="panel${todo}">${lead}${whose}${cameras.html}${later}${drive.todo ? '' : drive.html}${computer}</div>`,
        );
        if (drive.todo) panels.push(`<div class="panel">${drive.html}</div>`);
      } else {
        if (drive.todo) {
          panels.push(
            `<div class="panel${todo}">${drive.html}</div>`,
          );
        }
        panels.push(
          `<div class="panel${drive.todo ? '' : todo}">${whose}${cameras.html}${drive.todo ? '' : drive.html}${computer}</div>`,
        );
      }
    }
    // Without a plan or an answer, the first panel says what comes before another camera.
    if (!target && panels[0]) {
      panels[0] = `<span id="add-camera"></span>${panels[0]}`;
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
    // What is already done, while there is more to do.
    const done =
      left > 0 && connections.length === 1
        ? `<div class="row"><span class="chip">✓ Ring linked</span>${
            paidUntil !== undefined && paidUntil > now()
              ? `<span class="chip">✓ Paid through ${dateAndTime(paidUntil, timeZone).date}</span>`
              : ''
          }</div>`
        : '';
    // Someone who just paid sees that it worked, and where the clips will be.
    const goToClips = ready && !signedOut;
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
${showChecked ? checkedNotice(answer, goToClips && !trouble, answers.length) : ''}
${showChecked && answer === 'no_answer' ? checkButton('/ring/linked', true, 'soft') : ''}
${showChecked && goToClips ? clipsButton : ''}
${done}
${panels.join('')}
<div class="panel">
<p>Everkeep saves motion and doorbell clips recorded after linking, without sound.</p>
${goToClips && !showChecked ? clipsButton : ''}<p class="sub">Signed in as ${escapeHtml(user.email)}. <a href="/account/delete">Delete my account</a></p>
</div>
${user.tourSeen || trouble ? '' : tour({ auto: true, pc: deps.companionSection !== undefined, end: left > 0 ? 'Finish setup' : 'Done' })}`,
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

  /** What is still between a camera that is no longer encrypted and its saved clips. */
  async function afterEncryption(
    accountId: string,
    deviceId: string,
    checked: { name: string; isCamera: boolean; encrypted?: boolean; inPlan: boolean },
  ): Promise<string> {
    // The customer may have just paid too, so the plan is asked again. A silent Ring changes nothing.
    const found = await deps.coverage.list(accountId).catch(() => undefined);
    const camera = found?.cameras.find(({ id }) => id === deviceId);
    const inPlan = camera?.inPlan ?? checked.inPlan;
    const isCamera = camera?.isCamera ?? checked.isCamera;
    const pc = deps.companionSection !== undefined;
    const place = await readPlace(
      { stores: deps.stores, drive: deps.drive?.destination, pc },
      accountId,
      now(),
    );
    const planKnown = deps.coverage.isPlanCurrent(accountId);
    const state = savingState(
      { encrypted: false, online: camera?.online, motionOff: camera?.motionOff },
      {
        paid: inPlan,
        planKnown,
        current: found !== undefined && found.asOf === undefined,
        place: place.state,
      },
    );
    if (!inPlan && !isCamera) return 'Ring did not say whether it is a camera.';
    // Paid or not, nothing can be saved without a place for it. So that comes before the plan.
    if (place.state !== 'ready') {
      return `${noPlace(place.state, pc)}. ${placeFirst(place.state, pc)}`;
    }
    if (state === 'plan_unknown') {
      return `Ring did not answer, so your plan is not confirmed. ${DO_NOT_PAY_AGAIN} Your cameras lets you check it again.`;
    }
    if (state === 'not_in_plan') {
      const plans = (await deps.stores.billing.get(accountId))?.coverage ?? [];
      return plans.some(({ expiresAt }) => expiresAt > now())
        ? howToAdd([checked.name])
        : 'Everkeep can save it with an active plan. Your cameras shows how.';
    }
    if (state === 'no_answer') {
      return 'It was in your plan when Ring last answered. Ring did not answer just now, so check it again in a few minutes.';
    }
    if (state === 'offline') return `It is in your plan, but offline now. ${OFFLINE_MEANS}`;
    if (state === 'motion_off') return PRESSES_ONLY;
    return 'New clips will be saved.';
  }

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
      const next = await afterEncryption(accountId, deviceId as string, camera);
      send(res, 200, `${camera.name} is not encrypted`, `<p>${next}</p>${back}`);
    }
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
    } catch (error) {
      const refused = error instanceof GoogleAuthError;
      if (!refused && !(error instanceof NoDestinationError)) throw error;
      const reason =
        refused && error.code === 'scope_not_granted'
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
