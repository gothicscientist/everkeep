import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { EmailMessage, EmailTransport } from '../src/email/ses.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

function createMemoryMail(): { sent: EmailMessage[]; transport: EmailTransport } {
  const sent: EmailMessage[] = [];
  return {
    sent,
    transport: {
      async send(message) {
        sent.push(message);
        return { messageId: `mem-${sent.length}` };
      },
    },
  };
}

function extractCode(message: EmailMessage): string {
  const match = message.text.match(/sign-in code:\s*(\d{6})/i);
  if (!match) throw new Error(`No 6-digit code in: ${message.text}`);
  return match[1]!;
}

function extractMagicUrl(message: EmailMessage): string {
  const match = message.text.match(/https:\/\/everkeep\.test\/auth\/magic\?token=[A-Za-z0-9_-]+/);
  if (!match) throw new Error(`No magic link in: ${message.text}`);
  return match[0]!;
}

describe('returning-customer passwordless email sign-in', () => {
  it('signs a linked customer in with a 6-digit code and supports sign-out', async () => {
    let clock = Date.parse('2026-12-25T10:00:00Z');
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport, now: () => clock });
    await link(ctx, { accountId: 'acct-1', email: 'Alex@Example.com' });

    const signInPage = await request(ctx.app).get('/auth/sign-in').expect(200);
    expect(signInPage.text).toContain('Sign in to Everkeep');

    const reqRes = await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: '  alex@example.com ' })
      .expect(200);
    expect(reqRes.text).toContain('Check your email');
    expect(reqRes.text).toContain('alex@example.com');
    expect(reqRes.text).toContain('inputmode="numeric" autocomplete="one-time-code"');
    expect(reqRes.text).toContain('pattern="[0-9]{6}"');
    expect(reqRes.text).toContain('10 minutes');
    expect(reqRes.text).toContain('Use a different email');
    expect(reqRes.headers['referrer-policy']).toBe('same-origin');
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.to).toBe('alex@example.com');

    const code = extractCode(mail.sent[0]!);
    const verifyRes = await request(ctx.app)
      .post('/auth/verify')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'alex@example.com', code })
      .expect(303);
    expect(verifyRes.headers.location).toBe('/clips');
    const cookie = verifyRes.headers['set-cookie']!;
    expect(cookie).toBeDefined();

    // New browser session can now access protected routes.
    await request(ctx.app).get('/clips').set('Cookie', cookie).expect(200);

    // Same code cannot be replayed.
    const retry = await request(ctx.app)
      .post('/auth/verify')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'alex@example.com', code })
      .expect(400);

    expect(retry.text).toContain('Wrong or expired code');
    expect(retry.text).toContain('autocomplete="one-time-code"');
    expect(retry.text).toContain('Get a new code');
    expect(retry.headers['referrer-policy']).toBe('same-origin');

    // Sign out ends the session.
    const outRes = await request(ctx.app)
      .post('/auth/sign-out')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .expect(303);
    expect(outRes.headers.location).toBe('/auth/sign-in?signed_out=1');
    clock += 1000;
  });

  it('protects magic links from GET prefetch scanners and enforces single-use POST', async () => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport });
    await link(ctx, { accountId: 'acct-2', email: 'magic@example.com' });

    await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'magic@example.com' })
      .expect(200);

    const magicUrl = new URL(extractMagicUrl(mail.sent[0]!));
    const token = magicUrl.searchParams.get('token')!;

    // Scanner prefetches GET twice — must NOT consume the token or issue a session cookie.
    const get1 = await request(ctx.app).get(`${magicUrl.pathname}${magicUrl.search}`).expect(200);
    expect(get1.headers['set-cookie']).toBeUndefined();
    await request(ctx.app).get(`${magicUrl.pathname}${magicUrl.search}`).expect(200);

    // Human clicks Continue -> POST consumes the token and signs in.
    const post1 = await request(ctx.app)
      .post('/auth/magic')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ token })
      .expect(303);
    expect(post1.headers.location).toBe('/clips');
    expect(post1.headers['set-cookie']).toBeDefined();

    // Replay fails.
    await request(ctx.app)
      .post('/auth/magic')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ token })
      .expect(400);
  });

  it('prevents email enumeration and enforces brute-force lockout, cooldown, expiry and origin checks', async () => {
    let clock = Date.parse('2026-12-25T10:00:00Z');
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport, now: () => clock });
    await link(ctx, { accountId: 'acct-3', email: 'known@example.com' });

    // Missing Origin rejected.
    await request(ctx.app)
      .post('/auth/email')
      .type('form')
      .send({ email: 'known@example.com' })
      .expect(403);

    // Unknown email gets identical 200 Check your email page, 0 emails sent.
    const unknownRes = await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'nobody@example.com' })
      .expect(200);
    expect(unknownRes.text).toContain('Check your email');
    expect(mail.sent).toHaveLength(0);

    // Known email receives a code.
    await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'known@example.com' })
      .expect(200);
    expect(mail.sent).toHaveLength(1);
    const code1 = extractCode(mail.sent[0]!);

    // Immediate resend within 45s cooldown is silently suppressed.
    clock += 20_000;
    await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'known@example.com' })
      .expect(200);
    expect(mail.sent).toHaveLength(1);

    // 5 wrong code guesses burn the challenge so the real code fails on attempt 6.
    const wrong = code1 === '000000' ? '999999' : '000000';
    for (let i = 0; i < 5; i++) {
      await request(ctx.app)
        .post('/auth/verify')
        .set('Origin', ORIGIN)
        .type('form')
        .send({ email: 'known@example.com', code: wrong })
        .expect(400);
    }
    await request(ctx.app)
      .post('/auth/verify')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'known@example.com', code: code1 })
      .expect(400);

    // After 45s cooldown, a fresh code works, then expires after 10 minutes.
    clock += 30_000;
    await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'known@example.com' })
      .expect(200);
    expect(mail.sent).toHaveLength(2);
    const code2 = extractCode(mail.sent[1]!);

    clock += 11 * 60_000;
    await request(ctx.app)
      .post('/auth/verify')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'known@example.com', code: code2 })
      .expect(400);
  });

  it('answers known and unknown emails alike, without waiting for the mail server', async () => {
    let release = () => {};
    const stuck: EmailTransport = {
      send: () =>
        new Promise((resolve) => {
          release = () => resolve({ messageId: 'late' });
        }),
    };
    const ask = async (ctx: ReturnType<typeof setup>, email: string) => {
      const res = await request(ctx.app)
        .post('/auth/email')
        .set('Origin', ORIGIN)
        .type('form')
        .send({ email });
      return { status: res.status, text: res.text.replaceAll(email, 'EMAIL') };
    };

    // The mail server never answers. The customer's page must not hang on it.
    const slow = setup({ emailTransport: stuck });
    await link(slow, { accountId: 'acct-slow', email: 'slow@example.com' });
    expect(await ask(slow, 'slow@example.com')).toEqual(await ask(slow, 'nobody@example.com'));
    release();

    // Email is not set up at all.
    const off = setup();
    await link(off, { accountId: 'acct-off', email: 'off@example.com' });
    const known = await ask(off, 'off@example.com');
    expect(known.status).toBe(503);
    expect(known).toEqual(await ask(off, 'nobody@example.com'));
    expect(await off.emailAuth.requestSignIn('off@example.com')).toEqual({
      accepted: true,
      sent: false,
    });
  });

  it('sends one email when the same address asks many times at once', async () => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport });
    await link(ctx, { accountId: 'acct-par', email: 'par@example.com' });
    await Promise.all(
      Array.from({ length: 8 }, () => ctx.emailAuth.requestSignIn('par@example.com', '192.0.2.1')),
    );
    expect(mail.sent).toHaveLength(1);
  });

  it('limits each client address, seen through a trusted proxy', async () => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport, trustedProxies: 1 });
    await link(ctx, { accountId: 'acct-ip', email: 'ip@example.com' });
    const ask = (from: string, email: string) =>
      request(ctx.app)
        .post('/auth/email')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', from)
        .type('form')
        .send({ email })
        .expect(200);

    for (let i = 0; i < 20; i++) await ask('192.0.2.7', `guess${i}@example.com`);
    // Used up, also when the client puts an invented address in front.
    await ask('192.0.2.7', 'ip@example.com');
    await ask('203.0.113.9, 192.0.2.7', 'ip@example.com');
    expect(mail.sent).toHaveLength(0);
    // Another client is not affected.
    await ask('192.0.2.8', 'ip@example.com');
    expect(mail.sent).toHaveLength(1);
  });

  it('says so when this server cannot send sign-in emails, the same for everyone', async () => {
    const ctx = setup();
    await link(ctx, { accountId: 'acct-5', email: 'known@example.com' });

    const signIn = await request(ctx.app).get('/auth/sign-in?expired=1').expect(200);
    expect(signIn.text).toContain('Your session expired.');
    expect(signIn.text).toContain('open Everkeep from the Ring app');
    expect(signIn.text).not.toMatch(/<form|<input|We will send/);

    const ask = async (email: string) =>
      (
        await request(ctx.app)
          .post('/auth/email')
          .set('Origin', ORIGIN)
          .type('form')
          .send({ email })
          .expect(503)
      ).text;
    const known = await ask('known@example.com');
    expect(known).toContain('open Everkeep from the Ring app');
    expect(known).not.toMatch(/we sent|Check your email/i);
    expect(await ask('nobody@example.com')).toBe(known);

    // A failed code or link does not offer a new one that cannot be sent.
    const post = (path: string, body: object) =>
      request(ctx.app).post(path).set('Origin', ORIGIN).type('form').send(body).expect(400);
    const failed = [
      await post('/auth/verify', { email: 'known@example.com', code: '000000' }),
      await post('/auth/magic', { token: 'x'.repeat(43) }),
      await request(ctx.app).get('/auth/magic?token=short').expect(400),
    ];
    for (const { text } of failed) {
      expect(text).toContain('open Everkeep from the Ring app');
      expect(text).not.toMatch(/fresh|new code|new link/i);
    }
  });

  it('wipes pending auth challenges on account deletion so pre-erasure codes cannot sign in', async () => {
    const mail = createMemoryMail();
    const ctx = setup({ emailTransport: mail.transport });
    await link(ctx, { accountId: 'acct-4', email: 'erase@example.com' });

    await request(ctx.app)
      .post('/auth/email')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'erase@example.com' })
      .expect(200);
    const code = extractCode(mail.sent[0]!);
    const magicToken = new URL(extractMagicUrl(mail.sent[0]!)).searchParams.get('token')!;

    // Erase the customer completely.
    const user = (await ctx.stores.users.findByEmail('erase@example.com'))!;
    await ctx.connections.removeCustomer(user.id);

    // Neither code nor magic link can succeed after erasure.
    await request(ctx.app)
      .post('/auth/verify')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'erase@example.com', code })
      .expect(400);
    await request(ctx.app)
      .post('/auth/magic')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ token: magicToken })
      .expect(400);

    // No active challenge lingers in SQLite.
    expect(
      await ctx.stores.authChallenges.latestActiveByEmail('erase@example.com', Date.now()),
    ).toBeUndefined();
  });
});
