/** What only shows after months, under load, or when something stops halfway. */
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBackup } from '../src/backup/worker.js';
import { createRingBilling } from '../src/billing/ring.js';
import { type Logger, silentLogger } from '../src/log.js';
import { copyDatabase, createDatabaseBackup } from '../src/ops/databaseBackup.js';
import { createRateLimit } from '../src/rateLimit.js';
import { createRingClient, type RingClient, type RingSubscription } from '../src/ring/client.js';
import type { RingConnections } from '../src/ring/connections.js';
import { createRingHttp } from '../src/ring/http.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import type { AlertKind, ClipRecord } from '../src/store/types.js';
import { createQueue } from '../src/webhooks/queue.js';
import { link, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-01T12:00:00Z');

const open: { close(): void }[] = [];
const folders: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const database of open.splice(0)) database.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function databaseFile(): string {
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-'));
  folders.push(folder);
  return join(folder, 'everkeep.db');
}

function opened(path = ':memory:'): SqliteStores {
  const stores = openSqliteStores(path);
  open.push(stores);
  return stores;
}

/** A second connection, as the online backup has. */
function connected(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  open.push(db);
  return db;
}

async function linkAccount(stores: SqliteStores, accountId: string, at = 1) {
  const pending = { accountId, sealedTokens: 's', hardwareId: 'h', createdAt: at, grantedAt: at };
  await stores.pendingLinks.put(pending);
  await stores.link(pending, `${accountId}@example.com`, at, at);
}

function clip(accountId: string, id: string, change: Partial<ClipRecord> = {}): ClipRecord {
  return {
    id,
    accountId,
    deviceId: 'porch',
    kind: 'motion',
    eventTime: NOW,
    createdAt: NOW,
    status: 'waiting',
    nextAttemptAt: NOW,
    attempts: 0,
    ...change,
  };
}

const ids = (clips: ClipRecord[]) => clips.map(({ id }) => id);

