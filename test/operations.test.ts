import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createStop } from '../src/lifecycle.js';
import { createLogger, secretSettings, silentLogger } from '../src/log.js';
import { type LinkedAccount, runSmoke } from '../src/ops/smoke.js';
import { createFakeRing } from './helpers/fakeRing.js';
import { HMAC_KEY, link, setup } from './helpers/setup.js';
import { ringPayload } from './helpers/webhooks.js';

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('logs', () => {
  function capture(secrets: string[] = []) {
    const lines: string[] = [];
    const logger = createLogger({
      secrets,
      write: (line) => lines.push(line),
      now: () => new Date('2026-12-25T20:00:00Z'),
    });
    return { logger, lines };
  }

  it('are one JSON object per line', () => {
    const { logger, lines } = capture();
    logger.info('listening', { port: 3000 });
    logger.error('request failed', { path: '/clips', status: 500, message: 'x', level: 'info' });
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { time: '2026-12-25T20:00:00.000Z', level: 'info', message: 'listening', port: 3000 },
      {
        time: '2026-12-25T20:00:00.000Z',
        level: 'error',
        message: 'request failed',
        path: '/clips',
        status: 500,
      },
    ]);
  });

  it('never hold a secret, even when a caller forgets', () => {
    const setting = 'short-setting';
    const { logger, lines } = capture([setting]);
    const random = 'Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4';
    const secrets = [
      setting,
      'alice@example.com',
      'ya29.a0AfH6SMBx',
      'GOCSPX-abc_def',
      '1//0gabcdef',
      'eyJhbGciOi.eyJzdWIi.c2ln',
      'v1.aaaa.bbbb.cccc',
      'AKIAIOSFODNN7EXAMPLE',
      random,
    ];
    for (const secret of secrets) {
      logger.error(`failed: ${secret}`, { reason: `got ${secret}.`, path: `/x/${secret}` });
    }
    logger.info('x', { accessToken: 'tok', email: 'e', code: '123456', apiKey: 'k', cookie: 'c' });
    logger.info('GET https://media.ring.test/clip.mp4?X-Amz-Signature=abc&x=1 failed');
    logger.info('Authorization: Bearer abc.def');
    const text = lines.join('\n');
    for (const secret of [...secrets, '"tok"', '123456', 'Signature=abc', 'abc.def']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('https://media.ring.test/clip.mp4?[redacted]');
  });

  it('redacts relative query secrets, 3-part v1 tokens, SigV4 headers, and overlapping secrets', () => {
    const { logger, lines } = capture(['short-sec', 'short-sec-extended-tail']);
    logger.info('failed on /auth/magic?token=short123&code=654321&nonce=abc999');
    logger.error('bad token v1.payload123.sig456', {
      reason: 'AWS4-HMAC-SHA256 Credential=EXAMPLE/20261225/us-east-1/ses/aws4_request',
      detail: 'saw short-sec-extended-tail here',
    });
    const text = lines.join('\n');
    expect(text).not.toContain('short123');
    expect(text).not.toContain('654321');
    expect(text).not.toContain('abc999');
    expect(text).not.toContain('payload123');
    expect(text).not.toContain('sig456');
    expect(text).not.toContain('Credential=EXAMPLE');
    expect(text).not.toContain('extended-tail');
    expect(text).toContain('/auth/magic?token=[redacted]&code=[redacted]&nonce=[redacted]');
  });

  it('keep the identifiers that support needs', () => {
    const { logger, lines } = capture();
    const accountId = `ava1.ring.account.${'A'.repeat(60)}`;
    const path = '/incidents/db92c1dd-92ec-48f8-ac3f-0ee4a8b902b1/clips/remove';
    logger.info('linked', { accountId, path });
    expect(JSON.parse(lines[0]!)).toMatchObject({ accountId, path });
  });

  it('know the secret settings by name', () => {
    expect(
      secretSettings({
        RING_CLIENT_SECRET: 'ring-secret',
        SESSION_SECRET: 'session-secret',
        RING_HMAC_KEY: 'hmac-key-value',
        AWS_SESSION_TOKEN: 'session-token',
        GOOGLE_CLIENT_SECRET: '',
        PORT: '3000',
        PUBLIC_BASE_URL: 'https://everkeep.test',
      }),
    ).toEqual(['ring-secret', 'session-secret', 'hmac-key-value', 'session-token']);
  });
});

