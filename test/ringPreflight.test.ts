import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/log.js';
import { createRingClient } from '../src/ring/client.js';
import { createRingHttp, parseRetryAfterMs, RingApiError } from '../src/ring/http.js';
import { openSqliteStores } from '../src/store/sqlite.js';
import { createQueue } from '../src/webhooks/queue.js';
import { createFakeRing } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const account = { accountId: 'ava1.ring.account.preflight', email: 'preflight@example.com' };

describe('Ring HTTP Retry-After and 406 WAF handling', () => {
  it('parses delta-seconds, HTTP-date, invalid values, and caps huge delays', () => {
    expect(parseRetryAfterMs('5', NOW)).toBe(5_000);
    expect(parseRetryAfterMs('1.2', NOW)).toBe(1_200);
    expect(parseRetryAfterMs(new Date(NOW + 45_000).toUTCString(), NOW)).toBe(45_000);
    expect(parseRetryAfterMs(new Date(NOW - 5_000).toUTCString(), NOW)).toBeUndefined();
    expect(parseRetryAfterMs('0', NOW)).toBeUndefined();
    expect(parseRetryAfterMs('not-a-date', NOW)).toBeUndefined();
    expect(parseRetryAfterMs(null, NOW)).toBeUndefined();
    expect(parseRetryAfterMs('99999', NOW)).toBe(15 * MINUTE);
  });

  it('honors short Retry-After inline, backs off exponentially without it, and passes long delays to callers', async () => {
    const waits: number[] = [];
    let calls = 0;
    const http = createRingHttp({
      userAgent: 'Everkeep/0.1.0',
      random: () => 0,
      now: () => NOW,
      sleep: async (ms) => {
        waits.push(ms);
      },
      fetch: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response('{}', {
            status: 429,
            headers: { 'Retry-After': new Date(NOW + 3_000).toUTCString() },
          });
        }
        if (calls === 2) return new Response('{}', { status: 429 });
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      },
    });
    const client = createRingClient({
      clientId: 'c',
      clientSecret: 's',
      tokenUrl: 'https://oauth.ring.com/oauth/token',
      apiBaseUrl: 'https://api.amazonvision.com',
      http,
      now: () => NOW,
    });

    await client.getSubscriptions({ accessToken: 'tok', hardwareId: 'hw-1' });
    expect(waits).toEqual([3_000, 2_000]);

    // Long Retry-After (> 10s) returns immediately with retryAfterMs on RingApiError.
    let longCalls = 0;
    const longWaits: number[] = [];
    const longHttp = createRingHttp({
      userAgent: 'Everkeep/0.1.0',
      now: () => NOW,
      sleep: async (ms) => {
        longWaits.push(ms);
      },
      fetch: async () => {
        longCalls += 1;
        return new Response('{}', { status: 429, headers: { 'Retry-After': '60' } });
      },
    });
    const longClient = createRingClient({
      clientId: 'c',
      clientSecret: 's',
      tokenUrl: 'https://oauth.ring.com/oauth/token',
      apiBaseUrl: 'https://api.amazonvision.com',
      http: longHttp,
      random: () => 0,
      now: () => NOW,
    });

    await expect(
      longClient.getSubscriptions({ accessToken: 'tok', hardwareId: 'hw-1' }),
    ).rejects.toMatchObject({
      name: 'RingApiError',
      httpStatus: 429,
      retryAfterMs: 60_000,
    });
    expect(longCalls).toBe(1);
    expect(longWaits).toEqual([]);
  });

  it('adds up to a second to every wait after a 429, and never waits less than Ring asked', async () => {
    let clock = NOW;
    let limited = true;
    let wake!: () => void;
    const asleep = new Promise<void>((resolve) => (wake = resolve));
    const waits: number[] = [];
    const rolls = [0.25, 0.999];
    const http = createRingHttp({
      userAgent: 'Everkeep/0.1.0',
      random: () => rolls.shift()!,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        await asleep;
      },
      fetch: async () => {
        if (!limited) return Response.json({});
        limited = false;
        return new Response(null, { status: 429, headers: { 'Retry-After': '3' } });
      },
    });
    const get = (hardwareId: string) =>
      http({
        operation: 'device list',
        method: 'GET',
        url: 'https://api.amazonvision.com/v1/devices',
        accessToken: 'tok',
        hardwareId,
      });
    // The second request is held by the first one's 429. They must not come back together.
    const first = get('hw-1');
    await vi.waitFor(() => expect(waits).toHaveLength(1));
    const second = get('hw-2');
    await vi.waitFor(() => expect(waits).toHaveLength(2));
    clock = NOW + 5_000;
    wake();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect(waits).toEqual([3_250, 3_999]);

    // A long wait goes to the caller's queue, with its own share on top.
    const client = createRingClient({
      clientId: 'c',
      clientSecret: 's',
      tokenUrl: 'https://oauth.ring.com/oauth/token',
      apiBaseUrl: 'https://api.amazonvision.com',
      now: () => NOW,
      random: () => 0.5,
      http: createRingHttp({
        userAgent: 'Everkeep/0.1.0',
        now: () => NOW,
        fetch: async () => new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }),
      }),
    });
    await expect(
      client.getSubscriptions({ accessToken: 'tok', hardwareId: 'hw-1' }),
    ).rejects.toMatchObject({ httpStatus: 429, retryAfterMs: 60_500 });
  });

  it('never retries HTTP 406 and emits the structured alarm log', async () => {
    const lines: string[] = [];
    const logger = createLogger({ write: (line) => lines.push(line) });
    let calls = 0;
    const http = createRingHttp({
      userAgent: 'Everkeep/0.1.0',
      logger,
      fetch: async () => {
        calls += 1;
        return new Response('{}', { status: 406 });
      },
    });
    const response = await http({
      operation: 'device list',
      method: 'GET',
      url: 'https://api.amazonvision.com/v1/devices',
      hardwareId: 'hw-1',
    });

    expect(response.status).toBe(406);
    expect(calls).toBe(1);
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      expect.objectContaining({
        level: 'error',
        message: 'ring request blocked',
        operation: 'device list',
        status: 406,
      }),
    ]);
  });
});