describe('the write log', () => {
  it('is cleared later when a backup is reading, without holding up the server', async () => {
    const path = databaseFile();
    const stores = opened(path);
    await linkAccount(stores, 'a');
    const reader = connected(path);
    reader.exec('BEGIN');
    reader.prepare('SELECT count(*) FROM clips').get();
    await stores.clips.add(clip('a', 'one'));

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const started = performance.now();
    stores.checkpoint();
    // SQLite would wait 5 seconds, which is as long as Ring waits for a webhook answer.
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(statSync(`${path}-wal`).size).toBeGreaterThan(0);

    vi.advanceTimersByTime(5 * SECOND); // still reading
    expect(statSync(`${path}-wal`).size).toBeGreaterThan(0);
    reader.exec('COMMIT');
    vi.advanceTimersByTime(5 * SECOND);
    expect(statSync(`${path}-wal`).size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the database backup', () => {
  it('ends while the server keeps writing, and holds one moment', async () => {
    const path = databaseFile();
    const stores = opened(path);
    await linkAccount(stores, 'a');
    for (let i = 0; i < 300; i++) {
      await stores.clips.add(clip('a', `old-${i}`, { deviceName: 'x'.repeat(3000) }));
    }
    let copying = true;
    let written = 0;
    const to = `${path}.copy`;
    const copied = copyDatabase(path, to).finally(() => (copying = false));
    // A write between any two steps of the copy. Bounded, so a copy that starts over still ends.
    while (copying && written < 3000) {
      await stores.clips.add(clip('a', `new-${written++}`));
      await new Promise((done) => setImmediate(done));
    }
    const endedFirst = !copying;
    await copied;
    expect(endedFirst).toBe(true);
    expect(written).toBeGreaterThan(1);
    const total = connected(to).prepare('SELECT count(*) AS total FROM clips').get()!.total;
    expect(total).toBeLessThanOrEqual(301);
  });

  it('is refused when the copy is not a whole Everkeep database', async () => {
    const path = databaseFile();
    const other = new DatabaseSync(path);
    other.exec('CREATE TABLE something (id TEXT)');
    other.close();
    const folder = join(path, '..', 'backups');
    const run = () =>
      createDatabaseBackup({
        databasePath: path,
        folder,
        key: Buffer.alloc(32, 1),
        logger: silentLogger,
      }).run();
    await expect(run()).rejects.toThrow();
    writeFileSync(path, 'not a database at all');
    await expect(run()).rejects.toThrow();
  });
});

describe('what is forgotten', () => {
  it('goes once it has served its purpose, and nothing else does', async () => {
    const path = databaseFile();
    const stores = opened(path);
    await linkAccount(stores, 'a');
    const old = NOW - 500 * DAY;
    const pending = { sealedTokens: 's', hardwareId: 'h' };
    for (const [accountId, createdAt] of [['left', NOW - 2 * HOUR], ['busy', NOW - 5 * MINUTE]] as const) {
      await stores.pendingLinks.put({ ...pending, accountId, createdAt, grantedAt: createdAt });
    }
    await stores.inbox.add('done', '{}', NOW - 5 * DAY);
    await stores.inbox.finish('done');
    await stores.inbox.add('unfinished', '{}', NOW - 5 * DAY);
    await stores.inbox.add('recent', '{}', NOW - DAY);
    await stores.inbox.finish('recent');
    await stores.clips.add(clip('a', 'old', { eventTime: old, status: 'saved' }));

    // One camera came back long ago, one never did, and one only yesterday.
    const observe = (deviceId: string, at: number, state: 'online' | 'offline') =>
      stores.cameras.observe({ accountId: 'a', deviceId, at, state, source: 'event' });
    for (const id of ['back', 'gone', 'late']) await observe(id, old, 'offline');
    await observe('back', old + HOUR, 'online');
    await observe('late', NOW - DAY, 'online');
    const sent = (kind: AlertKind, dedupeKey: string, sentAt: number, data = {}) =>
      stores.alerts.recordDelivery({ accountId: 'a', kind, dedupeKey, sentAt, data });
    for (const deviceId of ['back', 'gone', 'late']) {
      await sent('offline_gap', deviceId, old, { deviceId, startedAt: old });
    }
    await sent('monthly_digest', 'old', old);
    await sent('month_without_plan', 'old', old);
    await sent('monthly_digest', 'last', NOW - 30 * DAY);
    await sent('saving_stopped', 'storage_full:1', old);
    await sent('saving_stopped', 'relink:1', old);
    await sent('first_clip_saved', 'once', old);

    stores.prune(NOW);

    const read = connected(path);
    const list = (sql: string) => read.prepare(sql).all().map((row) => row.name);
    expect(list('SELECT account_id AS name FROM pending_links')).toEqual(['busy']);
    expect(list('SELECT request_id AS name FROM inbox ORDER BY 1')).toEqual(['recent', 'unfinished']);
    expect(list('SELECT dedupe_key AS name FROM alert_deliveries ORDER BY 1')).toEqual([
      'gone',
      'last',
      'late',
      'once',
      'relink:1',
    ]);
    expect(list('SELECT id AS name FROM clips')).toEqual(['old']);
    expect(await stores.archive.gaps('a', 0, NOW)).toHaveLength(3);
  });
});

describe('the clip list', () => {
  it('gives every account a turn, however long the backlog of one is', async () => {
    const stores = opened();
    await linkAccount(stores, 'busy');
    await linkAccount(stores, 'quiet');
    for (let i = 0; i < 150; i++) {
      await stores.clips.add(clip('busy', `b${i}`, { eventTime: NOW - DAY + i }));
    }
    await stores.clips.add(clip('quiet', 'q0'));
    await stores.clips.add(clip('quiet', 'later', { nextAttemptAt: NOW + 1 }));

    const due = await stores.clips.listDue(NOW);
    expect(due).toHaveLength(100);
    expect(ids(due).slice(0, 4)).toEqual(['b0', 'q0', 'b1', 'b2']);
  });

  it('puts what a camera saw in the past hour before the backlog of the account', async () => {
    const stores = opened();
    await linkAccount(stores, 'busy');
    await linkAccount(stores, 'quiet');
    for (let i = 0; i < 150; i++) {
      await stores.clips.add(clip('busy', `b${i}`, { eventTime: NOW - DAY + i }));
    }
    await stores.clips.add(clip('busy', 'now', { eventTime: NOW - 1 }));
    await stores.clips.add(clip('busy', 'hour', { eventTime: NOW - HOUR }));
    await stores.clips.add(clip('quiet', 'q0', { eventTime: NOW - 2 * HOUR }));

    const due = ids(await stores.clips.listDue(NOW));
    expect(due).toHaveLength(100);
    expect(due.slice(0, 5)).toEqual(['q0', 'hour', 'now', 'b0', 'b1']);
  });

  it('reads only the part that was asked for', async () => {
    const stores = opened();
    await linkAccount(stores, 'a');
    for (let i = 0; i < 5; i++) {
      await stores.clips.add(
        clip('a', `c${i}`, {
          eventTime: NOW + i,
          status: i === 0 ? 'not_saved' : 'saved',
          nextAttemptAt: i === 3 ? NOW : undefined,
        }),
      );
    }
    const { clips } = stores;
    expect(ids(await clips.listByAccount('a'))).toEqual(['c4', 'c3', 'c2', 'c1', 'c0']);
    expect(ids(await clips.listByAccount('a', { limit: 2 }))).toEqual(['c4', 'c3']);
    expect(ids(await clips.listByAccount('a', { from: NOW + 1, before: NOW + 3 }))).toEqual(['c2', 'c1']);
    expect((await clips.firstSaved('a'))?.id).toBe('c1');
    expect(ids(await clips.listScheduled('a'))).toEqual(['c3']);
  });

  it('never turns a clip that was just saved into one that was not', async () => {
    const stores = opened();
    await linkAccount(stores, 'a');
    await stores.clips.add(clip('a', 'one'));
    await stores.clips.add(clip('a', 'two'));
    await stores.clips.update(clip('a', 'one', { status: 'saved' })); // a recheck is still due

    expect(await stores.clips.cancel('one', 'not_subscribed')).toBe(true);
    expect(await stores.clips.cancel('two', 'not_subscribed')).toBe(true);
    expect(await stores.clips.cancel('two', 'not_authorized')).toBe(false);

    const first = await stores.clips.get('one');
    expect(first).toEqual(clip('a', 'one', { status: 'saved', nextAttemptAt: undefined }));
    const second = await stores.clips.get('two');
    expect(second).toMatchObject({ status: 'not_saved', reason: 'not_subscribed' });
    expect(second).not.toHaveProperty('nextAttemptAt');
    expect(await stores.clips.listDue(NOW + DAY)).toEqual([]);
  });
});

describe('rate limits', () => {
  it('stay on for a busy key while many others come and go', () => {
    const allow = createRateLimit(2, HOUR);
    expect(allow.reached('busy', NOW)).toBe(false);
    allow('busy', NOW);
    allow('busy', NOW);
    for (let i = 0; i < 15_000; i++) allow(`other-${i}`, NOW + 1);
    expect(allow('busy', NOW + 2)).toBe(false);
    expect(allow.reached('busy', NOW + 2)).toBe(true);
    expect(allow('busy', NOW + HOUR)).toBe(true);
  });

  it('remember a limited number of keys, the latest ones', () => {
    const allow = createRateLimit(1, HOUR);
    for (let i = 0; i <= 20_000; i++) allow(`key-${i}`, NOW);
    expect(allow.reached('key-0', NOW)).toBe(false);
    expect(allow.reached('key-1', NOW)).toBe(true);
    expect(allow.reached('key-20000', NOW)).toBe(true);
  });
});

describe('answers about a subscription', () => {
  const paid = (deviceId: string): RingSubscription[] => [
    { status: 'active', deviceIds: [deviceId], locationIds: [], expiresAt: Date.now() + DAY },
  ];

  /** Ring answers each question only when the test says so. */
  async function asked() {
    const context = setup();
    await link(context, alice);
    const answers: ((subscriptions: RingSubscription[]) => void)[] = [];
    const billing = createRingBilling({
      store: context.stores.billing,
      client: {
        getSubscriptions: () => new Promise((resolve) => answers.push(resolve)),
      } as unknown as RingClient,
      connections: {
        withAuth: (_id: string, use: (auth: object) => unknown) => use({}),
        onRemoval: () => {},
      } as unknown as RingConnections,
    });
    const covered = async () =>
      (await context.stores.billing.get(alice.accountId))?.coverage.flatMap(
        ({ deviceIds, expiresAt }) => (expiresAt > Date.now() ? deviceIds : []),
      );
    return { billing, answers, covered };
  }

  it('do not undo a newer answer when they arrive in the wrong order', async () => {
    const { billing, answers, covered } = await asked();
    const first = billing.reconcile(alice.accountId);
    const second = billing.onSubscriptionEvent(alice.accountId, 'subscription_activated', ['porch']);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(paid('porch'));
    await second;
    answers[0]!([]); // from before the payment
    await first;
    expect(await covered()).toEqual(['porch']);
  });

  it('do not bring back what Ring cancelled after the question', async () => {
    const { billing, answers, covered } = await asked();
    const before = billing.reconcile(alice.accountId);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(paid('porch'));
    await before;
    expect(await covered()).toEqual(['porch']);

    const stale = billing.reconcile(alice.accountId);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    const cancelled = billing.onSubscriptionEvent(alice.accountId, 'subscription_deactivated', ['porch']);
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[1]!(paid('porch'));
    await stale;
    expect(await covered()).toEqual([]);
    answers[2]!([]);
    await cancelled;
    expect(await covered()).toEqual([]);
  });
});

describe('Ring event history', () => {
  async function waiting(eventTime: number) {
    const context = setup();
    await link(context, alice);
    context.fake.setDevices(alice.accountId, [{ id: 'porch', name: 'Porch' }]);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'] }]);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'porch', timestamp: eventTime },
      }),
    ).expect(200);
    await context.queue.idle();
    const saved: string[] = [];
    const backup = createBackup({
      ...context,
      logger: silentLogger,
      now: () => eventTime + 2 * HOUR,
      destination: {
        ready: () => Promise.resolve(true),
        save: (_id, file) => Promise.resolve(String(saved.push(file.key))),
        remove: () => Promise.resolve(),
      },
    });
    const pages = () => context.fake.calls('GET', '/v1/history/devices/porch/events');
    return { ...context, backup, saved, pages };
  }
  /** Newest first, a minute apart, ending with the one at `eventTime`. */
  const history = (eventTime: number, newer: number) =>
    Array.from({ length: newer + 1 }, (_, i) => {
      const start = eventTime + (newer - i) * MINUTE;
      return { id: `ev-${newer - i}`, type: 'motion' as const, start, end: start + 10_000, preroll: 0 };
    });

  it('is read further back for a clip that waited while the camera was busy', async () => {
    const eventTime = Date.now() + 1000;
    const context = await waiting(eventTime);
    context.fake.setEvents('porch', history(eventTime, 60));
    context.fake.setEventsPerPage(25);
    await context.backup.runDue();

    expect(context.saved).toHaveLength(1);
    const [record] = await context.stores.clips.listByAccount(alice.accountId);
    expect(record).toMatchObject({ status: 'saved', eventId: 'ev-0' });
    const [first, second, third] = context.pages().slice(0, 3).map(({ url }) => new URL(url).searchParams);
    expect(first!.get('page[key]')).toBeNull();
    expect(second!.get('page[key]')).toMatch(/^\d{4}-.*\+00:00$/);
    expect(third!.get('event_types')).toBe('motion');
  });

  it('is not read forever', async () => {
    const eventTime = Date.now() + 1000;
    const context = await waiting(eventTime);
    context.fake.setEvents('porch', history(eventTime, 60));
    context.fake.setEventsPerPage(1);
    await context.backup.runDue();
    expect(context.saved).toHaveLength(0);
    expect(context.pages()).toHaveLength(10);
  });

  it('ends at an empty page, even one that names a next page', async () => {
    let requests = 0;
    const client = createRingClient({
      clientId: 'client',
      clientSecret: 'secret',
      tokenUrl: 'https://oauth.ring.test/oauth/token',
      apiBaseUrl: 'https://api.ring.test',
      http: () => {
        requests += 1;
        return Promise.resolve(
          Response.json({ data: [], links: { next: `https://elsewhere.test/?page[key]=${requests}` } }),
        );
      },
    });
    const auth = { accessToken: 'token', hardwareId: 'h' };
    expect(await client.listEvents(auth, 'porch', 'motion', () => true)).toEqual([]);
    expect(requests).toBe(1);
  });
});

