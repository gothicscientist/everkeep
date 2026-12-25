import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadRingConfig } from '../src/config.js';
import { computeNonce, maskEmail } from '../src/ring/nonce.js';
import { link, linkParams, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const INTEGRATIONS = '/v1/accounts/me/app-integrations';

describe('nonce', () => {
  it('matches the format Ring documents', () => {
    // Expected value computed independently with Python's hmac module.
    expect(computeNonce('key', '1771130906289', 'account')).toBe(
      'vqhOyJsqLfPJmjWQRLpPxzvR49Chj4YRHmy7Xabnn1I',
    );
  });

  it('masks email addresses', () => {
    expect(maskEmail('user@partner.example.com')).toBe('u***r@partner.example.com');
    expect(maskEmail('a@example.com')).toBe('a***@example.com');
  });
});

describe('account linking', () => {
  it('links, signs the customer in and stores only encrypted tokens', async () => {
    const context = setup();
    const res = await link(context, alice);

    expect(res.status).toBe(303);
    const cookie = res.headers['set-cookie']![0]!;
    expect(cookie).toContain('HttpOnly');

    const done = await request(context.app).get('/ring/linked').set('Cookie', cookie);
    expect(done.text).toContain('alice@example.com');

    const stored = await context.stores.connections.get(alice.accountId);
    expect(stored?.status).toBe('active');
    expect(stored?.sealedTokens).not.toContain('access-');
    expect(await context.stores.pendingLinks.list()).toEqual([]);

    const [verify] = context.fake.calls('POST', INTEGRATIONS);
    expect(JSON.parse(verify!.body).account_identifier).toBe('a***e@example.com');
    expect(context.fake.calls('PATCH', INTEGRATIONS)).toHaveLength(1);
  });

  it('shows the confirmation form with a referrer policy that keeps Origin', async () => {
    const context = setup();
    const res = await request(context.app).get('/ring/link').query(linkParams(alice));
    expect(res.status).toBe(200);
    expect(res.headers['referrer-policy']).toBe('same-origin');
    expect(res.text).toContain('action="/api/link"');
  });

  it('rejects old, future and malformed links', async () => {
    const { app } = setup();
    for (const time of [Date.now() - 601_000, Date.now() + 60_000]) {
      await request(app).get('/ring/link').query(linkParams(alice, time)).expect(400);
    }
    await request(app)
      .get('/ring/link')
      .query({ nonce: '"><script>', time: String(Date.now()) })
      .expect(400);
  });

  it('refuses a form post from another site', async () => {
    const context = setup();
    await request(context.app)
      .post('/api/link')
      .set('Origin', 'https://elsewhere.example')
      .type('form')
      .send(linkParams(alice))
      .expect(403);
  });

  it('does not match a nonce made for another account', async () => {
    const context = setup();
    context.fake.addCode('code-1', alice);
    await request(context.app).post('/ring/token').type('form').send({ code: 'code-1' });
    await request(context.app)
      .post('/api/link')
      .set('Origin', ORIGIN)
      .type('form')
      .send(linkParams({ accountId: 'someone-else', email: 'x@example.com' }))
      .expect(404);
  });

  it('retries only the final step when Ring fails it', async () => {
    const context = setup();
    context.fake.failNext(`PATCH ${INTEGRATIONS}`, 503);
    const failed = await link(context, alice);
    expect(failed.status).toBe(502);
    expect(failed.text).toContain('Your Ring account is not linked yet');
    expect(failed.text).toContain('Try again');
    expect(await context.stores.connections.get(alice.accountId)).toBeUndefined();

    await request(context.app)
      .post('/api/link')
      .set('Origin', ORIGIN)
      .type('form')
      .send(linkParams(alice))
      .expect(303);
    expect(context.fake.calls('POST', INTEGRATIONS)).toHaveLength(1);
  });

  it('answers the code exchange with an error when Ring rejects the code', async () => {
    const context = setup();
    await request(context.app).post('/ring/token').type('form').send({ code: 'bad' }).expect(400);
    await request(context.app)
      .post('/ring/token')
      .type('form')
      .send({ code: 'code-1', client_id: 'wrong-client' })
      .expect(400);
    context.fake.failNext('POST /oauth/token', 503);
    await request(context.app).post('/ring/token').type('form').send({ code: 'outage' }).expect(502);
    await request(context.app).post('/ring/token').type('form').send({}).expect(400);
  });
});

describe('token refresh', () => {
  async function linked() {
    const context = setup();
    await link(context, alice);
    return context;
  }

  it('rotates once when several callers hit an invalid token together', async () => {
    const context = await linked();
    const before = (await context.stores.connections.get(alice.accountId))!.version;
    context.fake.revokeAccessTokens();
    const call = (auth: { accessToken: string; hardwareId: string }) =>
      context.client.getProfile(auth);

    const results = await Promise.all([
      context.connections.withAuth(alice.accountId, call),
      context.connections.withAuth(alice.accountId, call),
    ]);

    expect(results.map((r) => r.accountId)).toEqual([alice.accountId, alice.accountId]);
    const refreshes = context.fake
      .calls('POST', '/oauth/token')
      .filter((r) => r.body.includes('grant_type=refresh_token'));
    expect(refreshes).toHaveLength(1);
    expect((await context.stores.connections.get(alice.accountId))?.version).toBe(before + 1);
  });

  it('asks for a new link when Ring rejects the refresh token', async () => {
    const context = await linked();
    context.fake.revokeAccessTokens();
    context.fake.revokeRefreshTokens();

    await expect(
      context.connections.withAuth(alice.accountId, (auth) => context.client.getProfile(auth)),
    ).rejects.toThrow('link Ring again');
    expect((await context.stores.connections.get(alice.accountId))?.status).toBe('needs_relink');
  });

  it('removes the connection, the user and whatever else is registered', async () => {
    const context = await linked();
    const removed: string[] = [];
    context.connections.onRemoval(async (accountId) => void removed.push(accountId));
    const userId = (await context.stores.connections.get(alice.accountId))!.userId;

    await context.connections.remove(alice.accountId);

    expect(removed).toEqual([alice.accountId]);
    expect(await context.stores.connections.get(alice.accountId)).toBeUndefined();
    expect(await context.stores.users.findById(userId)).toBeUndefined();
  });

  // The "Ring is signed out" email says this.
  it('deletes the customer only with the last linked Ring account', async () => {
    const context = await linked();
    const second = { accountId: 'account-alice-2', email: alice.email };
    await link(context, second);
    const userId = (await context.stores.connections.get(alice.accountId))!.userId;
    expect((await context.stores.connections.get(second.accountId))!.userId).toBe(userId);

    await context.connections.remove(alice.accountId);
    expect(await context.stores.users.findById(userId)).toBeDefined();
    expect(await context.stores.connections.get(second.accountId)).toBeDefined();

    await context.connections.remove(second.accountId);
    expect(await context.stores.users.findById(userId)).toBeUndefined();
  });
});

describe('ring config', () => {
  it('cannot redirect Ring calls in production', () => {
    expect(() =>
      loadRingConfig({
        NODE_ENV: 'production',
        RING_CLIENT_ID: 'x',
        RING_API_BASE_URL: 'http://localhost:4000',
      }),
    ).toThrow(/production/);
  });
});
