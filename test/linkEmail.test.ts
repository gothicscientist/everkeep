/** Linking when Ring does not share the customer's email (preflight UX-06). */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage, EmailTransport } from '../src/email/ses.js';
import { createRateLimit } from '../src/rateLimit.js';
import { link, linkParams, ORIGIN, setup } from './helpers/setup.js';

const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const PROFILE = 'GET /v1/users/me';
const INTEGRATIONS = '/v1/accounts/me/app-integrations';
const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const quiet = { accountId: 'account-quiet', email: 'unused@example.com', hidesEmail: true };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

function world({ withMail = true } = {}) {
  const sent: EmailMessage[] = [];
  let failing = false;
  const emailTransport: EmailTransport = {
    async send(message) {
      if (failing) throw new Error('mail is down');
      sent.push(message);
      return { messageId: 'm' };
    },
  };
  const context = setup(withMail ? { emailTransport } : {});
  const post = (path: string, fields: Record<string, string> = {}, params = linkParams(quiet, NOW)) =>
    request(context.app)
      .post(path)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ ...params, ...fields });
  return {
    ...context,
    sent,
    post,
    ask: (email: string) => post('/api/link/email', { email }),
    enter: (code: string) => post('/api/link/verify', { code }),
    code: () => /finish linking Ring: (\d{6})/.exec(sent.at(-1)!.text)![1]!,
    breakMail: (value: boolean) => {
      failing = value;
    },
    pending: async () => (await context.stores.pendingLinks.list())[0],
    connection: () => context.stores.connections.get(quiet.accountId),
  };
}

const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('when Ring fails to give the email', () => {
  it.each([403, 404])('uses the one Ring gave with the token (%i)', async (status) => {
    const w = world();
    w.fake.addCode('c', alice);
    await request(w.app).post('/ring/token').type('form').send({ code: 'c' }).expect(200);
    expect(JSON.stringify(await w.pending())).not.toContain('alice@');

    w.fake.failNext(PROFILE, status);
    const res = await w.post('/api/link', {}, linkParams(alice)).expect(303);
    const done = await request(w.app).get('/ring/linked').set('Cookie', res.headers['set-cookie']!);
    expect(done.text).toContain('alice@example.com');
    expect(w.sent).toEqual([]);
  });

  it('uses the one on file when the Ring account was linked before', async () => {
    const w = world();
    await link(w, alice);
    const before = (await w.stores.connections.get(alice.accountId))!;
    vi.setSystemTime(NOW + MINUTE);
    expect((await link(w, { ...alice, hidesEmail: true }, 'code-2')).status).toBe(303);
    const after = (await w.stores.connections.get(alice.accountId))!;
    expect(after.userId).toBe(before.userId);
    expect(after.linkedAt).toBeGreaterThan(before.linkedAt);
  });

  it('does not ask for an email when Ring rejects the token itself', async () => {
    const w = world();
    w.fake.addCode('c', quiet);
    await request(w.app).post('/ring/token').type('form').send({ code: 'c' }).expect(200);
    w.fake.revokeAccessTokens();
    const res = await w.post('/api/link').expect(502);
    expect(res.text).toContain('Linking did not finish');
    expect(res.text).not.toContain('type="email"');
  });

  it('ignores a typed email when Ring did share one', async () => {
    const w = world();
    w.fake.addCode('c', alice);
    await request(w.app).post('/ring/token').type('form').send({ code: 'c' }).expect(200);
    await w
      .post('/api/link/email', { email: 'mallory@example.com' }, linkParams(alice))
      .expect(303);
    expect(w.sent).toEqual([]);
    expect(await w.stores.users.findByEmail('mallory@example.com')).toBeUndefined();
    expect(await w.stores.users.findByEmail(alice.email)).toBeDefined();
  });
});

