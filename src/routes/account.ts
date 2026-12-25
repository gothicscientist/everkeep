/** The signed-in first screen and Google Drive connection. */
import express, { type Request, type Response, Router } from 'express';
import type { Camera } from '../backup/cameras.js';
import type { TokenCipher } from '../crypto.js';
import type { DriveDestination } from '../drive/destination.js';
import { NoDestinationError } from '../backup/destination.js';
import { GoogleAuthError, type GoogleOAuth } from '../drive/oauth.js';
import { escapeHtml, page } from '../html.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { RingConnection, Stores } from '../store/types.js';

export interface AccountRouterDeps {
  sessions: Sessions;
  stores: Stores;
  cipher: TokenCipher;
  logger: Logger;
  publicBaseUrl: string;
  cameras: (accountId: string) => Promise<Camera[]>;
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

const STATE_LIFETIME_MS = 10 * 60_000;
const STATE_CONTEXT = 'drive-state';
const DEFAULT_TIME_ZONE = 'America/New_York';

/** Ring runs billing. We only point the customer at it. */
export const CANCEL_STEPS =
  'To stop paying, open Ring My Apps in the Ring app and change or cancel your Everkeep plan. ' +
  'The change takes effect at the end of the billing period.';

export function timeZoneSelect(selected: string): string {
  const zones = Intl.supportedValuesOf('timeZone')
    .map((zone) => `<option${zone === selected ? ' selected' : ''}>${escapeHtml(zone)}</option>`)
    .join('');
  return `<label>Your time zone, used in folder and file names <select name="timeZone">${zones}</select></label>`;
}

export function send(res: Response, status: number, title: string, body: string): void {
  res.status(status).type('html').send(page(title, body));
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function cameraLine(camera: Camera): string {
  const status =
    camera.encrypted === true
      ? 'Video encryption is on, so Everkeep cannot save this camera.'
      : !camera.inPlan
        ? 'Not in your Everkeep plan, so it is not being saved.'
        : camera.encrypted === false
          ? 'In your plan.'
          : 'In your plan. Ring did not say whether video encryption is on.';
  return `<li><strong>${escapeHtml(camera.name)}</strong>: ${status}</li>`;
}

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

  async function driveSection(connection: RingConnection, timeZone: string): Promise<string> {
    if (!deps.drive) return '';
    const status = await deps.drive.destination.status(connection.accountId);
    if (status === 'active') {
      return '<h2>Google Drive</h2><p>Connected. Clips are saved in a folder called Everkeep.</p>';
    }
    const notice =
      status === 'needs_reconnect'
        ? '<p>Google Drive stopped accepting saves. Connect it again.</p>'
        : '<p>Everkeep can only see the files it creates there. An average home may use about 11 GB a month, so check your free space.</p>';
    return `<h2>Google Drive</h2>${notice}
<form method="post" action="/api/drive/connect">
<input type="hidden" name="accountId" value="${escapeHtml(connection.accountId)}">
${timeZoneSelect(timeZone)}
<button type="submit">Connect Google Drive</button>
</form>`;
  }

  async function cameraSection(accountId: string): Promise<string> {
    let cameras: Camera[];
    try {
      cameras = await deps.cameras(accountId);
    } catch (error) {
      deps.logger.error('camera list failed', {
        accountId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return '<p>We could not read your cameras from Ring. Reload this page in a few minutes.</p>';
    }
    if (cameras.length === 0) return '<p>Ring shared no cameras with Everkeep.</p>';
    const paidButUnsavable = cameras.some((camera) => camera.inPlan && camera.encrypted);
    return `<ul>${cameras.map(cameraLine).join('')}</ul>${
      paidButUnsavable
        ? `<p><strong>You are paying for a camera that cannot be saved.</strong> ${CANCEL_STEPS}</p>`
        : ''
    }`;
  }

  router.get('/ring/linked', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const sections: string[] = [];
    for (const connection of await deps.stores.connections.listByUser(user.id)) {
      const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
      sections.push(
        await cameraSection(connection.accountId),
        await driveSection(connection, timeZone),
        (await deps.companionSection?.(connection, timeZone)) ?? '',
      );
    }
    if (deps.drive) {
      // The Drive form redirects to Google, which browsers check against form-action.
      res.set(
        'Content-Security-Policy',
        `default-src 'none'; form-action 'self' ${new URL(deps.drive.authUrl).origin}; frame-ancestors 'none'`,
      );
    }
    // With "no-referrer" browsers send "Origin: null" on form posts.
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Your cameras',
      `<p>Signed in as ${escapeHtml(user.email)}.</p>${sections.join('')}
<p>Everkeep saves motion and doorbell clips recorded after linking, without sound.</p>
<p><a href="/account/delete">Delete my account</a></p>`,
    );
  });

  router.post('/api/drive/connect', form, async (req, res) => {
    const user = await signedIn(req);
    if (!deps.drive || !user || req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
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
