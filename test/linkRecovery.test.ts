/** Linking when Ring gives a token but cannot say yet whose it is. */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage } from '../src/email/ses.js';
import { RingApiError } from '../src/ring/http.js';
import { linkParams, ORIGIN, setup } from './helpers/setup.js';
import type { FakeAccount } from './helpers/fakeRing.js';

const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const bob = { accountId: 'account-bob', email: 'bob@example.com' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const outage = () => new RingApiError('get profile', 503);

function world(options: Parameters<typeof setup>[0] = {}) {
  const context = setup(options);
  const ask = context.client.getProfile;
  let failure: (() => Error) | undefined;
  const reads = { count: 0 };
  // Replaces the client's own retries, which wait for seconds.
  context.client.getProfile = async (auth) => {
    reads.count += 1;
    if (failure) throw failure();
    return ask(auth);
  };
  let serial = 0;
  return {
    ...context,
    reads,
    profileFails(make: (() => Error) | undefined) {
      failure = make;
    },
    receive(account: FakeAccount = alice) {
      serial += 1;
      const code = `${account.accountId}-${serial}`;
      context.fake.addCode(code, account);
      return request(context.app).post('/ring/token').type('form').send({ code });
    },
    finish: (account: FakeAccount = alice) =>
      request(context.app)
        .post('/api/link')
        .set('Origin', ORIGIN)
        .type('form')
        .send(linkParams(account)),
    pending: () => context.stores.pendingLinks.list(),
    connection: ({ accountId }: FakeAccount = alice) => context.stores.connections.get(accountId),
  };
}

/** Ring has given a token, and failed to say whose it is. */
async function held(options?: Parameters<typeof setup>[0], account: FakeAccount = alice) {
  const w = world(options);
  w.profileFails(outage);
  // Never a 200: the token is only in memory, and a restart would lose it.
  await w.receive(account).expect(502);
  expect(await w.pending()).toEqual([]);
  return w;
}

describe('when Ring cannot say whose token it gave', () => {
  it('rides out a short outage, and answers 200 only with the token stored', async () => {
    const context = setup();
    context.fake.failNext('GET /v1/users/me', 503, 503, 503);
    context.fake.addCode('code', alice);
    await request(context.app).post('/ring/token').type('form').send({ code: 'code' }).expect(200);
    expect(context.fake.calls('GET', '/v1/users/me')).toHaveLength(4);
    expect(await context.stores.pendingLinks.list()).toMatchObject([{ accountId: alice.accountId }]);

    const res = await request(context.app)
      .post('/api/link')
      .set('Origin', ORIGIN)
      .type('form')
      .send(linkParams(alice))
      .expect(303);
    const done = await request(context.app)
      .get('/settings')
      .set('Cookie', res.headers['set-cookie']!);
    expect(done.text).toContain('alice@example.com');
    const stored = await context.stores.connections.get(alice.accountId);
    expect(stored?.status).toBe('active');
    expect(stored?.sealedTokens).not.toContain('access-');
    expect(await context.stores.pendingLinks.list()).toEqual([]);
  });

  it('tells Ring that the link failed when a restart could still lose the token', async () => {
    const w = await held();
    // Two rounds of tries, then an answer: Ring is waiting.
    expect(w.reads.count).toBe(2);
    const { fake, stores, encryptionKey } = w;
    const restarted = setup({ fake, stores, encryptionKey });
    const finish = () =>
      request(restarted.app)
        .post('/api/link')
        .set('Origin', ORIGIN)
        .type('form')
        .send(linkParams(alice));
    await finish().expect(404);

    // Ring said so too, so the customer starts again in the Ring app, and that works.
    fake.addCode('again', alice);
    await request(restarted.app).post('/ring/token').type('form').send({ code: 'again' }).expect(200);
    await finish().expect(303);
  });

  it.each([
    ['too many requests', 502, () => new RingApiError('get profile', 429)],
    ['a network failure', 500, () => new TypeError('fetch failed')],
  ])('recovers from %s', async (_name, status, failure) => {
    const w = world();
    w.profileFails(failure);
    await w.receive().expect(status);
    w.profileFails(undefined);
    await w.finish().expect(303);
  });

  it('offers another try while Ring still fails, and then finishes', async () => {
    const w = await held();
    const failed = await w.finish().expect(502);
    expect(failed.text).toContain('Try again');
    expect(await w.connection()).toBeUndefined();

    w.profileFails(undefined);
    await w.finish().expect(303);
    expect((await w.connection())?.status).toBe('active');
  });

  it('keeps the token when the database fails to store it', async () => {
    const w = await held();
    w.profileFails(undefined);
    const put = vi.spyOn(w.stores.pendingLinks, 'put').mockRejectedValueOnce(new Error('disk'));
    await w.finish().expect(500);
    put.mockRestore();
    await w.finish().expect(303);
  });

  it.each([401, 403, 404])('still refuses the code when Ring answers %i', async (status) => {
    const w = world();
    w.profileFails(() => new RingApiError('get profile', status));
    await w.receive().expect(502);
    w.profileFails(undefined);
    await w.finish().expect(404);
  });

  it('forgets the token when Ring refuses it later', async () => {
    const w = await held();
    w.profileFails(() => new RingApiError('get profile', 401));
    await w.finish().expect(404);
    w.profileFails(undefined);
    await w.finish().expect(404);
    expect(await w.pending()).toEqual([]);
  });

  it('gives each customer their own Ring account', async () => {
    const w = await held();
    await w.receive(bob).expect(502);
    w.profileFails(undefined);
    await w.finish(bob).expect(303);
    expect(await w.connection(alice)).toBeUndefined();
    await w.finish(alice).expect(303);

    for (const account of [alice, bob]) {
      const { userId } = (await w.connection(account))!;
      expect((await w.stores.users.findById(userId))?.email).toBe(account.email);
      const { accountId } = await w.connections.withAuth(account.accountId, w.client.getProfile);
      expect(accountId).toBe(account.accountId);
    }
  });

  it('does not hold up a customer whose token has an owner', async () => {
    const w = await held();
    w.profileFails(undefined);
    await w.receive(bob).expect(200);
    const before = w.reads.count;
    await w.finish(bob).expect(303);
    // Only the usual look at Bob's own email.
    expect(w.reads.count).toBe(before + 1);
  });

  it('gives a wrong nonce nothing', async () => {
    const w = await held();
    w.profileFails(undefined);
    await w.finish({ accountId: 'someone-else', email: 'x@example.com' }).expect(404);
    expect(await w.stores.connections.list()).toEqual([]);
    await w.finish().expect(303);
  });

  it('asks Ring once for clicks that arrive together', async () => {
    const w = await held();
    const ask = w.client.getProfile;
    w.client.getProfile = async (auth) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return ask(auth);
    };
    const before = w.reads.count;
    const answers = await Promise.all([w.finish(), w.finish(), w.finish()]);
    expect(answers.map(({ status }) => status)).toEqual([502, 502, 502]);
    expect(w.reads.count).toBe(before + 1);

    w.profileFails(undefined);
    const statuses = (await Promise.all([w.finish(), w.finish()])).map(({ status }) => status);
    expect(statuses).toContain(303);
    expect(await w.stores.connections.list()).toHaveLength(1);
  });

  it('forgets the token after 15 minutes', async () => {
    const w = await held();
    w.profileFails(undefined);
    later(15 * MINUTE + 1);
    const before = w.reads.count;
    await w.finish().expect(404);
    expect(w.reads.count).toBe(before);
  });

  it('counts the 15 minutes from when Ring gave the token', async () => {
    const w = await held();
    w.profileFails(undefined);
    later(10 * MINUTE);
    // Stores Alice's token, although the nonce belongs to nobody.
    await w.finish({ accountId: 'someone-else', email: 'x@example.com' }).expect(404);
    expect(await w.pending()).toMatchObject([{ accountId: alice.accountId, createdAt: NOW }]);
    later(5 * MINUTE + 1);
    await w.finish().expect(404);
  });

  it('prefers a newer token of the same Ring account', async () => {
    const w = await held();
    later(MINUTE);
    w.profileFails(undefined);
    await w.receive().expect(200);
    const [newer] = await w.pending();
    await w.finish({ accountId: 'someone-else', email: 'x@example.com' }).expect(404);
    expect(await w.pending()).toEqual([newer]);
  });

  it('does not come back after a newer token was linked', async () => {
    const w = await held();
    later(MINUTE);
    w.profileFails(undefined);
    await w.receive().expect(200);
    later(1000);
    await w.finish().expect(303);
    const linked = await w.connection();
    later(1000);
    await w.finish().expect(404);
    expect(await w.connection()).toEqual(linked);
    expect(await w.pending()).toEqual([]);
  });

  it('still asks for an email when Ring shares none', async () => {
    const sent: EmailMessage[] = [];
    const quiet = { ...alice, hidesEmail: true };
    const w = await held(
      {
        emailTransport: {
          async send(message) {
            sent.push(message);
            return { messageId: 'm' };
          },
        },
      },
      quiet,
    );
    w.profileFails(undefined);
    await w.finish(quiet).expect(200);
    const post = (path: string, fields: Record<string, string>) =>
      request(w.app)
        .post(path)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ ...linkParams(quiet), ...fields });
    await post('/api/link/email', { email: 'typed@example.com' }).expect(200);
    const code = /finish linking Ring: (\d{6})/.exec(sent.at(-1)!.text)![1]!;
    await post('/api/link/verify', { code }).expect(303);
  });
});