describe('RingClient media redirect validation', () => {
  const badLocations = [
    'http://media.api.amazonvision.com/v1/download?x=1',
    'https://user:pass@media.api.amazonvision.com/v1/download',
    'https://media.api.amazonvision.com/v1/download#frag',
    'not a url',
  ];

  for (const location of badLocations) {
    it(`rejects unsafe media redirect: ${location}`, async () => {
      let step2Called = false;
      const http = createRingHttp({
        userAgent: 'Everkeep/0.1.0',
        fetch: async (_input, init) => {
          if (init?.method === 'POST') {
            return new Response(null, { status: 303, headers: { Location: location } });
          }
          step2Called = true;
          return new Response(new Uint8Array(16), { status: 200 });
        },
      });
      const client = createRingClient({
        clientId: 'c',
        clientSecret: 's',
        tokenUrl: 'https://oauth.ring.com/oauth/token',
        apiBaseUrl: 'https://api.amazonvision.com',
        http,
      });

      await expect(
        client.downloadClip(
          { accessToken: 'secret-token', hardwareId: 'hw-1' },
          'd1',
          { start: NOW - 10_000, duration: 5_000 },
        ),
      ).rejects.toThrow('unexpected redirect');
      expect(step2Called).toBe(false);
    });
  }
});

describe('Backup worker and device_removed preflight hardening', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function linkedWithDrive(fetchWrapper?: (base: typeof fetch) => typeof fetch) {
    const baseFake = createFakeRing();
    const fake = fetchWrapper ? { ...baseFake, fetch: fetchWrapper(baseFake.fetch) } : baseFake;
    const active = setup({ fake });
    vi.setSystemTime(NOW - 60 * SECOND);
    const res = await link(active, account);
    vi.setSystemTime(NOW);
    const cookie = res.headers['set-cookie']![0]!.split(';')[0]!;
    fake.setDevices(account.accountId, [
      { id: 'd1', name: 'Front Door' },
      { id: 'd2', name: 'Back Yard' },
    ]);
    fake.setSubscriptions(account.accountId, [
      { devices: ['d1', 'd2'], expiresAt: NOW + 30 * 24 * HOUR },
    ]);
    const recording = {
      id: 'evt-1',
      type: 'motion' as const,
      start: NOW - 30 * SECOND,
      end: NOW - 5 * SECOND,
      preroll: 0,
    };
    fake.setEvents('d1', [recording]);
    fake.setEvents('d2', [{ ...recording, id: 'evt-2' }]);

    const start = await request(active.app)
      .post('/api/drive/connect')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: account.accountId, timeZone: 'America/New_York' })
      .expect(303);
    const state = new URL(start.headers.location!).searchParams.get('state')!;
    active.google.addCode('code-1');
    await request(active.app)
      .get('/api/drive/callback')
      .query({ state, code: 'code-1' })
      .set('Cookie', cookie)
      .expect(303);
    return { ...active, cookie };
  }

  it('cancels pending downloads and scheduled rechecks when device_removed confirms removal', async () => {
    const ctx = await linkedWithDrive();
    await ctx.coverage.sync(account.accountId);

    // Save one clip on d1 (now scheduled for its 5-minute recheck) and one on d2.
    for (const deviceId of ['d1', 'd2']) {
      await deliver(
        ctx.app,
        ringPayload({
          accountId: account.accountId,
          type: 'motion_detected',
          attributes: { source: deviceId, timestamp: NOW - 25 * SECOND, sub_type: 'human' },
        }),
      ).expect(200);
    }
    await ctx.queue.idle();
    await ctx.backup.runDue();

    // Queue a second waiting clip on d1 that has not run yet.
    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: NOW - 2 * SECOND, sub_type: 'motion' },
      }),
    ).expect(200);
    await ctx.queue.idle();

    const before = await ctx.stores.clips.listByAccount(account.accountId);
    expect(before.filter((c) => c.deviceId === 'd1' && c.nextAttemptAt !== undefined)).toHaveLength(2);

    // Multi-scope device_removed while Ring still lists d1 must NOT cancel anything.
    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'device_removed',
        attributes: { source: 'd1', timestamp: NOW },
      }),
    ).expect(200);
    await ctx.queue.idle();
    const stillListed = await ctx.stores.clips.listByAccount(account.accountId);
    expect(stillListed.filter((c) => c.deviceId === 'd1' && c.nextAttemptAt !== undefined)).toHaveLength(2);

    // Now d1 is gone from GET /v1/devices and Ring delivers device_removed.
    ctx.fake.setDevices(account.accountId, [{ id: 'd2', name: 'Back Yard' }]);
    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'device_removed',
        attributes: { source: 'd1', timestamp: NOW + 1000 },
      }),
    ).expect(200);
    await ctx.queue.idle();

    const after = await ctx.stores.clips.listByAccount(account.accountId);
    const d1Saved = after.find((c) => c.deviceId === 'd1' && c.status === 'saved');
    const d1Pending = after.find((c) => c.deviceId === 'd1' && c.status !== 'saved');
    const d2Clip = after.find((c) => c.deviceId === 'd2');

    expect(d1Saved).toMatchObject({ status: 'saved' });
    expect(d1Saved?.nextAttemptAt).toBeUndefined();
    expect(d1Pending).toMatchObject({
      status: 'not_saved',
      reason: 'not_authorized',
    });
    expect(d1Pending?.nextAttemptAt).toBeUndefined();
    expect(d2Clip?.nextAttemptAt).toBeDefined();
  });

  it('gives up immediately on 403/404 from event history or configuration reads without retrying', async () => {
    const ctx = await linkedWithDrive();
    ctx.fake.failNext('GET /v1/history/devices/d1/events', 403);
    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'motion' },
      }),
    ).expect(200);
    await ctx.queue.idle();
    await ctx.backup.runDue();

    const [clip403] = await ctx.stores.clips.listByAccount(account.accountId);
    expect(clip403).toMatchObject({
      status: 'not_saved',
      reason: 'not_authorized',
    });
    expect(clip403?.nextAttemptAt).toBeUndefined();

    ctx.fake.failNext('GET /v1/devices/d2/configurations', 404);
    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'motion_detected',
        attributes: { source: 'd2', timestamp: NOW - 25 * SECOND, sub_type: 'motion' },
      }),
    ).expect(200);
    await ctx.queue.idle();
    await ctx.backup.runDue();

    const clip404 = (await ctx.stores.clips.listByAccount(account.accountId)).find(
      (c) => c.deviceId === 'd2',
    );
    expect(clip404).toMatchObject({
      status: 'not_saved',
      reason: 'not_authorized',
    });
    expect(clip404?.nextAttemptAt).toBeUndefined();
  });

  it('stops recheck immediately when Ring returns 404 for a saved clip', async () => {
    const ctx = await linkedWithDrive();
    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'motion' },
      }),
    ).expect(200);
    await ctx.queue.idle();
    await ctx.backup.runDue();

    vi.setSystemTime(NOW + 6 * MINUTE);
    ctx.fake.failNext('GET /v1/history/devices/d1/events', 404);
    await ctx.backup.runDue();

    const [clip] = await ctx.stores.clips.listByAccount(account.accountId);
    expect(clip).toMatchObject({ status: 'saved' });
    expect(clip?.nextAttemptAt).toBeUndefined();
  });

  it('honors Ring Retry-After > 30s in backup worker and backs off 1h on 406', async () => {
    let forceStatus: { status: number; retryAfter?: string } | undefined;
    const ctx = await linkedWithDrive((base) => async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (forceStatus && url.pathname === '/v1/history/devices/d1/events') {
        const current = forceStatus;
        forceStatus = undefined;
        return new Response('{}', {
          status: current.status,
          headers: current.retryAfter ? { 'Retry-After': current.retryAfter } : {},
        });
      }
      return base(input, init);
    });

    await deliver(
      ctx.app,
      ringPayload({
        accountId: account.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'motion' },
      }),
    ).expect(200);
    await ctx.queue.idle();

    forceStatus = { status: 429, retryAfter: '120' };
    // Without the random extra, to check the time exactly.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    await ctx.backup.runDue();
    random.mockRestore();
    const [after429] = await ctx.stores.clips.listByAccount(account.accountId);
    expect(after429?.status).toBe('waiting');
    expect(after429?.nextAttemptAt).toBe(NOW + 120 * SECOND);

    vi.setSystemTime(NOW + 120 * SECOND);
    forceStatus = { status: 406 };
    await ctx.backup.runDue();
    const [after406] = await ctx.stores.clips.listByAccount(account.accountId);
    expect(after406?.status).toBe('waiting');
    expect(after406?.nextAttemptAt).toBe(NOW + 120 * SECOND + HOUR);
  });
});

