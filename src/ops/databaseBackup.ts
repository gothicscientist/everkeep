/**
 * Encrypted database backups, and the way back.
 *
 * Deleted customer data must be gone from backups within 14 days, which is what the
 * privacy page promises. Copies are therefore pruned after 13, and nothing else
 * (disk snapshots, bucket versions) may keep the database for longer.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { createDeletionMark } from '../crypto.js';
import type { Logger } from '../log.js';
import { type DeletionRecord, openSqliteStores, readUnsentDeletions } from '../store/sqlite.js';
import { decryptFile, encryptFile } from './backupFile.js';
import { BACKUP_EVERY_MS, fromStamp, KEEP_MS, stamp } from './backupTimes.js';
import { readDeletionRecords } from './deletionRecords.js';

const BACKUP_NAME = /^everkeep-(\d{8}T\d{6})Z\.db\.enc$/;
/** Marker beside a backup that has not yet been uploaded off-machine. */
const PENDING_NAME = /^everkeep-(\d{8}T\d{6})Z\.db\.enc\.pending$/;

/** Written by deletionRecords.ts. As old as the backups that still need it. */
const DELETION_NAME = /^deletion-(\d{8}T\d{6})Z-[0-9a-f]{16}\.json$/;
const STALE_PARTIAL_MS = 5 * 60_000;

/** Writes a consistent copy of the database to a new file. */
export async function copyDatabase(databasePath: string, to: string): Promise<void> {
  const source = new DatabaseSync(databasePath, { readOnly: true });
  try {
    // One moment in time. Otherwise every write by the server starts the copy again,
    // and on a busy server it never ends.
    source.exec('BEGIN');
    source.prepare('SELECT count(*) FROM sqlite_schema').get();
    await backup(source, to);
  } finally {
    source.close();
  }
}

/** Plain JavaScript in a string, so it runs the same from the sources and from the build. */
const CHECK_DATABASE = `
  const { workerData } = require('node:worker_threads');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(workerData);
  try {
    db.exec('PRAGMA journal_mode = DELETE'); // one file, without a write log beside it
    const result = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
    if (result !== 'ok') throw new Error('The database copy failed its integrity check');
    if (!db.prepare("SELECT 1 FROM meta WHERE key = 'key_check'").get()) {
      throw new Error('The database copy holds no Everkeep data');
    }
  } finally {
    db.close();
  }
`;

/**
 * Throws unless the file is a whole Everkeep database. In a thread of its own: reading
 * all of a large database takes longer than Ring waits for a webhook answer.
 */
function checkDatabase(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    new Worker(CHECK_DATABASE, { eval: true, workerData: path })
      .once('error', reject)
      .once('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error('The database check stopped early'));
      });
  });
}

const removeDatabase = (path: string) =>
  Promise.all(['', '-wal', '-shm', '-journal'].map((end) => rm(path + end, { force: true })));

export interface DatabaseBackupOptions {
  databasePath: string;
  folder: string;
  key: Buffer;
  /** Keeps a copy off this machine. */
  upload?: (name: string, path: string) => Promise<void>;
  logger: Logger;
  now?: () => number;
}

export function createDatabaseBackup(options: DatabaseBackupOptions) {
  const { databasePath, folder, key, upload, logger } = options;
  const now = options.now ?? Date.now;
  let running: Promise<void> | undefined;
  /** Made, but not yet off this machine. */
  let waiting: string | undefined;

  const pendingPath = (name: string) => join(folder, `${name}.pending`);

  /** Deletes what is too old, and what a crash left behind. */
  async function prune(): Promise<void> {
    const tooOld = (text: string) => !(fromStamp(text) > now() - KEEP_MS);
    const entries = await readdir(folder);
    const entrySet = new Set(entries);
    for (const name of entries) {
      const pending = PENDING_NAME.exec(name);
      if (pending) {
        const backupFile = name.slice(0, -'.pending'.length);
        if (tooOld(pending[1]!) || !entrySet.has(backupFile)) {
          await rm(join(folder, name), { force: true });
        }
        continue;
      }
      const made = (BACKUP_NAME.exec(name) ?? DELETION_NAME.exec(name))?.[1];
      if (made) {
        if (tooOld(made)) await rm(join(folder, name), { force: true });
      } else if (name.startsWith('everkeep-')) {
        await rm(join(folder, name), { force: true });
      } else if (name.startsWith('deletion-') && name.endsWith('.partial')) {
        // Leave an active concurrent write alone; remove only leftovers from a crashed run.
        const info = await stat(join(folder, name)).catch(() => undefined);
        if (info && info.mtimeMs <= now() - STALE_PARTIAL_MS) {
          await rm(join(folder, name), { force: true });
        }
      }
    }
    // Restoring keeps the database that it replaced. Match only our stamped backups (and WAL/SHM siblings).
    const replacedPrefix = `${basename(databasePath)}.replaced-`;
    const replacedSuffix = /^(\d{8}T\d{6})Z(?:-(?:wal|shm|journal))?$/;
    for (const name of await readdir(dirname(databasePath))) {
      if (!name.startsWith(replacedPrefix)) continue;
      const stamped = replacedSuffix.exec(name.slice(replacedPrefix.length));
      if (stamped && tooOld(stamped[1]!)) {
        await rm(join(dirname(databasePath), name), { force: true });
      }
    }
  }

  async function send(name: string): Promise<void> {
    if (!upload) return;
    waiting = name;
    await writeFile(pendingPath(name), '', { mode: 0o600 });
    await upload(name, join(folder, name));
    waiting = undefined;
    for (const entry of await readdir(folder)) {
      if (PENDING_NAME.test(entry) && entry <= `${name}.pending`) {
        await rm(join(folder, entry), { force: true });
      }
    }
  }

  /** Makes a backup now and returns its file. */
  async function run(): Promise<string> {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await prune();
    const name = `everkeep-${stamp(now())}Z.db.enc`;
    const file = join(folder, name);
    const plain = `${file}.copy`;
    const sealed = `${file}.partial`;
    try {
      await copyDatabase(databasePath, plain);
      await checkDatabase(plain);
      await encryptFile(plain, sealed, key);
      await rename(sealed, file);
    } finally {
      await removeDatabase(plain);
      await rm(sealed, { force: true });
    }
    await send(name);
    logger.info('database backed up', { file: name, offsite: upload !== undefined });
    return file;
  }

  async function runIfDue(): Promise<void> {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await prune();
    const names = (await readdir(folder)).filter((name) => BACKUP_NAME.test(name)).sort();
    const newest = names.at(-1);
    if (!newest || now() - fromStamp(BACKUP_NAME.exec(newest)![1]!) >= BACKUP_EVERY_MS) {
      await run();
    } else {
      const pendingName =
        waiting && names.includes(waiting)
          ? waiting
          : upload && existsSync(pendingPath(newest))
            ? newest
            : undefined;
      if (pendingName) {
        await send(pendingName);
        logger.info('database backup sent', { file: pendingName });
      }
    }
  }

  return {
    run,

    /** Call this often: it does something every 6 hours. */
    runIfDue(): Promise<void> {
      running ??= runIfDue().finally(() => (running = undefined));
      return running;
    },

    async idle(): Promise<void> {
      await running?.catch(() => {});
    },
  };
}

