import express, { type Request, type Response, Router } from 'express';
import { escapeHtml, page } from '../html.js';
import type { Logger } from '../log.js';
import { RingApiError } from '../ring/http.js';
import type { RingLinking } from '../ring/linking.js';
import { isFreshTimestamp } from '../ring/nonce.js';
import type { Sessions } from '../session.js';

export interface RingLinkingRouterDeps {
  linking: RingLinking;
  sessions: Sessions;
  publicBaseUrl: string;
  /** Expected Ring OAuth client_id when Ring sends it with the authorization code. */
  clientId?: string;
  logger?: Logger;
  now?: () => number;
}

const FAIL_WINDOW_MS = 15 * 60_000;
const MAX_FAILED_EXCHANGES_PER_IP = 20;
const MAX_TRACKED_IPS = 5_000;

const RESTART =
  '<p>Open Everkeep again from the Ring app to get a new link.</p><p class="sub">Already linked? <a href="/auth/sign-in">Sign in</a></p>';

function send(res: Response, status: number, title: string, body: string): void {
  res.status(status).type('html').send(page(title, body));
}

export function ringLinkingRouter(deps: RingLinkingRouterDeps): Router {
  const router = Router();
  const now = deps.now ?? Date.now;
  const form = express.urlencoded({ extended: false, limit: '4kb' });
  const failedExchanges = new Map<string, number[]>();

  function recentFailures(ip: string, at: number): number[] {
    if (failedExchanges.size > MAX_TRACKED_IPS) {
      for (const [key, times] of failedExchanges) {
        const fresh = times.filter((t) => at - t < FAIL_WINDOW_MS);
        if (fresh.length === 0) failedExchanges.delete(key);
        else failedExchanges.set(key, fresh);
      }
    }
    return (failedExchanges.get(ip) ?? []).filter((t) => at - t < FAIL_WINDOW_MS);
  }

  function recordFailure(ip: string, at: number): void {
    const recent = recentFailures(ip, at);
    recent.push(at);
    failedExchanges.set(ip, recent);
  }

  /** Only for the customer signed in here: anyone else learns nothing about an account. */
  async function showAlreadyLinked(
    req: Request,
    res: Response,
    nonce: string,
    time: string,
  ): Promise<boolean> {
    const userId = deps.sessions.read(req);
    if (!userId || !(await deps.linking.alreadyLinked(userId, nonce, time))) return false;
    send(
      res,
      200,
      'Already linked',
      '<p>Your Ring account is linked to Everkeep. Your cameras page shows whether anything is left to set up.</p><div class="act"><a class="btn" href="/ring/linked"><span>Go to your cameras</span></a></div>',
    );
    return true;
  }

  // Token Exchange URL. Answers 200 only once the token is stored.
  router.post('/ring/token', form, async (req, res) => {
    const ip = req.ip ?? 'unknown';
    const at = now();
    if (recentFailures(ip, at).length >= MAX_FAILED_EXCHANGES_PER_IP) {
      res.status(429).json({ error: 'too_many_requests' });
      return;
    }

    const clientId: unknown = req.body?.client_id;
    if (
      deps.clientId &&
      clientId !== undefined &&
      (typeof clientId !== 'string' || clientId !== deps.clientId)
    ) {
      recordFailure(ip, at);
      res.status(400).json({ error: 'invalid_client' });
      return;
    }

    const code: unknown = req.body?.code;
    if (typeof code !== 'string' || !code) {
      res.status(400).json({ error: 'missing_code' });
      return;
    }
    try {
      await deps.linking.receiveCode(code);
    } catch (error) {
      if (error instanceof RingApiError) {
        if (error.httpStatus === 400) {
          recordFailure(ip, at);
          res.status(400).json({ error: 'invalid_code' });
          return;
        }
        deps.logger?.error('ring token exchange failed', { status: error.httpStatus });
        res.status(502).json({ error: 'ring_unavailable' });
        return;
      }
      throw error;
    }
    res.json({ status: 'ok' });
  });

  // Account Link URL. Ring sends the browser here with nonce and time.
  router.get('/ring/link', async (req, res) => {
    const { nonce, time } = req.query;
    // Before the age check: people come back to this page long after linking.
    if (
      typeof nonce === 'string' &&
      typeof time === 'string' &&
      (await showAlreadyLinked(req, res, nonce, time))
    ) {
      return;
    }
    if (
      typeof nonce !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(nonce) ||
      typeof time !== 'string' ||
      !isFreshTimestamp(time, now())
    ) {
      send(res, 400, 'This link has expired', RESTART);
      return;
    }
    // With "no-referrer" browsers send "Origin: null" on the form post below.
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Finish linking Ring',
      `<p>Next, connect your Google Drive. Then new clips save themselves.</p>
<p class="sub">By linking, you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
<form method="post" action="/api/link">
<input type="hidden" name="nonce" value="${escapeHtml(nonce)}">
<input type="hidden" name="time" value="${escapeHtml(time)}">
<button class="btn" type="submit"><span>Finish linking</span></button>
</form>
<p class="sub">Everkeep cannot save a camera while its video encryption is on. Paying for one? You can cancel in Ring My Apps, in the Ring app.</p>`,
    );
  });

  router.post('/api/link', form, async (req, res) => {
    if (req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', RESTART);
      return;
    }
    const nonce: unknown = req.body?.nonce;
    const time: unknown = req.body?.time;
    if (typeof nonce !== 'string' || typeof time !== 'string') {
      send(res, 400, 'Something is missing', RESTART);
      return;
    }

    const result = await deps.linking.complete(nonce, time);
    switch (result.status) {
      case 'linked':
        deps.sessions.start(res, result.user.id);
        res.redirect(303, '/ring/linked');
        return;
      case 'expired':
        if (await showAlreadyLinked(req, res, nonce, time)) return;
        send(res, 400, 'This link has expired', RESTART);
        return;
      case 'not_found':
        // A second click, or a reload of the finished form.
        if (await showAlreadyLinked(req, res, nonce, time)) return;
        send(res, 404, 'We could not match this link', RESTART);
        return;
      case 'busy':
        send(res, 409, 'Linking is already in progress', '<p>Wait a moment, then reload.</p>');
        return;
    }
  });

  return router;
}
