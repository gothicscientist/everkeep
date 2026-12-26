/**
 * Returning-customer sign-in routes:
 * - GET  /auth/sign-in   (email entry form)
 * - POST /auth/email     (send 6-digit code + magic link; zero enumeration)
 * - POST /auth/verify    (verify 6-digit code and start session)
 * - GET  /auth/magic     (scanner-safe one-click confirmation form; never consumes on GET)
 * - POST /auth/magic     (consume magic link and start session)
 * - POST /auth/sign-out  (end browser session)
 */
import express, { Router } from 'express';
import { type EmailAuth, normalizeEmail } from '../auth/emailAuth.js';
import { escapeHtml } from '../html.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { Stores } from '../store/types.js';
import { send } from './account.js';

const EMAIL_OFF = "<p>Email unavailable. Please open Everkeep from the Ring app.</p>";

function codeForm(email: string, retry = false): string {
  return `<p class="sub">${escapeHtml(email)}</p>
<form class="stack" method="post" action="/auth/verify">
<input type="hidden" name="email" value="${escapeHtml(email)}">
<label>6-digit code${retry ? '' : ' · 10 minutes'}<input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
<div class="row"><button class="btn" type="submit"><span>Sign in</span></button></div>
</form>`;
}

export interface AuthRouterDeps {
  auth: EmailAuth;
  sessions: Sessions;
  stores: Stores;
  publicBaseUrl: string;
  logger: Logger;
}

export function authRouter(deps: AuthRouterDeps): Router {
  const { auth, sessions, stores, publicBaseUrl, logger } = deps;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  router.get('/auth/sign-in', async (req, res) => {
    const userId = sessions.read(req);
    if (userId && (await stores.users.findById(userId))) {
      res.redirect(303, '/clips');
      return;
    }
    const notice =
      req.query.signed_out === '1'
        ? '<p class="sub">Signed out.</p>'
        : req.query.expired === '1'
          ? '<p class="sub">Your session expired.</p>'
          : '';
    if (!auth.canSend) {
      send(res, 200, 'Sign in to Everkeep', `${notice}\n${EMAIL_OFF}`);
      return;
    }
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Sign in to Everkeep',
      `${notice}
<form class="stack" method="post" action="/auth/email">
<label>Ring email<input type="email" name="email" autocomplete="email" autocapitalize="none" required></label>
<div class="row"><button class="btn" type="submit"><span>Send code</span></button></div>
</form>
<p class="muted">New here? Start in the Ring Appstore.</p>`,
    );
  });

  router.post('/auth/email', form, async (req, res) => {
    if (req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p><a href="/auth/sign-in">Try signing in again</a></p>');
      return;
    }
    // The same for every address, so it does not tell who is a customer.
    if (!auth.canSend) {
      send(res, 503, 'Email sign-in is not available', EMAIL_OFF);
      return;
    }
    const email = normalizeEmail(req.body?.email);
    if (!email) {
      res.set('Referrer-Policy', 'same-origin');
      send(
        res,
        400,
        'Enter a valid email address',
        `<p><a href="/auth/sign-in">Back to sign in</a></p>`,
      );
      return;
    }

    // Not awaited: sending takes time only for a known email, so waiting for it (or
    // failing on it) would tell the caller which addresses are customers.
    auth.requestSignIn(email, req.ip ?? 'unknown').catch((error: unknown) => {
      logger.error('sign-in request failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    });
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Check your email',
      `${codeForm(email)}<p><a href="/auth/sign-in">Use a different email</a></p>`,
    );
  });

  router.post('/auth/verify', form, async (req, res) => {
    if (req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p><a href="/auth/sign-in">Try signing in again</a></p>');
      return;
    }
    const email = normalizeEmail(req.body?.email) ?? '';
    const result = await auth.verifyCode(email, req.body?.code, req.ip ?? 'unknown');
    if (!result.ok) {
      res.set('Referrer-Policy', 'same-origin');
      send(
        res,
        400,
        'Wrong or expired code',
        `${codeForm(email, true)}
${auth.canSend ? '<p><a href="/auth/sign-in">Get a new code</a></p>' : EMAIL_OFF}`,
      );
      return;
    }
    sessions.start(res, result.userId);
    res.redirect(303, '/clips');
  });

  // Never consume the token on GET: mail-client link scanners prefetch GET URLs.
  router.get('/auth/magic', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (token.length < 20 || token.length > 200 || !/^[A-Za-z0-9_-]+$/.test(token)) {
      send(
        res,
        400,
        'Sign-in link expired',
        auth.canSend ? '<p><a href="/auth/sign-in">Get a new link</a></p>' : EMAIL_OFF,
      );
      return;
    }
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Confirm sign in',
      `<form class="stack-sm" method="post" action="/auth/magic">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button class="btn" type="submit"><span>Continue to Everkeep</span></button>
</form>`,
    );
  });

  router.post('/auth/magic', form, async (req, res) => {
    if (req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p><a href="/auth/sign-in">Try signing in again</a></p>');
      return;
    }
    const result = await auth.verifyMagicToken(req.body?.token, req.ip ?? 'unknown');
    if (!result.ok) {
      send(
        res,
        400,
        'Sign-in link expired',
        auth.canSend ? '<p><a href="/auth/sign-in">Get a new link</a></p>' : EMAIL_OFF,
      );
      return;
    }
    sessions.start(res, result.userId);
    res.redirect(303, '/clips');
  });

  router.post('/auth/sign-out', (req, res) => {
    if (req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p><a href="/clips">Back to Everkeep</a></p>');
      return;
    }
    sessions.end(res);
    res.redirect(303, '/auth/sign-in?signed_out=1');
  });

  return router;
}