describe('when Ring asks for fewer requests', () => {
  const get = (accessToken?: string) => ({
    operation: 'device list',
    method: 'GET' as const,
    url: 'https://api.ring.test/v1/devices',
    hardwareId: 'h',
    accessToken,
  });

  function limited(retryAfter: string) {
    let clock = NOW;
    let sent = 0;
    const waits: number[] = [];
    const http = createRingHttp({
      userAgent: 'Everkeep/0.1',
      random: () => 0,
      now: () => clock,
      sleep: (ms) => {
        waits.push(ms);
        clock += ms;
        return Promise.resolve();
      },
      fetch: (() => {
        sent += 1;
        return Promise.resolve(
          sent === 1
            ? new Response(null, { status: 429, headers: { 'Retry-After': retryAfter } })
            : Response.json({}),
        );
      }) as typeof fetch,
    });
    return { http, waits, sent: () => sent, pass: (ms: number) => (clock += ms) };
  }

  it('holds the requests of every account until then', async () => {
    const ring = limited('120');
    expect((await ring.http(get('alice'))).status).toBe(429);
    ring.pass(30 * SECOND);
    const held = await ring.http(get('bob'));
    expect(held.status).toBe(429);
    expect(held.headers.get('Retry-After')).toBe('90');
    expect(ring.sent()).toBe(1);

    expect((await ring.http(get())).status).toBe(200); // a token, from another server
    expect(ring.sent()).toBe(2);
    ring.pass(85 * SECOND);
    expect((await ring.http(get('bob'))).status).toBe(200); // the last seconds are waited out
    expect(ring.waits).toEqual([5 * SECOND]);
  });
});

