/**
 * What a restore needs in order to repeat the account deletions that a backup is too
 * old to know about.
 *
 * A record holds times and a keyed mark of the Ring account, never the account itself.
 * Only our key can tell whether an account that came back is the one it means. Records
 * lie beside the backups, on this machine and off it, and go when those backups go.
 */
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from '../log.js';
import type { DeletionRecord, SqliteStores } from '../store/sqlite.js';
import { KEEP_MS, stamp } from './backupTimes.js';

const RECORD_NAME = /^deletion-\d{8}T\d{6}Z-[0-9a-f]{16}\.json$/;

const nameOf = ({ at, mark }: DeletionRecord) => `deletion-${stamp(at)}Z-${mark.slice(0, 16)}.json`;

export interface DeletionRecordsOptions {
  stores: Pick<SqliteStores, 'unsentDeletions' | 'deletionSent'>;
  folder: string;
  /** Keeps a copy off this machine. */
  upload?: (name: string, path: string) => Promise<void>;
  logger: Logger;
  now?: () => number;
}

export function createDeletionRecords(options: DeletionRecordsOptions) {
  const { stores, folder, upload, logger } = options;
  const now = options.now ?? Date.now;
  let running: Promise<void> | undefined;

  async function run(): Promise<void> {
    for (const record of stores.unsentDeletions()) {
      // By now every backup from before this deletion is gone.
      if (record.at > now() - KEEP_MS) {
        await mkdir(folder, { recursive: true, mode: 0o700 });
        const name = nameOf(record);
        const file = join(folder, name);
        await writeFile(`${file}.partial`, JSON.stringify(record), { mode: 0o600, flush: true });
        await rename(`${file}.partial`, file);
        await upload?.(name, file);
        logger.info('deletion record stored', { offsite: upload !== undefined });
      }
      stores.deletionSent(record);
    }
  }

  return {
    /** Stores what is waiting. Call this often: it is cheap when nothing is. */
    run(): Promise<void> {
      running ??= run().finally(() => (running = undefined));
      return running;
    },

    async idle(): Promise<void> {
      await running?.catch(() => {});
    },
  };
}

function parse(text: string): DeletionRecord | undefined {
  try {
    const { mark, at, source, removedAt } = JSON.parse(text) as Partial<DeletionRecord>;
    const valid =
      typeof mark === 'string' &&
      /^[0-9a-f]{64}$/.test(mark) &&
      Number.isSafeInteger(at) &&
      (source === 'customer' || source === 'ring') &&
      (removedAt === undefined || Number.isSafeInteger(removedAt));
    return valid ? { mark, at: at!, source, ...(removedAt !== undefined && { removedAt }) } : undefined;
  } catch {
    return undefined;
  }
}

/** Throws when one cannot be read: skipping it would bring a deleted customer back. */
export async function readDeletionRecords(folder: string): Promise<DeletionRecord[]> {
  const names = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return Promise.all(
    names.filter((name) => RECORD_NAME.test(name)).map(async (name) => {
      const record = parse(await readFile(join(folder, name), 'utf8'));
      if (!record) throw new Error(`${name} is damaged. Fetch it again from the backup bucket`);
      return record;
    }),
  );
}
