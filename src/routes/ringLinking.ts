import express, { type Response, Router } from 'express';
import { escapeHtml, page } from '../html.js';
import type { RingLinking } from '../ring/linking.js';
import { isFreshTimestamp } from '../ring/nonce.js';
import type { Sessions } from '../session.js';

export interface RingLinkingRouterDeps {
  linking: RingLinking;
  sessions: Sessions;
  publicBaseUrl: string;
}

const RESTART = 'Open Everkeep again from the Ring app to get a new link.';

function send(res: Response, status: number, title: string, body: string): void {
  res.status(status).type('html').send(page(title, body));
}

export function ringLinkingRouter(deps: RingLinkingRouterDeps): Router {
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  // Token Exchange URL. Answers 200 only once the token is stored.
  router.post('/ring/token', form, async (req, res) => {
    const code: unknown = req.body?.code;
    if (typeof code !== 'string' || !code) {
      res.status(400).json({ error: 'missing_code' });
      return;
    }
    await deps.linking.receiveCode(code);
    res.json({ status: 'ok' });
  });

  // Account Link URL. Ring sends the browser here with nonce and time.
  router.get('/ring/link', (req, res) => {
    const { nonce, time } = req.query;
    if (
      typeof nonce !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(nonce) ||
      typeof time !== 'string' ||
      !isFreshTimestamp(time, Date.now())
    ) {
      send(res, 400, 'This link has expired', `<p>${RESTART}</p>`);
      return;
    }
    // With "no-referrer" browsers send "Origin: null" on the form post below.
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Finish linking Ring',
      `<p>Next, you connect your Google Drive. Then new clips save themselves.</p>
<p class="sub">By linking, you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
<form method="post" action="/api/link">
<input type="hidden" name="nonce" value="${escapeHtml(nonce)}">
<input type="hidden" name="time" value="${escapeHtml(time)}">
<button class="btn" type="submit"><span>Finish linking</span></button>
</form>
<p class="sub">Everkeep cannot save video from a camera with video encryption turned on. If you already pay for such a camera, you can cancel in the Ring app under Ring My Apps.</p>`,
    );
  });

  router.post('/api/link', form, async (req, res) => {
    if (req.get('origin') !== deps.publicBaseUrl) {
      send(res, 403, 'Request refused', `<p>${RESTART}</p>`);
      return;
    }
    const nonce: unknown = req.body?.nonce;
    const time: unknown = req.body?.time;
    if (typeof nonce !== 'string' || typeof time !== 'string') {
      send(res, 400, 'Something is missing', `<p>${RESTART}</p>`);
      return;
    }

    const result = await deps.linking.complete(nonce, time);
    switch (result.status) {
      case 'linked':
        deps.sessions.start(res, result.user.id);
        res.redirect(303, '/ring/linked');
        return;
      case 'expired':
        send(res, 400, 'This link has expired', `<p>${RESTART}</p>`);
        return;
      case 'not_found':
        send(res, 404, 'We could not match this link', `<p>${RESTART}</p>`);
        return;
      case 'busy':
        send(res, 409, 'Linking is already in progress', '<p>Wait a moment, then reload.</p>');
        return;
    }
  });

  return router;
}
