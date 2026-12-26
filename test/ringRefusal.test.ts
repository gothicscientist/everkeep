/**
 * What Ring's refusals of a token request mean. The live server answers 401 to a bad code, a
 * dead link and wrong keys alike, and only the word in its answer differs. A customer whose link
 * ended has to hear it soon, and a mistake with our own keys may never sign anybody out.
 */
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../src/config.js';
import { runSmoke } from '../src/ops/smoke.js';
import { createRingClient } from '../src/ring/client.js';
import { openTokens, sealTokens } from '../src/ring/connections.js';
import { createRingHttp, RingApiError } from '../src/ring/http.js';
import { createTokenCipher } from '../src/crypto.js';
import { link, setup } from './helpers/setup.js';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const SECRET = 'client-secret';
const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const bob = { accountId: 'account-bob', email: 'bob@example.com' };

type Answer = [status: number, body: string];
const word = (error: string): string => JSON.stringify({ error, error_description: SECRET });

/** Ring's possible answers, with who is at fault in a code exchange. */
const ANSWERS: [name: string, answer: Answer, fault: 'code' | 'keys'][] = [
  ['401 invalid_grant', [401, word('invalid_grant')], 'code'],
  ['400 invalid_grant', [400, word('invalid_grant')], 'code'],
  ['401 unauthorized_client', [401, word('unauthorized_client')], 'keys'],
  ['400 unauthorized_client', [400, word('unauthorized_client')], 'keys'],
  ['401 invalid_client', [401, word('invalid_client')], 'keys'],
  ['400 without a word', [400, ''], 'code'],
  ['401 without a word', [401, ''], 'keys'],
  ['401 with a word we do not know', [401, word(SECRET)], 'keys'],
  ['401 with a page instead of JSON', [401, '<html>invalid_grant</html>'], 'keys'],
  ['401 with JSON null', [401, 'null'], 'keys'],
  ['401 with a huge answer', [401, word('invalid_grant') + ' '.repeat(5000)], 'keys'],
];

afterEach(() => void vi.useRealTimers());

/** The answers Ring gives to token requests, by grant type. Everything else works. */
function answering(context: ReturnType<typeof setup>, answers: Partial<Record<string, Answer>>) {
  const real = context.fake.fetch;
  context.fake.fetch = (async (input, init) => {
    const grant = new URLSearchParams(String(init?.body ?? '')).get('grant_type') ?? '';
    const answer = answers[grant];
    return answer ? new Response(answer[1], { status: answer[0] }) : real(input, init);
  }) as typeof real;
}

describe('the word in a refusal', () => {
  it.each(ANSWERS)('keeps nothing else of the answer: %s', async (_name, [status, body]) => {
    const client = createRingClient({
      clientId: 'client',
      clientSecret: SECRET,
      tokenUrl: 'https://oauth.ring.test/oauth/token',
      apiBaseUrl: 'https://api.ring.test',
      http: createRingHttp({
        userAgent: 'test',
        fetch: () => Promise.resolve(new Response(body, { status })),
      }),
    });
    const error: unknown = await client.exchangeCode('code', 'hardware').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RingApiError);
    expect((error as RingApiError).httpStatus).toBe(status);
    expect(JSON.stringify(error) + String(error)).not.toContain(SECRET);
  });
});

describe('the smoke check of our keys', () => {
  it.each(ANSWERS)('%s', async (_name, answer, fault) => {
    const context = setup();
    answering(context, { authorization_code: answer });
    const results = await runSmoke({
      config: { publicBaseUrl: 'https://everkeep.test' } as Config,
      ring: context.ring,
      fetch: context.fake.fetch as typeof fetch,
    });
    expect(results.find(({ check }) => check.includes('client ID'))).toMatchObject(
      fault === 'code'
        ? { result: 'PASS', detail: 'Ring refused only the made-up code' }
        : { result: 'FAIL', detail: 'Ring does not know this client ID and secret' },
    );
  });
});

describe('the Token Exchange URL', () => {
  it.each(ANSWERS)('%s', async (_name, answer, fault) => {
    const context = setup();
    answering(context, { authorization_code: answer });
    const send = () =>
      request(context.app).post('/ring/token').type('form').send({ code: 'made-up' });
    const first = await send();
    expect([first.status, first.body]).toEqual(
      fault === 'code' ? [400, { error: 'invalid_code' }] : [502, { error: 'ring_unavailable' }],
    );
    // Guessing codes is stopped. Our own mistake may not lock Ring out.
    let last = first;
    for (let tries = 0; tries < 60 && last.status !== 429; tries++) last = await send();
    expect(last.status).toBe(fault === 'code' ? 429 : 502);
  });
});