/** Opens a backup and checks all of it, without touching the live database. */
export async function verifyBackup(file: string, key: Buffer): Promise<void> {
  const plain = `${file}.verify-${process.pid}`;
  try {
    await decryptFile(file, plain, key);
    await checkDatabase(plain);
  } finally {
    await removeDatabase(plain);
  }
}

/** Refuses while a server has the database open. An unreadable one is not in use. */
function checkNotInUse(databasePath: string): void {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(databasePath);
    // Only works for the last one using it, and folds the write log into the file.
    db.exec('PRAGMA journal_mode = DELETE');
  } catch (error) {
    const code = (error as { errcode?: number }).errcode ?? 0;
    // SQLITE_BUSY and SQLITE_LOCKED, with their extended codes.
    if ([5, 6].includes(code & 0xff)) {
      throw new Error('The database is in use. Stop the server first', { cause: error });
    }
  } finally {
    db?.close();
  }
}

export interface RestoreOptions {
  file: string;
  databasePath: string;
  key: Buffer;
  /** Where the records of account deletions are. */
  folder: string;
  /** Needed when a database is already there. It is moved aside, not deleted. */
  replace?: boolean;
  now?: () => number;
}

export interface Restored {
  /** Where the replaced database went. */
  old?: string;
  /** Deletion records found. */
  records: number;
  /** Accounts that this backup would have brought back, and that are erased again. */
  repeated: number;
}

/** What the replaced database had not stored elsewhere yet. An unreadable one tells nothing. */
function unsentIn(databasePath: string): DeletionRecord[] {
  try {
    return readUnsentDeletions(databasePath);
  } catch {
    return [];
  }
}

/** Puts a backup in place of the database, without the accounts deleted since. */
export async function restoreDatabase(options: RestoreOptions): Promise<Restored> {
  const { file, databasePath, key, folder, replace = false } = options;
  const exists = existsSync(databasePath);
  if (exists && !replace) {
    throw new Error('A database is already there. Add --replace to move it aside');
  }
  await mkdir(dirname(databasePath), { recursive: true, mode: 0o700 });
  const plain = `${databasePath}.restoring`;
  await removeDatabase(plain);
  try {
    await decryptFile(file, plain, key);
    await checkDatabase(plain);
    if (exists) checkNotInUse(databasePath);
    const unsent = exists ? unsentIn(databasePath) : [];
    const records = [...(await readDeletionRecords(folder)), ...unsent];
    let repeated = 0;
    if (records.length > 0) {
      const stores = openSqliteStores(plain, { deletionMark: createDeletionMark(key) });
      try {
        repeated = stores.repeatDeletions(records, unsent);
      } finally {
        stores.close();
      }
      await checkDatabase(plain);
    }
    let old: string | undefined;
    if (exists) {
      old = `${databasePath}.replaced-${stamp((options.now ?? Date.now)())}Z`;
      await rename(databasePath, old);
    }
    // A leftover write log would be applied to the restored file and ruin it.
    for (const end of ['-wal', '-shm', '-journal']) {
      if (!existsSync(databasePath + end)) continue;
      if (old) await rename(databasePath + end, old + end);
      else await rm(databasePath + end);
    }
    await rename(plain, databasePath);
    return { ...(old && { old }), records: records.length, repeated };
  } finally {
    await removeDatabase(plain);
  }
}