describe('a burst of webhooks', () => {
  it('runs a few at a time, and all of them without another start', async () => {
    const stores = opened();
    let running = 0;
    let most = 0;
    const done = new Set<string>();
    const queue = createQueue<string>({
      inbox: stores.inbox,
      logger: silentLogger,
      handle: async (job) => {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setImmediate(resolve));
        running -= 1;
        expect(done.has(job)).toBe(false);
        done.add(job);
      },
    });
    await Promise.all(Array.from({ length: 200 }, (_, i) => queue.add(`r${i}`, `job-${i}`)));
    await queue.idle();
    expect(done.size).toBe(200);
    expect(most).toBe(16);
    expect(await stores.inbox.due(Date.now(), 10)).toEqual([]);
  });

  it('is finished after a crash, whatever its size', async () => {
    const stores = opened();
    for (let i = 0; i < 150; i++) await stores.inbox.add(`r${i}`, JSON.stringify(i), Date.now());
    const done: number[] = [];
    const queue = createQueue<number>({
      inbox: stores.inbox,
      logger: silentLogger,
      handle: (job) => Promise.resolve(void done.push(job)),
    });
    await queue.resume();
    await queue.idle();
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 150 }, (_, i) => i));
  });
});

describe('the backup worker', () => {
  it('goes on to the next clip when one cannot be handled', async () => {
    const context = setup();
    await link(context, alice);
    const eventTime = Date.now() + 1000;
    await context.stores.clips.add(clip(alice.accountId, 'bad', { eventTime, nextAttemptAt: 1 }));
    await context.stores.clips.add(clip(alice.accountId, 'good', { eventTime: eventTime + 1, nextAttemptAt: 1 }));
    const errors: string[] = [];
    const logger: Logger = { ...silentLogger, error: (message) => void errors.push(message) };
    const { clips } = context.stores;
    const backup = createBackup({
      ...context,
      logger,
      stores: {
        ...context.stores,
        clips: {
          ...clips,
          update: (record) =>
            record.id === 'bad' ? Promise.reject(new Error('disk')) : clips.update(record),
        },
      },
      destination: {
        ready: () => Promise.resolve(true),
        save: () => Promise.resolve('file'),
        remove: () => Promise.resolve(),
      },
    });
    await backup.runDue();
    expect(errors).toEqual(['backup record not handled']);
    expect((await clips.get('bad'))?.nextAttemptAt).toBe(1); // still due
    expect((await clips.get('good'))?.nextAttemptAt).not.toBe(1);
  });
});