describe('typed email', () => {
  it('asks for it, proves it with a code and links', async () => {
    const w = world();
    const asked = await link(w, quiet);
    expect(asked.status).toBe(200);
    expect(asked.text).toContain('What is your email?');
    expect(asked.text).not.toMatch(/password/i);
    expect(asked.headers['referrer-policy']).toBe('same-origin');
    expect(asked.headers['set-cookie']).toBeUndefined();

    vi.setSystemTime(NOW + 3 * MINUTE);
    const waiting = await w.ask('  Quinn@Example.com ').expect(200);
    expect(waiting.text).toContain('quinn@example.com');
    expect(waiting.text).toContain('It expires in 7 minutes');
    expect(waiting.headers['set-cookie']).toBeUndefined();
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]!.to).toBe('quinn@example.com');
    expect(w.sent[0]!.text).toContain('Expires in 7 minutes');

    // Nothing is linked or told to Ring before the code, and nothing is readable.
    expect(await w.connection()).toBeUndefined();
    expect(w.fake.calls('POST', INTEGRATIONS)).toEqual([]);
    const stored = JSON.stringify(await w.pending());
    expect(stored).not.toContain('quinn');
    expect(stored).not.toContain(w.code());

    const code = w.code();
    const res = await w.enter(`${code.slice(0, 3)} ${code.slice(3)}`).expect(303);
    expect(res.headers.location).toBe('/ring/linked');
    const done = await request(w.app).get('/ring/linked').set('Cookie', res.headers['set-cookie']!);
    expect(done.text).toContain('quinn@example.com');
    const [verify] = w.fake.calls('POST', INTEGRATIONS);
    expect(JSON.parse(verify!.body).account_identifier).toBe('q***n@example.com');

    await w.enter(code).expect(404); // used up with the link
  });

  it('adds the Ring account to an existing customer only after the code', async () => {
    const w = world();
    await link(w, alice);
    const customer = (await w.stores.users.findByEmail(alice.email))!;
    await link(w, quiet, 'code-2');

    const known = await w.ask(alice.email).expect(200);
    await w.enter(wrong(w.code())).expect(400);
    expect(await w.connection()).toBeUndefined();

    await w.enter(w.code()).expect(303);
    expect((await w.connection())!.userId).toBe(customer.id);

    // The page for a stranger's email reads the same.
    const other = world();
    await link(other, quiet);
    const unknown = await other.ask('nobody@example.com').expect(200);
    expect(unknown.text.replaceAll('nobody@example.com', alice.email)).toBe(known.text);
  });

  it('stops after five wrong codes, also for the right one', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quinn@example.com');
    const code = w.code();
    await w.enter('12').expect(400); // not a code, so not a try
    for (let i = 0; i < 4; i++) {
      expect((await w.enter(wrong(code)).expect(400)).text).toContain('enter it again');
    }
    expect((await w.enter(wrong(code)).expect(400)).text).toContain('can no longer be used');
    expect((await w.enter(code).expect(400)).text).not.toContain('name="code"');
    expect(await w.connection()).toBeUndefined();

    vi.setSystemTime(NOW + MINUTE);
    await w.ask('quinn@example.com').expect(200);
    await w.enter(w.code()).expect(303);
  });

  it('keeps a used-up code used up until a new one can be sent', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quinn@example.com');
    const spent = w.code();
    for (let i = 0; i < 4; i++) await w.enter(wrong(spent)).expect(400);
    vi.setSystemTime(NOW + 10_000);
    const last = await w.enter(wrong(spent)).expect(400);
    expect(last.text).toContain('You can send a new one in 35 seconds.');

    vi.setSystemTime(NOW + 44_000);
    for (const res of [await w.ask('quinn@example.com'), await w.enter(spent)]) {
      expect(res.status).toBe(400);
      expect(res.text).toContain('can no longer be used. You can send a new one in 1 second.');
      expect(res.text).toContain('Send a new code');
      expect(res.text).not.toContain('name="code"');
      expect(res.text).not.toMatch(/class="btn[^"]* sm/); // too small to tap on a phone
    }
    expect(w.sent).toHaveLength(1);

    vi.setSystemTime(NOW + 45_000);
    expect((await w.enter(spent).expect(400)).text).toContain('Send a new one.');
    const res = await w.ask('quinn@example.com').expect(200);
    expect(res.text).toContain('name="code"');
    expect(res.text).not.toContain('less than a minute ago');
    expect(w.sent).toHaveLength(2);
    await w.enter(w.code()).expect(303);
  });

  it('does not promise a new code that the link has no time for', async () => {
    const w = world();
    await link(w, quiet);
    vi.setSystemTime(NOW + 10 * MINUTE - 30_000);
    await w.ask('quinn@example.com').expect(200);
    const spent = w.code();
    for (let i = 0; i < 4; i++) await w.enter(wrong(spent)).expect(400);
    for (const res of [await w.enter(wrong(spent)), await w.ask('quinn@example.com')]) {
      expect(res.status).toBe(400);
      expect(res.text).toContain('This link has expired');
    }
    expect(w.sent).toHaveLength(1);
  });

  it.each([
    [2 * MINUTE, '2 minutes'],
    [MINUTE, '1 minute'],
    [MINUTE - 1, 'less than a minute'],
    [5_000, 'less than a minute'],
  ])('never promises more time than the link has (%i ms)', async (left, words) => {
    const w = world();
    await link(w, quiet);
    vi.setSystemTime(NOW + 10 * MINUTE - left);
    const { text } = await w.ask('quinn@example.com').expect(200);
    expect(text).toContain(`It expires in ${words}.`);
    expect(text.includes('Out of time?')).toBe(left < MINUTE);
    for (const part of [w.sent[0]!.text, w.sent[0]!.html]) {
      expect(part).toContain(`Expires in ${words}`);
    }
  });

  it('counts every try when codes arrive together', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quinn@example.com');
    const bad = wrong(w.code());
    const answers = await Promise.all(Array.from({ length: 8 }, () => w.enter(bad)));
    const tried = answers.filter((res) => res.status === 400).length;
    expect(tried).toBeGreaterThan(0);
    expect((await w.pending())!.emailProof!.attempts).toBe(Math.min(tried, 5));
  });

  it('waits before the same address gets another code, but not a corrected one', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quin@example.com');
    const old = w.code();
    expect((await w.ask('quin@example.com').expect(200)).text).toContain('less than a minute ago');
    expect(w.sent).toHaveLength(1);

    await w.ask('quinn@example.com').expect(200);
    expect(w.sent.map((mail) => mail.to)).toEqual(['quin@example.com', 'quinn@example.com']);
    if (old !== w.code()) await w.enter(old).expect(400);
    await w.enter(w.code()).expect(303);
    expect(await w.stores.users.findByEmail('quin@example.com')).toBeUndefined();
  });

  it('limits the codes of one link', async () => {
    const w = world();
    await link(w, quiet);
    for (let i = 0; i < 5; i++) await w.ask(`q${i}@example.com`).expect(200);
    await w.ask('q5@example.com').expect(429);
    expect(w.sent).toHaveLength(5);
  });

  it('limits the codes of one address across links', async () => {
    const w = world();
    for (let i = 0; i < 6; i++) {
      const account = { ...quiet, accountId: `account-${i}` };
      await link(w, account, `code-${i}`);
      await w
        .post('/api/link/email', { email: 'victim@example.com' }, linkParams(account, NOW))
        .expect(i < 5 ? 200 : 429);
    }
    expect(w.sent).toHaveLength(5);
  });

  it('ends with the link', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quinn@example.com');
    vi.setSystemTime(NOW + 10 * MINUTE + 1);
    expect((await w.enter(w.code()).expect(400)).text).toContain('This link has expired');
    expect(await w.connection()).toBeUndefined();
  });

  it('keeps the proof when Ring fails the last step', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quinn@example.com');
    w.fake.failNext(`PATCH ${INTEGRATIONS}`, 503);
    expect((await w.enter(w.code()).expect(502)).text).toContain('Try again');
    await w.post('/api/link').expect(303);
    expect(w.sent).toHaveLength(1);
    expect(w.fake.calls('POST', INTEGRATIONS)).toHaveLength(1);
  });

  it('does not carry a proof over to a newer Ring token', async () => {
    const w = world();
    await link(w, quiet);
    await w.ask('quinn@example.com');
    const code = w.code();
    await link(w, quiet, 'code-2');
    expect((await w.enter(code).expect(200)).text).toContain('What is your email?');
    expect(await w.connection()).toBeUndefined();
  });

  it('refuses a bad address, another site and a wrong nonce', async () => {
    const w = world();
    await link(w, quiet);
    expect((await w.ask('not-an-email').expect(400)).text).toContain('type="email"');
    for (const path of ['/api/link/email', '/api/link/verify']) {
      const fields = { email: 'quinn@example.com', code: '123456' };
      await w.post(path, fields).set('Origin', 'https://elsewhere.example').expect(403);
      await w.post(path, fields, linkParams(alice)).expect(404);
    }
    expect(w.sent).toEqual([]);
  });

  it('escapes the typed address', async () => {
    const w = world();
    await link(w, quiet);
    const res = await w.ask('"><img/src=x>@example.com').expect(200);
    expect(res.text).not.toContain('<img/src=x>');
  });
});

describe('mail trouble', () => {
  it('says so and lets them ask again at once', async () => {
    const w = world();
    await link(w, quiet);
    w.breakMail(true);
    expect((await w.ask('quinn@example.com').expect(502)).text).toContain('did not go out');
    w.breakMail(false);
    await w.ask('quinn@example.com').expect(200);
    expect(w.sent).toHaveLength(1);
    await w.enter(w.code()).expect(303);
  });

  it('does not ask for an email that no code could prove', async () => {
    const w = world({ withMail: false });
    const res = await link(w, quiet);
    expect(res.status).toBe(503);
    expect(res.text).toContain('Try again');
    expect(res.text).not.toContain('type="email"');
    await w.ask('quinn@example.com').expect(502);
    expect(await w.connection()).toBeUndefined();
  });
});

it('forgets old uses in a rate limit and does not count refused ones', () => {
  const allow = createRateLimit(2, 1000);
  expect([allow('a', 0), allow('a', 500), allow('a', 900), allow('b', 900)]).toEqual([
    true,
    true,
    false,
    true,
  ]);
  expect(allow('a', 1000)).toBe(true);
  expect(allow('a', 1100)).toBe(false);
});
