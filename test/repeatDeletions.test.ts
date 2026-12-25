import { randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeletionMark } from '../src/crypto.js';
import { silentLogger } from '../src/log.js';
import { createDatabaseBackup, restoreDatabase } from '../src/ops/databaseBackup.js';
import { createDeletionRecords, readDeletionRecords } from '../src/ops/deletionRecords.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import { link, setup } from './helpers/setup.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const cabin = { accountId: 'ava1.ring.account.cabin', email: alice.email };
const bob = { accountId: 'ava1.ring.account.bob', email: 'bob@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const key = randomBytes(32);
let root: string;
let databasePath: string;
let folder: string;
const open: SqliteStores[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  root = mkdtempSync(join(tmpdir(), 'everkeep-repeat-'));
  databasePath = join(root, 'everkeep.db');
  folder = join(root, 'backups');
});
afterEach(() => {
  vi.useRealTimers();
  closeAll();
  rmSync(root, { recursive: true, force: true });
});

function closeAll() {
  for (const stores of open.splice(0)) stores.close();
}
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

function opened(path = databasePath): SqliteStores {
  const stores = openSqliteStores(path, { deletionMark: createDeletionMark(key) });
  open.push(stores);
  return stores;
}

/** A server on the database file, with backups and deletion records. */
function server(upload?: (name: string, path: string) => Promise<void>) {
  const context = setup({ stores: opened(), encryptionKey: key.toString('base64') });
  context.stores.checkKey(context.cipher);
  const shared = { folder, upload, logger: silentLogger };
  return {
    ...context,
    backUp: () => createDatabaseBackup({ ...shared, databasePath, key }).run(),
    backupPass: () => createDatabaseBackup({ ...shared, databasePath, key }).runIfDue(),
    records: createDeletionRecords({ ...shared, stores: context.stores }),
    userOf: async (accountId: string) => (await context.stores.connections.get(accountId))!.userId,
  };
}

const restore = (file: string, options = {}) => {
  closeAll();
  return restoreDatabase({ file, databasePath, key, folder, replace: true, ...options });
};
const linked = async (stores: SqliteStores) =>
  (await stores.connections.list()).map(({ accountId }) => accountId).sort();
const recordFiles = () => readdirSync(folder).filter((name) => name.startsWith('deletion-'));

function rows(table: string, path = databasePath) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}