describe('a refused renewal', () => {
  /** Both linked, and both access tokens are due for a renewal. */
  async function linked() {
    vi.useFakeTimers({ toFake: ['Date'] });
    const context = setup();
    await link(context, alice, 'code-alice');
    await link(context, bob, 'code-bob');
    vi.setSystemTime(Date.now() + 5 * HOUR);
    const { stores } = context;
    const cipher = createTokenCipher(Buffer.from(context.encryptionKey, 'base64'));
    return {
      ...context,
      renew: (accountId = alice.accountId) =>
        context.connections.authFor(accountId).then(
          () => 'renewed',
          (error: Error) => error.name,
        ),
      stored: async (accountId = alice.accountId) => (await stores.connections.get(accountId))!,
      statuses: async () => (await stores.connections.list()).map(({ status }) => status),
      /** As if the token had been issued to this client ID, or before we kept it. */
      async issuedTo(clientId: string | undefined) {
        for (const { accountId } of await stores.connections.list()) {
          const connection = (await stores.connections.get(accountId))!;
          const tokens = openTokens(cipher, accountId, connection.sealedTokens);
          await stores.connections.replace(
            {
              ...connection,
              sealedTokens: sealTokens(cipher, accountId, { ...tokens, clientId }),
              version: connection.version + 1,
            },
            connection.version,
          );
        }
      },
    };
  }

  it('ends a dead link at the first refusal', async () => {
    const context = await linked();
    context.fake.revokeRefreshTokens();
    expect(await context.renew()).toBe('NeedsRelinkError');
    expect((await context.stored()).status).toBe('needs_relink');
    expect((await context.stored(bob.accountId)).status).toBe('active');
  });

  it.each(['invalid_grant', 'unauthorized_client'] as const)(
    'signs nobody out while our keys are wrong, however long: %s',
    async (answer) => {
      const context = await linked();
      context.fake.breakKeys(answer);
      for (let day = 0; day < 6; day++) {
        expect(await context.renew(alice.accountId)).toBe('RingApiError');
        expect(await context.renew(bob.accountId)).toBe('RingApiError');
        vi.setSystemTime(Date.now() + DAY);
      }
      expect(await context.statuses()).toEqual(['active', 'active']);
      context.fake.repairKeys();
      expect(await context.renew(alice.accountId)).toBe('renewed');
      expect(await context.renew(bob.accountId)).toBe('renewed');
    },
  );

  it('signs nobody out while we use the working keys of another app', async () => {
    const context = await linked();
    await context.issuedTo('our-other-app');
    context.fake.revokeRefreshTokens(); // Ring does not know them for this app
    for (let day = 0; day < 6; day++) {
      expect(await context.renew(alice.accountId)).toBe('RingApiError');
      expect(await context.renew(bob.accountId)).toBe('RingApiError');
      vi.setSystemTime(Date.now() + DAY);
    }
    expect(await context.statuses()).toEqual(['active', 'active']);
  });

  it('waits as before when it is not known which app the token was issued to', async () => {
    const context = await linked();
    await context.issuedTo(undefined);
    context.fake.revokeRefreshTokens();
    expect(await context.renew()).toBe('RingApiError');
    expect(await context.stored()).toMatchObject({
      status: 'active',
      refusedSince: expect.any(Number),
    });
    vi.setSystemTime(Date.now() + 3 * DAY);
    expect(await context.renew()).toBe('NeedsRelinkError');
  });

  it('does not count the time in which our keys were wrong against the customer', async () => {
    const context = await linked();
    context.fake.failNext('POST /oauth/token', 401);
    expect(await context.renew()).toBe('RingApiError');
    expect((await context.stored()).refusedSince).toBeDefined();
    vi.setSystemTime(Date.now() + 2 * DAY);
    context.fake.breakKeys('invalid_grant');
    expect(await context.renew()).toBe('RingApiError');
    expect((await context.stored()).refusedSince).toBeUndefined();
    vi.setSystemTime(Date.now() + 2 * DAY);
    context.fake.failNext('POST /oauth/token', 401);
    expect(await context.renew()).toBe('RingApiError');
    expect(await context.statuses()).toEqual(['active', 'active']);
  });

  it.each<[string, Answer, Answer | undefined, string]>([
    ['400 invalid_grant, keys accepted', [400, word('invalid_grant')], undefined, 'needs_relink'],
    ['401 invalid_grant, no word about the keys', [401, word('invalid_grant')], [401, ''], 'active'],
    ['401 invalid_grant, outage while asking', [401, word('invalid_grant')], [503, ''], 'active'],
    ['400 unauthorized_client', [400, word('unauthorized_client')], undefined, 'active'],
    ['401 invalid_client', [401, word('invalid_client')], undefined, 'active'],
    ['401 without a word', [401, ''], undefined, 'active'],
    ['400 without a word', [400, ''], undefined, 'needs_relink'],
  ])('%s', async (_name, refresh, exchange, status) => {
    const context = await linked();
    answering(context, { refresh_token: refresh, authorization_code: exchange });
    await context.renew();
    expect((await context.stored()).status).toBe(status);
  });

  it('keeps a new link that arrives while we ask Ring about our keys', async () => {
    const context = await linked();
    context.fake.revokeRefreshTokens();
    const real = context.fake.fetch;
    let relinked = false;
    context.fake.fetch = (async (input, init) => {
      if (!relinked && String(init?.body).includes('everkeep-key-check')) {
        relinked = true;
        await link(context, alice, 'code-again');
      }
      return real(input, init);
    }) as typeof real;
    expect(await context.renew()).toBe('renewed');
    expect(relinked).toBe(true);
    expect((await context.stored()).status).toBe('active');
  });
});