describe('readiness', () => {
  it('says why the server cannot take customers', async () => {
    const reasons: (string | undefined)[] = [undefined, 'database'];
    const { app } = setup({ notReady: () => reasons.shift() });
    await request(app).get('/readyz').expect(200, { status: 'ready' });
    await request(app)
      .get('/readyz')
      .expect(503, { status: 'not_ready', reason: 'database' });
    await request(app).get('/healthz').expect(200, { status: 'ok' });
  });

  it('notices a closed database', () => {
    const { stores } = setup();
    expect(() => stores.ping()).not.toThrow();
    stores.close();
    expect(() => stores.ping()).toThrow();
  });
});

describe('stopping', () => {
  const steps = (server: Server, log: string[]) => ({
    server,
    begin: () => void log.push('begin'),
    clips: async () => void log.push('clips'),
    rest: async () => void log.push('rest'),
    close: () => void log.push('close'),
    logger: silentLogger,
  });

  it('answers requests until the clip in progress is saved, then closes in order', async () => {
    const server = createServer((_req, res) => res.end('ok'));
    const url = await listen(server);
    const log: string[] = [];
    let saved = () => {};
    const clip = new Promise<void>((done) => (saved = done));
    const stop = createStop({
      ...steps(server, log),
      clips: () => clip.then(() => void log.push('clip saved')),
    });
    const stopped = stop();
    expect(stop()).toBe(stopped);
    expect(await (await fetch(url)).text()).toBe('ok');
    expect(log).toEqual(['begin']);
    saved();
    await stopped;
    expect(log).toEqual(['begin', 'clip saved', 'rest', 'close']);
    await expect(fetch(url)).rejects.toThrow();
  });

  it('gives up on work and connections that never end', async () => {
    const server = createServer(() => {}); // never answers
    const url = await listen(server);
    const hanging = fetch(url).catch(() => 'cut off');
    await new Promise<void>((done) => server.once('connection', () => done()));
    const log: string[] = [];
    await createStop({
      ...steps(server, log),
      clips: () => new Promise(() => {}),
      clipWaitMs: 20,
      finishWaitMs: 20,
    })();
    expect(log).toEqual(['begin', 'close']);
    expect(await hanging).toBe('cut off');
  });

  it('starts no other clip', async () => {
    const context = setup();
    const account = { accountId: 'account-alice', email: 'alice@example.com' };
    await link(context, account);
    const at = Date.now();
    await context.backup.accept({
      requestId: 'r',
      accountId: account.accountId,
      type: 'motion_detected',
      eventId: 'e',
      source: 'd1',
      timestamp: at,
      deviceIds: [],
    });
    const due = async () => (await context.stores.clips.listDue(at + 60 * 60_000)).length;
    expect(await due()).toBe(1);
    const calls = context.fake.requests.length;
    await context.backup.stop();
    await context.backup.runDue();
    expect(context.fake.requests).toHaveLength(calls);
    expect(await due()).toBe(1); // the next start does it
  });

  it('waits for an in-flight alert pass to finish before idle() resolves', async () => {
    let releaseSend = () => {};
    let sendStarted = () => {};
    const started = new Promise<void>((done) => (sendStarted = done));
    const gate = new Promise<void>((done) => (releaseSend = done));
    const sent: string[] = [];
    const context = setup({
      emailTransport: {
        async send(message) {
          sendStarted();
          await gate;
          sent.push(message.subject);
          return { messageId: 'msg-1' };
        },
      },
    });
    const account = { accountId: 'account-alice', email: 'alice@example.com' };
    await link(context, account);
    await context.stores.billing.put({
      accountId: account.accountId,
      coverage: [{ deviceIds: ['d1'], locationIds: [], expiresAt: Date.now() + 60_000 }],
      updatedAt: Date.now(),
    });
    await context.stores.drive.put({
      accountId: account.accountId,
      sealedTokens: 'sealed',
      status: 'needs_reconnect',
      connectedAt: Date.now() - 10_000,
    });

    const first = context.alerts.runDue();
    await started;
    // A second concurrent runDue skips immediately while the first is in flight.
    expect(await context.alerts.runDue()).toEqual({ sent: 0 });
    let drained = false;
    const idling = context.alerts.idle().then(() => {
      drained = true;
    });
    await new Promise((done) => setTimeout(done, 15));
    expect(drained).toBe(false);
    releaseSend();
    await Promise.all([first, idling]);
    expect(drained).toBe(true);
    expect(sent).toHaveLength(1);
  });
});

