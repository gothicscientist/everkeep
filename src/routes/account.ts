/** The signed-in first screen and Google Drive connection. */
import express, { type Request, type Response, Router } from 'express';
import type { Camera, Coverage } from '../backup/coverage.js';
import type { TokenCipher } from '../crypto.js';
import type { DriveDestination } from '../drive/destination.js';
import { NoDestinationError } from '../backup/destination.js';
import { GoogleAuthError, type GoogleOAuth } from '../drive/oauth.js';
import { BASE_CSP } from '../app.js';
import { escapeHtml, page, type PageOptions } from '../html.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { RingConnection, Stores } from '../store/types.js';
import { dateAndTime } from '../time.js';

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
export const SIGN_IN =
  '<p><a href="/auth/sign-in">Sign in to Everkeep</a> or open Everkeep from the Ring app.</p>';

/** Ring runs billing. We only point the customer at it. */
export const CANCEL_STEPS =
  'To stop paying, open Ring My Apps in the Ring app and change or cancel your Everkeep plan. ' +
  'The change takes effect at the end of the billing period.';

/** The same words everywhere: nobody should delete the account to stop paying. */
export const DELETION_BILLING = 'Deleting your account does not stop Ring from charging you.';

export function timeZoneSelect(selected: string): string {
  const zones = Intl.supportedValuesOf('timeZone')
    .map((zone) => `<option${zone === selected ? ' selected' : ''}>${escapeHtml(zone)}</option>`)
    .join('');
  return `<label>Your time zone, used in folder and file names <select name="timeZone">${zones}</select></label>`;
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

function cameraLine(camera: Camera, accountId: string): string {
  const missed = camera.missed === 1 ? '1 event was' : `${camera.missed} events were`;
  const status =
    camera.encrypted === true
      ? 'Video encryption is on, so Everkeep cannot save this camera.'
      : !camera.inPlan && !camera.isCamera
        ? 'Ring did not say whether this is a camera.'
        : !camera.inPlan
          ? `Not in your Everkeep plan, so it is not being saved.${
              camera.missed ? ` ${missed} not saved in the past 7 days.` : ''
            }`
          : camera.encrypted === false
            ? 'In your plan.'
            : 'In your plan. Ring did not say whether video encryption is on.';
  const check =
    camera.encrypted === false
      ? ''
      : `<form method="post" action="/api/cameras/check">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
<input type="hidden" name="deviceId" value="${escapeHtml(camera.id)}">
<button class="btn soft sm" type="submit"><span>Check ${escapeHtml(camera.name)} again</span></button>
</form>`;
  return `<li><strong>${escapeHtml(camera.name)}</strong>: ${status}${
    camera.online === false ? ' Offline now.' : ''
  }${check}</li>`;
}

/** Never suggest paying for a sensor, or for a camera that may turn out to be encrypted. */
const isWorthAdding = (camera: Pick<Camera, 'inPlan' | 'isCamera' | 'encrypted'>) =>
  !camera.inPlan && camera.isCamera && camera.encrypted === false;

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

  async function driveSection(connection: RingConnection, timeZone: string): Promise<string> {
    if (!deps.drive) return '';
    const { accountId } = connection;
    const status = await deps.drive.destination.status(accountId);
    if (status === 'active') {
      const full = await deps.stores.clips.waitingForSpace(accountId, now() - 3 * DAY_MS);
      return `<h2>Google Drive</h2><p>${
        full
          ? 'Full. Free up space today and the waiting clips are saved.'
          : 'Connected. Clips are saved in a folder called Everkeep.'
      }</p>${disconnectForm(accountId)}`;
    }
    const notice =
      status === 'needs_reconnect'
        ? '<p>Google Drive stopped accepting saves. Connect it again.</p>'
        : '<p>Everkeep can only see the files it creates there. An average home may use about 11 GB a month, so check your free space.</p>';
    return `<h2>Google Drive</h2>${notice}
<form method="post" action="/api/drive/connect">
<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">
${timeZoneSelect(timeZone)}
<button class="btn gold sm" type="submit"><span>Connect Google Drive</span></button>
</form>${status === 'needs_reconnect' ? disconnectForm(accountId) : ''}`;
  }

  async function cameraSection(accountId: string, timeZone: string): Promise<string> {
    let cameras: Camera[];
    let asOf: number | undefined;
    try {
      ({ cameras, asOf } = await deps.coverage.list(accountId));
    } catch (error) {
      deps.logger.error('camera list failed', {
        accountId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return '<p>We could not read your cameras from Ring. Reload this page in a few minutes.</p>';
    }
    if (cameras.length === 0) {
      return '<p>Ring shared no cameras with Everkeep. Ring does not share cameras with end-to-end encryption.</p>';
    }
    // Only what Ring confirmed counts, and only that is worth paying for.
    const covered = cameras.filter((camera) => camera.inPlan && camera.encrypted === false).length;
    const total = cameras.filter((camera) => camera.inPlan || camera.isCamera).length;
    const canAdd = cameras.some(isWorthAdding);
    const paidButUnsavable = cameras.some((camera) => camera.inPlan && camera.encrypted);
    const old = asOf === undefined ? undefined : dateAndTime(asOf, timeZone);
    return [
      old ? `<p>Ring is not answering. This is from ${old.date}, ${old.time}.</p>` : '',
      total > 0 ? `<p>${covered} of ${total} cameras covered.</p>` : '',
      `<ul>${cameras.map((camera) => cameraLine(camera, accountId)).join('')}</ul>`,
      canAdd
        ? '<p>To add a camera, open Ring My Apps in the Ring app and change your Everkeep plan.</p>'
        : '',
      cameras.some((camera) => camera.encrypted) ? ENCRYPTION_STEPS : '',
      paidButUnsavable
        ? `<p><strong>You are paying for a camera that cannot be saved.</strong> ${CANCEL_STEPS}</p>`
        : '',
      '<p class="sub"><a href="/help">Is a camera missing here?</a></p>',
    ].join('');
  }

  router.get('/ring/linked', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const sections: string[] = [];
    for (const connection of await deps.stores.connections.listByUser(user.id)) {
      const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
      sections.push(
        await cameraSection(connection.accountId, timeZone),
        await driveSection(connection, timeZone),
        (await deps.companionSection?.(connection, timeZone)) ?? '',
      );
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
    send(
      res,
      200,
      'Your cameras',
      `<div class="panel">
<p>Signed in as ${escapeHtml(user.email)}.</p>
<p><a href="/clips">Your clips</a> · <a href="/incidents">Incidents</a> · <a href="/settings">Settings</a></p>
</div>
<div class="panel">${sections.join('')}</div>
<div class="panel">
<p>Everkeep saves motion and doorbell clips recorded after linking, without sound.</p>
<p><a href="/account/delete">Delete my account</a></p>
</div>`,
      { nav: 'settings' },
    );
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
      const next = camera.inPlan
        ? 'New clips will be saved.'
        : isWorthAdding(camera)
          ? 'It is not in your Everkeep plan yet. To add it, open Ring My Apps in the Ring app and change your plan.'
          : 'Ring did not say whether it is a camera.';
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
    res.redirect(303, '/ring/linked');
  });

  return router;
}
