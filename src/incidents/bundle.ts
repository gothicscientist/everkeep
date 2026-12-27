/**
 * The videos of a case download. They go from Google Drive or Everkeep cloud to the
 * customer piece by piece:
 * a case can hold more video than the server has memory, and none of it may touch the disk.
 */
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { NoDestinationError } from '../backup/destination.js';
import type { EverkeepCloud } from '../cloud/everkeepCloud.js';
import { DriveError } from '../drive/api.js';
import type { DriveDestination } from '../drive/destination.js';
import type { Logger } from '../log.js';
import type { BundleClipFile } from './timeline.js';
import { MAX_ZIP_FILE_BYTES, type ZipSource } from './zip.js';

/** Google answers a check in a fraction of a second, and a case can have many videos. */
const CHECKS_AT_ONCE = 6;

export interface BundleOptions {
  /** Undefined while Google Drive is not connected. */
  drive: Pick<DriveDestination, 'info' | 'read'> | undefined;
  cloud?: Pick<EverkeepCloud, 'info' | 'read'>;
  accountId: string;
  /** Aborted once the customer is gone. */
  stop: AbortSignal;
  logger: Logger;
}

async function inParallel<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const waiting = items.entries();
  await Promise.all(
    Array.from({ length: CHECKS_AT_ONCE }, async () => {
      for (const [index, item] of waiting) results[index] = await work(item);
    }),
  );
  return results;
}

/**
 * Checks each video where it is before the download starts, because its size and what the
 * summary says about it cannot change afterwards. A video that the ZIP cannot hold, or that is
 * not what Everkeep saved, gets an `exportNote`. Returns the ones that the ZIP can hold.
 */
export async function bundleVideos(
  files: { file: BundleClipFile; mtime: number }[],
  { drive, cloud, accountId, stop, logger }: BundleOptions,
): Promise<ZipSource[]> {
  async function check(file: BundleClipFile, mtime: number): Promise<ZipSource | undefined> {
    const id = file.cloudFileId ?? file.driveFileId;
    if (!id) return undefined; // only on a PC or NAS: the note is already on the file
    const inCloud = file.cloudFileId !== undefined;
    const place = inCloud ? 'Everkeep cloud' : 'Google Drive';
    const from = inCloud ? cloud : drive;
    if (!from) {
      file.exportNote = inCloud
        ? 'Everkeep cloud unavailable at export time'
        : 'Google Drive not connected at export time';
      return undefined;
    }
    try {
      const found = await from.info(accountId, id);
      if (!found) {
        file.exportNote = `File missing from ${place} at export time`;
        return undefined;
      }
      const { bytes } = found;
      if (bytes > MAX_ZIP_FILE_BYTES) {
        file.exportNote = `File in ${place} is too large for the ZIP`;
        return undefined;
      }

      let crc = file.crc32;
      // In our own bucket nobody else can have changed it.
      const same = inCloud || ('sha256' in found && found.sha256 === file.sha256);
      if (crc !== undefined && same && bytes === file.bytes) {
        // Google can know a file and still refuse to hand it out, so ask for its first byte.
        const first = from.read(accountId, id, Math.min(bytes, 1), stop);
        await first.next();
        await first.return();
      } else {
        // Google's word is not enough here: read the file once to see what is in it.
        const hash = createHash('sha256');
        crc = 0;
        for await (const piece of from.read(accountId, id, bytes, stop)) {
          hash.update(piece);
          crc = crc32(piece, crc);
        }
        if (file.sha256 && hash.digest('hex') !== file.sha256) {
          file.exportNote = `Warning: ${place} copy no longer matches save-time SHA-256`;
        }
      }
      file.bytes ??= bytes;
      return {
        name: file.bundleName,
        bytes,
        crc32: crc,
        mtime: file.savedAt ?? mtime,
        content: () => from.read(accountId, id, bytes, stop),
      };
    } catch (error) {
      const known =
        error instanceof NoDestinationError ||
        error instanceof DriveError ||
        // Not ours: S3 did not answer, or stopped in the middle.
        (inCloud && error instanceof Error && !stop.aborted);
      if (!known) throw error;
      file.exportNote = `${place} unavailable at export time`;
      logger.error('case export download failed', { accountId, error: error.name });
      return undefined;
    }
  }

  const checked = await inParallel(files, ({ file, mtime }) => check(file, mtime));
  return checked.filter((video) => video !== undefined);
}
