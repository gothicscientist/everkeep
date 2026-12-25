import express, { type Request, type Response, Router } from 'express';
import { escapeHtml, page } from '../html.js';
import type { Logger } from '../log.js';
import { RingApiError } from '../ring/http.js';
import { minutesLeft } from '../email/templates.js';
import type { LinkResult, RingLinking } from '../ring/linking.js';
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

/** Every step carries Ring's nonce and time: they say which link this is. */
function linkForm(
  action: string,
  nonce: string,
  time: string,
  button: string,
  options: { fields?: string; hidden?: Record<string, string>; soft?: boolean } = {},
): string {
  const hidden = Object.entries({ nonce, time, ...options.hidden })
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`)
    .join('\n');
  return `<form class="stack-sm" method="post" action="${action}">
${hidden}
${options.fields ?? ''}
<button class="btn${options.soft ? ' soft sm' : ''}" type="submit"><span>${button}</span></button>
</form>`;
}

const tryAgain = (nonce: string, time: string) => linkForm('/api/link', nonce, time, 'Try again');

const emailForm = (nonce: string, time: string) =>
  linkForm('/api/link/email', nonce, time, 'Send code', {
    fields:
      '<p><label>Email address <input type="email" name="email" autocomplete="email" maxlength="254" required></label></p>',
  });

function codeForms(nonce: string, time: string, email: string, spent = false): string {
  const enter = linkForm('/api/link/verify', nonce, time, 'Finish linking', {
    fields:
      '<p><label>6-digit code <input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label></p>',
  });
  return `${spent ? '' : enter}
<div class="act">${linkForm('/api/link/email', nonce, time, 'Send a new code', { hidden: { email }, soft: !spent })}</div>
<div class="act">${linkForm('/api/link', nonce, time, 'Use a different email', { soft: true })}</div>`;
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
      `<p>We may ask you to confirm your email. After that, your cameras page shows what is left to do, such as getting a plan in Ring or connecting Google Drive.</p>
<p class="sub">By linking, you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
<form method="post" action="/api/link">
<input type="hidden" name="nonce" value="${escapeHtml(nonce)}">
<input type="hidden" name="time" value="${escapeHtml(time)}">
<button class="btn" type="submit"><span>Finish linking</span></button>
</form>
<p class="sub">Everkeep cannot save a camera while its video encryption is on. Paying for one? You can cancel in Ring My Apps, in the Ring app.</p>`,
    );
  });

  /** One step of linking, posted from our own page. */
  function step(path: string, run: (req: Request, nonce: string, time: string) => Promise<LinkResult>) {
    router.post(path, form, async (req, res) => {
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
      // The pages below post forms too.
      res.set('Referrer-Policy', 'same-origin');

      let result: LinkResult;
      try {
        result = await run(req, nonce, time);
      } catch (error) {
        const status = error instanceof RingApiError ? error.httpStatus : 0;
        deps.logger?.error('ring linking failed', {
          status,
          error: error instanceof Error ? error.name : 'unknown',
        });
        send(
          res,
          status ? 502 : 500,
          'Linking did not finish',
          `<p>Your Ring account is not linked yet. Try again in a moment.</p>
${tryAgain(nonce, time)}
<p class="sub">Still not working? Open Everkeep again from the Ring app to get a new link.</p>`,
        );
        return;
      }
      await answer(req, res, nonce, time, result);
    });
  }

  async function answer(
    req: Request,
    res: Response,
    nonce: string,
    time: string,
    result: LinkResult,
  ): Promise<void> {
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
      case 'email_needed':
        if (!result.canSend) {
          send(
            res,
            503,
            'Linking did not finish',
            `<p>Ring did not share your email with us, and we need it to set up your account. Try again in a few minutes.</p>
${tryAgain(nonce, time)}`,
          );
          return;
        }
        send(
          res,
          200,
          'What is your email?',
          `<p>Ring did not share your email with us. Enter it here and we will send you a 6-digit code. You will use this email to sign in to Everkeep.</p>
${emailForm(nonce, time)}`,
        );
        return;
      case 'invalid_email':
        send(
          res,
          400,
          'Enter a valid email address',
          `<p>Check the email address and try again.</p>
${emailForm(nonce, time)}`,
        );
        return;
      case 'code_sent': {
        const { email, minutes, again } = result;
        const to = `<strong>${escapeHtml(email)}</strong>`;
        send(
          res,
          200,
          'Check your email',
          `${
            again
              ? `<p>We sent a code to ${to} less than a minute ago. Give it a moment before you ask for a new one.</p>`
              : `<p>We sent a 6-digit code to ${to}. It expires in ${minutesLeft(minutes)}.</p>${
                  minutes === 0
                    ? '<p>Out of time? Open Everkeep again from the Ring app to get a new link.</p>'
                    : ''
                }`
          }
${codeForms(nonce, time, email)}`,
        );
        return;
      }
      case 'code_wrong':
        send(
          res,
          400,
          'Code did not work',
          `<p>Check the code we sent to <strong>${escapeHtml(result.email)}</strong> and enter it again.</p>
${codeForms(nonce, time, result.email)}`,
        );
        return;
      case 'code_spent':
        send(
          res,
          400,
          'Code did not work',
          `<p>That code can no longer be used. ${
            result.wait > 0
              ? `You can send a new one in ${result.wait} ${result.wait === 1 ? 'second' : 'seconds'}.`
              : 'Send a new one.'
          }</p>
${codeForms(nonce, time, result.email, true)}`,
        );
        return;
      case 'send_failed':
        send(
          res,
          502,
          'We could not send the code',
          `<p>The email to <strong>${escapeHtml(result.email)}</strong> did not go out. Check the address and try again.</p>
${linkForm('/api/link/email', nonce, time, 'Try again', { hidden: { email: result.email } })}
<div class="act">${linkForm('/api/link', nonce, time, 'Use a different email', { soft: true })}</div>`,
        );
        return;
      case 'too_many':
        send(
          res,
          429,
          'Too many tries',
          '<p>Wait an hour, then open Everkeep again from the Ring app to get a new link.</p>',
        );
        return;
    }
  }

  const ipOf = (req: Request) => req.ip ?? 'unknown';
  step('/api/link', (_req, nonce, time) => deps.linking.complete(nonce, time));
  // Only when Ring shares no email with us.
  step('/api/link/email', (req, nonce, time) =>
    deps.linking.requestEmailCode(nonce, time, req.body?.email, ipOf(req)),
  );
  step('/api/link/verify', (req, nonce, time) =>
    deps.linking.confirmEmail(nonce, time, req.body?.code, ipOf(req)),
  );

  return router;
}