describe('Webhook queue Retry-After honoring', () => {
  it('waits at least retryAfterMs when a webhook handler hits Ring rate limits', async () => {
    const stores = openSqliteStores(':memory:');
    try {
      let currentNow = NOW;
      let calls = 0;
      const queue = createQueue<{ id: string }>({
        inbox: stores.inbox,
        logger: createLogger({ write: () => {} }),
        now: () => currentNow,
        handle: async () => {
          calls += 1;
          if (calls === 1) throw new RingApiError('device list', 429, 90_000);
        },
      });

      await queue.add('req-429', { id: 'job-1' });
      await queue.idle();
      expect(calls).toBe(1);

      // Not due after 30 seconds (normal first retry is 2s, but Retry-After was 90s).
      currentNow = NOW + 30_000;
      await queue.resume();
      await queue.idle();
      expect(calls).toBe(1);

      // Due at 90 seconds.
      currentNow = NOW + 90_000;
      await queue.resume();
      await queue.idle();
      expect(calls).toBe(2);
    } finally {
      stores.close();
    }
  });
});

describe('CloudFormation Ring preflight alarms (TOK-06, 406, 5xx)', () => {
  it('defines metric filters and SNS alarms for refresh failures, 406 blocks, and 5xx spikes', () => {
    const template = readFileSync(join(process.cwd(), 'deploy', 'cloudformation.yaml'), 'utf8');
    expect(template).toContain('RingRefreshFailure:');
    expect(template).toContain('ring refresh rejected');
    expect(template).toContain('ring refresh failed');
    // The line in src/ring/connections.ts. Without it, refused keys stay unseen until the daily job.
    const line = 'ring refused our client id or secret';
    expect(readFileSync(join(process.cwd(), 'src', 'ring', 'connections.ts'), 'utf8')).toContain(`'${line}'`);
    expect(/RingRefreshFailure:[^]*?FilterPattern: '(.*)'/.exec(template)?.[1]).toContain(`($.message = "${line}")`);
    expect(template).toContain('RingRefreshFailed:');
    expect(template).toContain('RingBlock:');
    expect(template).toContain('ring request blocked');
    expect(template).toContain('RingBlocked:');
    expect(template).toContain('ServerError:');
    expect(template).toContain('ServerErrors:');
    expect(template).toContain('TreatMissingData: notBreaching');
  });
});
