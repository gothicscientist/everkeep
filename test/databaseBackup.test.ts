import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { silentLogger } from '../src/log.js';
import { decryptFile } from '../src/ops/backupFile.js';
import {
  createDatabaseBackup,
  restoreDatabase,
  verifyBackup,
} from '../src/ops/databaseBackup.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import { link, setup } from './helpers/setup.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const bob = { accountId: 'account-bob', email: 'bob@example.com' };
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

let root: string;
let databasePath: string;
let folder: string;
const open: SqliteStores[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'everkeep-'));
  databasePath = join(root, 'everkeep.db');
  folder = join(root, 'backups');
});
afterEach(() => {
  for (const stores of open.splice(0)) {
    try {
      stores.close();
    } catch {
      // the test already closed it
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function opened(path = databasePath): SqliteStores {
  const stores = openSqliteStores(path);
  open.push(stores);
  return stores;
}

/** A running server with Alice linked. */
async function running() {
  const context = setup({ stores: opened() });
  context.stores.checkKey(context.cipher);
  const response = await link(context, alice);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  const key = Buffer.from(context.encryptionKey, 'base64');
  return { ...context, cookie, key };
}

const files = () => readdirSync(folder).sort();

describe('restore drill', () => {
  it('brings back every link and sign-in on a new machine', async () => {
    const server = await running();
    const backup = createDatabaseBackup({ databasePath, folder, key: server.key, logger: silentLogger });
    const file = await backup.run(); // while the server is running
    await verifyBackup(file, server.key);

    // The copy gives nothing away without the key, and no plain copy stays behind.
    const sealed = readFileSync(file).toString('latin1');
    expect(sealed).not.toContain(alice.email);
    expect(sealed).not.toContain('SQLite format');
    expect(files()).toHaveLength(1);

    server.stores.close();
    const elsewhere = join(root, 'new-machine', 'everkeep.db');
    expect(
      await restoreDatabase({ file, databasePath: elsewhere, key: server.key, folder }),
    ).toEqual({ records: 0, repeated: 0 });

    const after = setup({
      stores: opened(elsewhere),
      encryptionKey: server.encryptionKey,
      fake: server.fake,
    });
    after.stores.checkKey(after.cipher);
    const page = await request(after.app)
      .get('/ring/linked')
      .set('Cookie', server.cookie)
      .expect(200);
    expect(page.text).toContain(alice.email);
    await expect(after.connections.authFor(alice.accountId)).resolves.toBeDefined();
  });

  it('refuses a damaged file, another key, and anything else, and changes nothing', async () => {
    const server = await running();
    const { key } = server;
    const backup = createDatabaseBackup({ databasePath, folder, key, logger: silentLogger });
    const file = await backup.run();
    server.stores.close();
    const before = readFileSync(databasePath);
    const whole = readFileSync(file);

    const refused = async (bytes: Buffer, message: string, withKey = key) => {
      const bad = join(root, 'bad.enc');
      writeFileSync(bad, bytes);
      await expect(verifyBackup(bad, withKey)).rejects.toThrow(message);
      await expect(
        restoreDatabase({ file: bad, databasePath, key: withKey, folder, replace: true }),
      ).rejects.toThrow(message);
    };
    for (const at of [30, 1000, whole.length - 1]) {
      const damaged = Buffer.from(whole);
      damaged[at]! ^= 1;
      await refused(damaged, 'damaged');
    }
    await refused(whole.subarray(0, -100), 'damaged');
    await refused(whole, 'another key', randomBytes(32));
    await refused(Buffer.from('hello'), 'not an Everkeep database backup');
    await refused(Buffer.alloc(0), 'not an Everkeep database backup');

    expect(readFileSync(databasePath).equals(before)).toBe(true);
    expect(readdirSync(root).sort()).toEqual(['backups', 'bad.enc', 'everkeep.db']);
  });

  it('never overwrites a database that is there or in use', async () => {
    const server = await running();
    const { key } = server;
    const backup = createDatabaseBackup({ databasePath, folder, key, logger: silentLogger });
    const file = await backup.run();
    await link(server, bob, 'code-2');

    const restore = (replace: boolean) =>
      restoreDatabase({ file, databasePath, key, folder, replace, now: () => Date.parse('2026-12-25T20:00:00Z') });
    await expect(restore(false)).rejects.toThrow('--replace');
    await expect(restore(true)).rejects.toThrow('Stop the server first');
    expect(await server.stores.connections.list()).toHaveLength(2);

    server.stores.close();
    const { old } = await restore(true);
    expect(old).toBe(`${databasePath}.replaced-20261225T200000Z`);
    expect(await opened().connections.list()).toMatchObject([{ accountId: alice.accountId }]);
    expect(await opened(old).connections.list()).toHaveLength(2);
  });

  it('replaces a database that cannot be read any more', async () => {
    const server = await running();
    const backup = createDatabaseBackup({ databasePath, folder, key: server.key, logger: silentLogger });
    const file = await backup.run();
    server.stores.close();
    writeFileSync(databasePath, 'not a database at all, after a bad disk');
    writeFileSync(`${databasePath}-wal`, 'leftover');

    await restoreDatabase({ file, databasePath, key: server.key, folder, replace: true });
    expect(await opened().connections.list()).toHaveLength(1);
  });
});

describe('database backups', () => {
  it('are made every 6 hours and gone within 14 days', async () => {
    const { key } = await running();
    let clock = Date.parse('2026-12-25T20:00:00Z');
    const now = () => clock;
    const backup = createDatabaseBackup({ databasePath, folder, key, logger: silentLogger, now });
    await backup.runIfDue();
    expect(files()).toEqual(['everkeep-20261225T200000Z.db.enc']);
    clock += 5 * HOUR;
    await backup.runIfDue();
    expect(files()).toHaveLength(1);
    clock += HOUR;
    await backup.runIfDue();
    expect(files()).toHaveLength(2);

    // A restore keeps the old database for as long, and other files are left alone.
    writeFileSync(`${databasePath}.replaced-20261225T200000Z`, '');
    writeFileSync(`${databasePath}.replaced-20261225T200000Z-wal`, '');
    writeFileSync(join(folder, 'everkeep-20261226T020000Z.db.enc.copy'), 'after a crash');
    writeFileSync(join(folder, 'notes.txt'), '');
    clock += 13 * DAY;
    await backup.runIfDue();
    expect(files()).toEqual(['everkeep-20270108T020000Z.db.enc', 'notes.txt']);
    expect(readdirSync(root).filter((name) => name.includes('replaced'))).toEqual([]);
    expect(existsSync(databasePath)).toBe(true);
  });

  it('sends the copy again when it could not leave the machine', async () => {
    const { key } = await running();
    let clock = Date.parse('2026-12-25T20:00:00Z');
    let down = true;
    const sent: string[] = [];
    const backup = createDatabaseBackup({
      databasePath,
      folder,
      key,
      logger: silentLogger,
      now: () => clock,
      upload: async (name) => {
        if (down) throw new Error('AWS S3 answered 503');
        sent.push(name);
      },
    });
    await expect(backup.runIfDue()).rejects.toThrow('503');
    clock += HOUR;
    down = false;
    await backup.runIfDue();
    await backup.runIfDue();
    expect(sent).toEqual(['everkeep-20261225T200000Z.db.enc']);
    expect(files()).toEqual(sent);
  });

  it('leaves no copy behind when the database cannot be copied', async () => {
    mkdirSync(folder);
    writeFileSync(databasePath, 'not a database');
    const backup = createDatabaseBackup({
      databasePath,
      folder,
      key: randomBytes(32),
      logger: silentLogger,
    });
    await expect(backup.run()).rejects.toThrow();
    expect(files()).toEqual([]);
  });

  it('removes unauthenticated output if decryptFile fails GCM verification', async () => {
    const server = await running();
    const { key } = server;
    const backup = createDatabaseBackup({ databasePath, folder, key, logger: silentLogger });
    const file = await backup.run();
    server.stores.close();

    const tampered = join(root, 'tampered.enc');
    const bytes = Buffer.from(readFileSync(file));
    bytes[bytes.length - 1]! ^= 0xff;
    writeFileSync(tampered, bytes);

    const out = join(root, 'unauthenticated.db');
    await expect(decryptFile(tampered, out, key)).rejects.toThrow('damaged');
    expect(existsSync(out)).toBe(false);
  });

  it('prunes stale crashed deletion .partial files while keeping fresh ones and valid records', async () => {
    const { key } = await running();
    const clock = Date.parse('2026-12-25T20:00:00Z');
    mkdirSync(folder, { recursive: true });

    const validRecord = 'deletion-20261225T190000Z-0123456789abcdef.json';
    const stalePartial = 'deletion-20261225T190000Z-0123456789abcdef.json.partial';
    const freshPartial = 'deletion-20261225T195900Z-fedcba9876543210.json.partial';
    writeFileSync(join(folder, validRecord), '{}');
    writeFileSync(join(folder, stalePartial), '{');
    writeFileSync(join(folder, freshPartial), '{');
    const staleDate = new Date(clock - 10 * 60_000);
    const freshDate = new Date(clock - 60_000);
    utimesSync(join(folder, stalePartial), staleDate, staleDate);
    utimesSync(join(folder, freshPartial), freshDate, freshDate);

    const backup = createDatabaseBackup({
      databasePath,
      folder,
      key,
      logger: silentLogger,
      now: () => clock,
    });
    await backup.run();

    expect(files()).toEqual([
      validRecord,
      freshPartial,
      'everkeep-20261225T200000Z.db.enc',
    ]);
  });
});