describe('a removal while the owner is unknown', () => {
  it('drops a token from before the removal', async () => {
    const w = await held();
    later(MINUTE);
    await w.stores.erase(alice.accountId, Date.now(), Date.now());
    w.profileFails(undefined);
    await w.finish().expect(404);
    expect(await w.pending()).toEqual([]);
    expect(await w.stores.connections.list()).toEqual([]);
  });

  it('keeps a token that is newer than the removal', async () => {
    const w = await held();
    const removed = NOW - MINUTE;
    await w.stores.erase(alice.accountId, Date.now(), removed);
    w.profileFails(undefined);
    await w.finish().expect(303);
  });

  it('drops the token when the customer deletes their account', async () => {
    const w = world();
    await w.receive().expect(200);
    await w.finish().expect(303);
    const { userId } = (await w.connection())!;
    later(MINUTE);
    w.profileFails(outage);
    await w.receive().expect(502);
    await w.stores.eraseCustomer(userId, Date.now());
    w.profileFails(undefined);
    await w.finish().expect(404);
    expect(await w.pending()).toEqual([]);
    expect(await w.connection()).toBeUndefined();
  });

  it('drops the token when the removal arrives while Ring is answering', async () => {
    const w = await held();
    later(MINUTE);
    w.profileFails(undefined);
    const ask = w.client.getProfile;
    w.client.getProfile = async (auth) => {
      const profile = await ask(auth);
      await w.stores.erase(alice.accountId, Date.now(), Date.now());
      return profile;
    };
    await w.finish().expect(404);
    expect(await w.pending()).toEqual([]);
  });
});
