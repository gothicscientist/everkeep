/**
 * Encrypted database backups, and the way back.
 *
 * Deleted customer data must be gone from backups within 14 days, which is what the
 * privacy page promises. Copies are therefore pruned after 13, and nothing else
 * (disk snapshots, bucket versions) may keep the database for longer.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import type { Logger } from '../log.js';
import { decryptFile, encryptFile } from './backupFile.js';

const HOUR_MS = 60 * 60_000;
export const BACKUP_EVERY_MS = 6 * HOUR_MS;
export const KEEP_MS = 13 * 24 * HOUR_MS;

const BACKUP_NAME = /^everkeep-(\d{8}T\d{6})Z\.db\.enc$/;

/** 2026-12-25T20:00:00.000Z is 20261225T200000 in a file name. */
const stamp = (time: number) => new Date(time).toISOString().slice(0, 19).replace(/[-:]/g, '');

function fromStamp(text: string): number {
  return Date.parse(text.replace(/^(....)(..)(..)T(..)(..)(..)$/, '$1-$2-$3T$4:$5:$6Z'));
}

/** Writes a consistent copy of the database to a new file. */
export async function copyDatabase(databasePath: string, to: string): Promise<void> {
  const source = new DatabaseSync(databasePath, { readOnly: true });
  try {
    await backup(source, to);
  } finally {
    source.close();
  }
}

/** Throws unless the file is a whole Everkeep database. */
function checkDatabase(path: string): void {
  const db = new DatabaseSync(path);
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

  /** Deletes what is too old, and what a crash left behind. */
  async function prune(): Promise<void> {
    const tooOld = (text: string) => !(fromStamp(text) > now() - KEEP_MS);
    for (const name of await readdir(folder)) {
      const made = BACKUP_NAME.exec(name)?.[1];
      if (made ? tooOld(made) : name.startsWith('everkeep-')) await rm(join(folder, name));
    }
    // Restoring keeps the database that it replaced.
    const replaced = `${basename(databasePath)}.replaced-`;
    for (const name of await readdir(dirname(databasePath))) {
      if (name.startsWith(replaced) && tooOld(name.slice(replaced.length, replaced.length + 15))) {
        await rm(join(dirname(databasePath), name));
      }
    }
  }

  async function send(name: string): Promise<void> {
    if (!upload) return;
    waiting = name;
    await upload(name, join(folder, name));
    waiting = undefined;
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
      checkDatabase(plain);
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
    } else if (waiting && names.includes(waiting)) {
      await send(waiting);
      logger.info('database backup sent', { file: newest });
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
    checkDatabase(plain);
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
  /** Needed when a database is already there. It is moved aside, not deleted. */
  replace?: boolean;
  now?: () => number;
}

/** Puts a backup in place of the database. Returns where the old one went. */
export async function restoreDatabase(options: RestoreOptions): Promise<string | undefined> {
  const { file, databasePath, key, replace = false } = options;
  const exists = existsSync(databasePath);
  if (exists && !replace) {
    throw new Error('A database is already there. Add --replace to move it aside');
  }
  await mkdir(dirname(databasePath), { recursive: true, mode: 0o700 });
  const plain = `${databasePath}.restoring`;
  await removeDatabase(plain);
  try {
    await decryptFile(file, plain, key);
    checkDatabase(plain);
    let old: string | undefined;
    if (exists) {
      checkNotInUse(databasePath);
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
    return old;
  } finally {
    await removeDatabase(plain);
  }
}