describe('a restore', () => {
  it('erases again every account the customer deleted after the backup, and no other', async () => {
    const app = server();
    await link(app, alice);
    await link(app, cabin, 'code-2');
    await link(app, bob, 'code-3');
    const userId = await app.userOf(alice.accountId);
    const file = await app.backUp();
    later(MINUTE);
    await app.stores.eraseCustomer(userId, Date.now());
    await app.records.run();
    expect(app.stores.unsentDeletions()).toEqual([]);

    // The records do not say whose accounts they were.
    expect(recordFiles()).toHaveLength(2);
    for (const name of recordFiles()) {
      const text = name + readFileSync(join(folder, name), 'utf8');
      for (const secret of [alice.accountId, cabin.accountId, userId, alice.email]) {
        expect(text).not.toContain(secret);
      }
    }

    expect(await restore(file)).toMatchObject({ records: 2, repeated: 2 });
    const bytes = readFileSync(databasePath).toString('latin1');
    for (const secret of [alice.accountId, cabin.accountId, userId, alice.email]) {
      expect(bytes).not.toContain(secret);
    }
    expect(await linked(opened())).toEqual([bob.accountId]);
    expect(rows('deletions')).toEqual([{ deleted_at: NOW + MINUTE, source: 'customer' }]);

    // Doing it twice changes nothing.
    expect(await restore(file)).toMatchObject({ records: 2, repeated: 2 });
    expect(await linked(opened())).toEqual([bob.accountId]);
  });

  it('repeats a removal at Ring', async () => {
    const app = server();
    await link(app, alice);
    const file = await app.backUp();
    later(5 * MINUTE);
    await app.stores.erase(alice.accountId, Date.now(), Date.now() - 1000);
    await app.stores.erase(alice.accountId, Date.now()); // Ring says it again
    await app.records.run();
    expect(recordFiles()).toHaveLength(1);

    expect(await restore(file)).toMatchObject({ repeated: 1 });
    expect(await linked(opened())).toEqual([]);
    expect(rows('users')).toEqual([]);
  });

  it('knows a deletion that was not stored beside the backups yet', async () => {
    const app = server();
    await link(app, alice);
    const file = await app.backUp();
    later(MINUTE);
    await app.stores.eraseCustomer(await app.userOf(alice.accountId), Date.now());

    expect(await restore(file)).toMatchObject({ records: 1, repeated: 1 });
    const after = server();
    expect(await linked(after.stores)).toEqual([]);
    // And the next restore will know it too.
    await after.records.run();
    expect(recordFiles()).toHaveLength(1);
  });

  it('keeps a customer who came back after deleting, if the backup has the new link', async () => {
    const app = server();
    await link(app, alice);
    const early = await app.backUp();
    later(MINUTE);
    await app.stores.eraseCustomer(await app.userOf(alice.accountId), Date.now());
    await app.records.run();
    later(MINUTE);
    await link(app, alice, 'code-2');
    const late = await app.backUp();

    expect(await restore(late)).toMatchObject({ records: 1, repeated: 0 });
    expect(await linked(opened())).toEqual([alice.accountId]);
    later(MINUTE); // the replaced database needs another name
    expect(await restore(early)).toMatchObject({ records: 1, repeated: 1 });
    expect(await linked(opened())).toEqual([]);
  });

  it('keeps what belongs to a new link when Ring reported the old removal late', async () => {
    const app = server();
    await link(app, alice);
    later(MINUTE);
    const removedAt = Date.now();
    later(MINUTE);
    await link(app, alice, 'code-2');
    const linkedAt = Date.now();
    const early = await app.backUp();
    later(MINUTE);
    // Something of the first link has to be there for the removal to erase.
    const db = new DatabaseSync(databasePath);
    db.prepare('INSERT INTO billing (account_id, data) VALUES (?, ?)').run(alice.accountId, '{}');
    db.close();
    await app.stores.erase(alice.accountId, Date.now(), removedAt);
    await app.records.run();
    expect(recordFiles()).toHaveLength(1);
    const fresh = { accountId: alice.accountId, checkedAt: Date.now() };
    await app.stores.billing.put(fresh as never);
    later(MINUTE);
    const late = await app.backUp();

    await restore(late);
    const stores = opened();
    expect(await stores.connections.get(alice.accountId)).toMatchObject({ linkedAt });
    expect(await stores.billing.get(alice.accountId)).toEqual(fresh);
    later(MINUTE);
    await restore(early);
    expect(await linked(opened())).toEqual([alice.accountId]);
  });

  it('works on a new machine with what was sent off the old one', async () => {
    const bucket = join(root, 'bucket');
    const app = server(async (name, path) => cpSync(path, join(bucket, name)));
    await link(app, alice);
    const file = await app.backUp();
    await app.stores.eraseCustomer(await app.userOf(alice.accountId), Date.now());
    await app.records.run();

    const elsewhere = join(root, 'new-machine', 'everkeep.db');
    const name = file.slice(folder.length + 1);
    const options = { databasePath: elsewhere, folder: bucket, replace: false };
    expect(await restore(join(bucket, name), options)).toEqual({ records: 1, repeated: 1 });
    expect(await linked(opened(elsewhere))).toEqual([]);
  });

  it('refuses a damaged record, and changes nothing', async () => {
    const app = server();
    await link(app, alice);
    const file = await app.backUp();
    await app.stores.eraseCustomer(await app.userOf(alice.accountId), Date.now());
    await app.records.run();
    const [name] = recordFiles();
    for (const text of ['', '{"mark":"', '{"mark":"abc","at":1,"source":"ring"}', 'null']) {
      writeFileSync(join(folder, name!), text);
      await expect(restore(file)).rejects.toThrow(`${name} is damaged`);
    }
    expect(readdirSync(root).sort()).toEqual(['backups', 'everkeep.db']);
    expect(await linked(opened())).toEqual([]);
  });
});

describe('deletion records', () => {
  it('are sent again until they have left the machine, and go with the backups', async () => {
    let down = true;
    const sent: string[] = [];
    const app = server(async (name) => {
      if (down) throw new Error('AWS S3 answered 503');
      sent.push(name);
    });
    await link(app, alice);
    await app.stores.eraseCustomer(await app.userOf(alice.accountId), Date.now());
    await expect(app.records.run()).rejects.toThrow('503');
    expect(await readDeletionRecords(folder)).toHaveLength(1); // on this machine at least
    expect(app.stores.unsentDeletions()).toHaveLength(1);

    down = false;
    await app.records.run();
    await app.records.run();
    expect(sent).toEqual(recordFiles());
    expect(sent).toHaveLength(1);
    expect(app.stores.unsentDeletions()).toEqual([]);

    later(13 * DAY - MINUTE);
    await app.backupPass();
    expect(recordFiles()).toHaveLength(1);
    later(MINUTE);
    await app.backupPass();
    expect(recordFiles()).toEqual([]);
  });

  it('are dropped once no backup can need them', async () => {
    const app = server();
    await link(app, alice);
    await app.stores.eraseCustomer(await app.userOf(alice.accountId), Date.now());
    later(13 * DAY);
    await app.records.run();
    expect(app.stores.unsentDeletions()).toEqual([]);
    expect(await readDeletionRecords(folder)).toEqual([]);
  });
});
