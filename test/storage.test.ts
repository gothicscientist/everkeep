import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDatabasePath } from '../src/config.js';
import { createTokenCipher } from '../src/crypto.js';
import { silentLogger } from '../src/log.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import type { RingConnection } from '../src/store/types.js';
import { createQueue } from '../src/webhooks/queue.js';
import { link, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const HOUR = 60 * 60_000;

const open: SqliteStores[] = [];
const folders: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const stores of open.splice(0)) {
    try {
      stores.close();
    } catch {
      // the test already closed it
    }
  }
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function databaseFile(): string {
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-'));
  folders.push(folder);
  return join(folder, 'data', 'everkeep.db');
}

function opened(path = ':memory:'): SqliteStores {
  const stores = openSqliteStores(path);
  open.push(stores);
  return stores;
}

const connection: RingConnection = {
  accountId: 'a',
  userId: 'u',
  sealedTokens: 'sealed',
  hardwareId: 'h',
  status: 'active',
  linkedAt: 1,
  refreshedAt: 1,
  version: 1,
};

describe('stores', () => {
  it('refuses a stale token write', async () => {
    const { connections } = opened();
    await connections.put(connection);
    expect(await connections.replace({ ...connection, version: 2 }, 1)).toBe(true);
    expect(await connections.replace({ ...connection, version: 2 }, 1)).toBe(false);
    expect(await connections.listByUser('u')).toEqual([{ ...connection, version: 2 }]);
  });

  it('keeps one user per email, whatever its spelling', async () => {
    const { users } = opened();
    const first = await users.findOrCreateByEmail('Alice@Example.com ');
    expect(await users.findOrCreateByEmail('alice@example.com')).toEqual(first);
    await users.setTimeZone(first.id, 'America/Chicago');
    expect((await users.findById(first.id))?.timeZone).toBe('America/Chicago');
  });

  it('lets one request at a time claim a pending link', async () => {
    const { pendingLinks } = opened();
    await pendingLinks.put({ accountId: 'a', sealedTokens: 's', hardwareId: 'h', createdAt: 0 });
    expect(await pendingLinks.lock('a', 1000, 500)).toBe(true);
    expect(await pendingLinks.lock('a', 1200, 500)).toBe(false);
    expect(await pendingLinks.lock('a', 1500, 500)).toBe(true);
    await pendingLinks.unlock('a');
    await pendingLinks.markVerified('a');
    expect(await pendingLinks.list()).toEqual([
      { accountId: 'a', sealedTokens: 's', hardwareId: 'h', createdAt: 0, verified: true },
    ]);
    expect(await pendingLinks.lock('missing', 0, 500)).toBe(false);
  });

  it('forgets a finished webhook id only after Ring can no longer replay it', async () => {
    const { inbox } = opened();
    expect(await inbox.add('r', '{}', 0)).toBe(true);
    await inbox.finish('r');
    expect(await inbox.add('r', '{}', 72 * HOUR)).toBe(false);
    expect(await inbox.due(72 * HOUR, 10)).toEqual([]);
    expect(await inbox.add('r', '{}', 97 * HOUR)).toBe(true);
  });
});

describe('queue', () => {
  function failing(mustFinish: boolean) {
    const { inbox } = opened();
    const clock = { now: 0 };
    let calls = 0;
    const queue = createQueue<string>({
      inbox,
      logger: silentLogger,
      now: () => clock.now,
      mustFinish: () => mustFinish,
      handle: async () => {
        calls += 1;
        throw new Error('down');
      },
    });
    const later = async (ms: number) => {
      clock.now += ms;
      await queue.resume();
      await queue.idle();
    };
    return { queue, later, calls: () => calls };
  }

  it('retries later, then drops ordinary work after a day', async () => {
    const { queue, later, calls } = failing(false);
    await queue.add('r', 'job');
    await queue.idle();
    await later(1000); // not due yet
    expect(calls()).toBe(1);
    await later(1000);
    expect(calls()).toBe(2);
    await later(25 * HOUR);
    await later(25 * HOUR);
    expect(calls()).toBe(3);
  });

  it('never drops work that must finish', async () => {
    const { queue, later, calls } = failing(true);
    await queue.add('r', 'job');
    await queue.idle();
    await later(25 * HOUR);
    await later(25 * HOUR);
    expect(calls()).toBe(3);
  });
});

describe('after a restart', () => {
  it('is still linked, still signed in, and finishes work that had failed', async () => {
    const path = databaseFile();
    const before = setup({
      stores: opened(path),
      onDeviceEvent: async () => {
        throw new Error('stopped before the work was done');
      },
    });
    const linked = await link(before, alice);
    const cookie = linked.headers['set-cookie']![0]!.split(';')[0]!;
    const body = ringPayload({
      accountId: alice.accountId,
      type: 'motion_detected',
      requestId: 'once',
      attributes: { source: 'device-1', timestamp: Date.now() },
    });
    await deliver(before.app, body).expect(200);
    await before.queue.idle();
    before.stores.close();

    // A minute later, so the retry is due. Set first: services keep the clock they start with.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    const events: string[] = [];
    const after = setup({
      stores: opened(path),
      encryptionKey: before.encryptionKey,
      fake: before.fake,
      google: before.google,
      onDeviceEvent: async (event) => void events.push(event.source),
    });
    await after.queue.resume();
    await after.queue.idle();
    expect(events).toEqual(['device-1']);

    // Ring redelivering it adds nothing.
    await deliver(after.app, body).expect(200);
    await after.queue.idle();
    expect(events).toHaveLength(1);

    await request(after.app).get('/ring/linked').set('Cookie', cookie).expect(200);
    await expect(after.connections.authFor(alice.accountId)).resolves.toBeDefined();
  });

  it('refuses a different encryption key', () => {
    const path = databaseFile();
    const cipher = createTokenCipher(randomBytes(32));
    const first = opened(path);
    first.checkKey(cipher);
    first.close();

    const second = opened(path);
    expect(() => second.checkKey(cipher)).not.toThrow();
    expect(() => second.checkKey(createTokenCipher(randomBytes(32)))).toThrow(
      'TOKEN_ENCRYPTION_KEY',
    );
  });
});

describe('deletion', () => {
  it('leaves no trace of a removed customer in the database files', async () => {
    const path = databaseFile();
    const context = setup({ stores: opened(path) });
    await link(context, alice);
    await deliver(
      context.app,
      ringPayload({ accountId: alice.accountId, type: 'app_integration_removed' }),
    ).expect(200);
    await context.queue.idle();
    context.stores.checkpoint();

    const folder = join(path, '..');
    const bytes = readdirSync(folder)
      .map((name) => readFileSync(join(folder, name)).toString('latin1'))
      .join('');
    expect(bytes).not.toContain(alice.email);
    expect(bytes).not.toContain(alice.accountId);
  });
});

describe('database setting', () => {
  it('must name a file in production', () => {
    expect(loadDatabasePath({})).toBe(':memory:');
    expect(loadDatabasePath({ DATABASE_PATH: 'data/e.db' })).toBe('data/e.db');
    expect(() => loadDatabasePath({ NODE_ENV: 'production' })).toThrow('DATABASE_PATH');
    expect(() =>
      loadDatabasePath({ NODE_ENV: 'production', DATABASE_PATH: ':memory:' }),
    ).toThrow('DATABASE_PATH');
  });
});
