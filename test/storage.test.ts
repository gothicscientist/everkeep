import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDatabasePath } from '../src/config.js';
import { createTokenCipher } from '../src/crypto.js';
import { silentLogger } from '../src/log.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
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

/** Links Ring account "a", as the link form does. */
async function linkedStores(email = 'alice@example.com', stores = opened(), at = 1) {
  const pending = {
    accountId: 'a',
    sealedTokens: `sealed-${at}`,
    hardwareId: 'h',
    createdAt: at,
    grantedAt: at,
  };
  await stores.pendingLinks.put(pending);
  const user = (await stores.link(pending, email, at, at))!;
  return { stores, user, pending, connection: (await stores.connections.get('a'))! };
}

describe('stores', () => {
  it('refuses a stale token write', async () => {
    const { stores, connection } = await linkedStores();
    const { connections } = stores;
    expect(await connections.replace({ ...connection, version: 2 }, 1)).toBe(true);
    expect(await connections.replace({ ...connection, version: 2 }, 1)).toBe(false);
    expect(await connections.listByUser(connection.userId)).toEqual([
      { ...connection, version: 2 },
    ]);
  });

  it('keeps one user per email, whatever its spelling', async () => {
    const { stores, user: first } = await linkedStores('Alice@Example.com ');
    const { users } = stores;
    expect((await linkedStores('alice@example.com', stores, 2)).user).toEqual(first);
    await users.setTimeZone(first.id, 'America/Chicago');
    expect((await users.findById(first.id))?.timeZone).toBe('America/Chicago');
  });

  it('forgets the old email when it changed at Ring', async () => {
    const { stores, user } = await linkedStores();
    await linkedStores('new@example.com', stores, 2);
    expect(await stores.users.findById(user.id)).toBeUndefined();
  });

  it('links nothing when the token was deleted or replaced meanwhile', async () => {
    const { pendingLinks, link, connections } = opened();
    const pending = {
      accountId: 'a',
      sealedTokens: 'old',
      hardwareId: 'h',
      createdAt: 0,
      grantedAt: 0,
    };
    expect(await link(pending, 'alice@example.com', 1, 1)).toBeUndefined();
    await pendingLinks.put({ ...pending, sealedTokens: 'new' });
    expect(await link(pending, 'alice@example.com', 1, 1)).toBeUndefined();
    expect(await connections.list()).toEqual([]);
    expect(await pendingLinks.list()).toHaveLength(1);
  });

  it('never accepts a token write from before an account was deleted', async () => {
    const { stores, connection } = await linkedStores();
    await stores.erase('a', 5);
    const again = await linkedStores('alice@example.com', stores, 10);
    expect(await stores.connections.replace(connection, connection.version)).toBe(false);
    expect(await stores.connections.get('a')).toEqual(again.connection);
  });

  it('lets one request at a time claim a pending link', async () => {
    const { pendingLinks } = opened();
    const pending = {
      accountId: 'a',
      sealedTokens: 's',
      hardwareId: 'h',
      createdAt: 0,
      grantedAt: 0,
    };
    await pendingLinks.put(pending);
    expect(await pendingLinks.lock('a', 1000, 500)).toBe(true);
    expect(await pendingLinks.lock('a', 1200, 500)).toBe(false);
    expect(await pendingLinks.lock('a', 1500, 500)).toBe(true);
    await pendingLinks.unlock('a');
    await pendingLinks.markVerified('a');
    expect(await pendingLinks.list()).toEqual([{ ...pending, verified: true }]);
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

  it('upgrades a database from the version before the tour, and keeps what is in it', async () => {
    const path = databaseFile();
    const { stores, user } = await linkedStores(undefined, opened(path));
    await stores.alerts.setPrefs(user.id, { offlineEvery: 'week' }, 1);
    stores.close();
    // Undo what came after that version. It had 8 steps, the last one for `offline_every`,
    // so a new step may only be added at the end. A later step is undone here too.
    const db = new DatabaseSync(path);
    db.exec(`
      DROP TABLE history_positions;
      DROP INDEX incident_clips_clip;
      ALTER TABLE users DROP COLUMN tour_seen;
      ALTER TABLE users DROP COLUMN save_sound;
      ALTER TABLE users DROP COLUMN keep_months;
      DROP TABLE removals;
      DROP TRIGGER cloud_clip_gone;
      DROP TRIGGER cloud_clip_saved;
      DROP TRIGGER cloud_manual_saved;
      DROP TRIGGER cloud_clip_changed;
      DROP TRIGGER cloud_manual_gone;
      DROP TABLE cloud;
      DROP TABLE cloud_uploads;
      DROP TABLE cloud_usage;
      DROP TABLE cloud_deletions;
      PRAGMA user_version = 8;`);
    db.close();

    const upgraded = opened(path);
    expect(await upgraded.users.findById(user.id)).toEqual({
      ...user,
      tourSeen: false,
      saveSound: false, // they linked while every clip was silent, so it stays that way until they choose
    });
    expect((await upgraded.users.findById(user.id))!.keepMonths).toBeUndefined(); // Forever
    expect((await upgraded.alerts.getPrefs(user.id)).offlineEvery).toBe('week');
    await upgraded.users.setTourSeen(user.id);
    await upgraded.users.setSaveSound(user.id, true);
    expect(await upgraded.users.findById(user.id)).toMatchObject({ tourSeen: true, saveSound: true });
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
    expect(() => loadDatabasePath({ NODE_ENV: 'production', DATABASE_PATH: ':memory:' })).toThrow(
      'DATABASE_PATH',
    );
  });
});