describe('smoke test for Ring', () => {
  /** A real server on this machine, with the stand-in for Ring behind it. */
  async function started(hmacKey = HMAC_KEY) {
    const fake = createFakeRing();
    const context = setup({ fake });
    const url = await listen(createServer(context.app));
    const run = (linked?: () => Promise<LinkedAccount>) =>
      runSmoke({
        config: { nodeEnv: 'test', port: 0, publicBaseUrl: url, trustedProxies: 0 },
        ring: { ...context.ring, hmacKey },
        linked,
        fetch: (input, init) =>
          String(input).startsWith(url) ? fetch(input, init) : fake.fetch(input, init),
      });
    return { ...context, fake, run };
  }
  const outcome = (results: Awaited<ReturnType<typeof runSmoke>>) =>
    results.map(({ check, result }) => `${result} ${check}`);

  it('passes on a healthy server and leaves nothing behind', async () => {
    const server = await started();
    const results = await server.run();
    expect(outcome(results)).toEqual([
      'PASS Server is up',
      'PASS Server is ready',
      'PASS Token Exchange URL',
      'PASS Account Link URL',
      'PASS Forged webhook is refused',
      'PASS Signed webhook is accepted',
      'PASS Ring accepts the client ID and secret',
    ]);
    await server.queue.idle();
    expect(await server.stores.connections.list()).toEqual([]);
  });

  it('reads a linked account without using up its refresh token', async () => {
    const server = await started();
    const account = { accountId: 'account-alice', email: 'alice@example.com' };
    await link(server, account);
    server.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door' }]);
    server.fake.setEvents('d1', []);
    const auth = await server.connections.authFor(account.accountId);
    const before = server.fake.calls('POST', '/oauth/token').length;
    const results = await server.run(async () => ({ auth }));
    expect(outcome(results).slice(7)).toEqual([
      'PASS Ring profile',
      'PASS Ring cameras',
      'PASS Ring subscriptions',
      'PASS Ring event history',
    ]);
    expect(JSON.stringify(results)).not.toContain(account.email);
    // One call only: the made-up code.
    expect(server.fake.calls('POST', '/oauth/token')).toHaveLength(before + 1);

    expect((await server.run(async () => undefined)).at(-1)).toMatchObject({ result: 'SKIP' });
    expect((await server.run(async () => ({ auth: undefined }))).at(-1)).toMatchObject({
      result: 'SKIP',
      detail: expect.stringContaining('refresh'),
    });
  });

  it('names what is wrong', async () => {
    const wrongKey = await started('another-hmac-key');
    expect(outcome(await wrongKey.run())).toContain('FAIL Signed webhook is accepted');

    const server = await started();
    server.fake.failNext('POST /oauth/token', 401);
    expect(await server.run()).toContainEqual({
      check: 'Ring accepts the client ID and secret',
      result: 'FAIL',
      detail: 'Ring does not know this client ID and secret',
    });
  });

  it('uses a webhook in the documented shape', () => {
    // The smoke test builds its own body: keep it in step with the documented one.
    const keys = (text: string) => Object.keys(JSON.parse(text)).sort();
    expect(keys(ringPayload({ accountId: 'a', type: 'motion_detected' }))).toEqual(['data', 'meta']);
  });
});
