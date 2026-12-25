/**
 * The videos of a case download. They go from Google Drive to the customer piece by piece:
 * a case can hold more video than the server has memory, and none of it may touch the disk.
 */
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { NoDestinationError } from '../backup/destination.js';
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
 * Checks each video in Google Drive before the download starts, because its size and what the
 * summary says about it cannot change afterwards. A video that the ZIP cannot hold, or that is
 * not what Everkeep saved, gets an `exportNote`. Returns the ones that the ZIP can hold.
 */
export async function bundleVideos(
  files: { file: BundleClipFile; mtime: number }[],
  { drive, accountId, stop, logger }: BundleOptions,
): Promise<ZipSource[]> {
  async function check(file: BundleClipFile, mtime: number): Promise<ZipSource | undefined> {
    const id = file.driveFileId;
    if (!id) return undefined; // only on a PC or NAS: the note is already on the file
    if (!drive) {
      file.exportNote = 'Google Drive not connected at export time';
      return undefined;
    }
    try {
      const found = await drive.info(accountId, id);
      if (!found) {
        file.exportNote = 'File missing from Google Drive at export time';
        return undefined;
      }
      const { bytes } = found;
      if (bytes > MAX_ZIP_FILE_BYTES) {
        file.exportNote = 'File in Google Drive is too large for the ZIP';
        return undefined;
      }

      let crc = file.crc32;
      if (crc !== undefined && found.sha256 === file.sha256 && bytes === file.bytes) {
        // Google can know a file and still refuse to hand it out, so ask for its first byte.
        const first = drive.read(accountId, id, Math.min(bytes, 1), stop);
        await first.next();
        await first.return();
      } else {
        // Google's word is not enough here: read the file once to see what is in it.
        const hash = createHash('sha256');
        crc = 0;
        for await (const piece of drive.read(accountId, id, bytes, stop)) {
          hash.update(piece);
          crc = crc32(piece, crc);
        }
        if (file.sha256 && hash.digest('hex') !== file.sha256) {
          file.exportNote = 'Warning: Google Drive copy no longer matches save-time SHA-256';
        }
      }
      file.bytes ??= bytes;
      return {
        name: file.bundleName,
        bytes,
        crc32: crc,
        mtime: file.savedAt ?? mtime,
        content: () => drive.read(accountId, id, bytes, stop),
      };
    } catch (error) {
      if (!(error instanceof NoDestinationError || error instanceof DriveError)) throw error;
      file.exportNote = 'Google Drive unavailable at export time';
      logger.error('case export download failed', { accountId, error: error.name });
      return undefined;
    }
  }

  const checked = await inParallel(files, ({ file, mtime }) => check(file, mtime));
  return checked.filter((video) => video !== undefined);
}
