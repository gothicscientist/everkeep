/**
 * Empties the bucket of what the database asked to delete. The list of what must go is on
 * disk, so a restart in the middle only means that a folder is looked at again. Something
 * counts as deleted once it was found empty twice, with a pause between: an upload that was
 * on its way when the customer deleted everything can land after the first look.
 */
import type { Logger } from '../log.js';
import type { CloudDeletion, CloudStore } from '../store/types.js';
import type { ClipBucket } from './bucket.js';

/** Longer than one file can take with all its retries: see the timeouts in bucket.ts. */
export const SECOND_LOOK_MS = 10 * 60_000;
const MINUTE = 60_000;
const LONGEST_WAIT_MS = 60 * MINUTE;
const AT_ONCE = 4;
const BATCH = 40;

export function createCloudDeletions(options: {
  store: CloudStore;
  bucket: ClipBucket;
  logger: Logger;
  now?: () => number;
}) {
  const { store, bucket, logger } = options;
  const now = options.now ?? Date.now;
  let stopped = false;
  let running: Promise<void> | undefined;
  let again = false;

  async function empty({ id, target, attempts, emptiedAt }: CloudDeletion): Promise<void> {
    try {
      const found = await bucket.purge(target);
      if (emptiedAt !== undefined && found.objects + found.uploads === 0) {
        await store.deletionDone(id, now());
        logger.info('cloud deletion done', { id });
      } else {
        await store.deletionEmptied(id, found, now(), now() + SECOND_LOOK_MS);
      }
    } catch (error) {
      const wait = Math.min(MINUTE * 2 ** Math.min(attempts, 10), LONGEST_WAIT_MS);
      await store.deletionFailed(id, now() + wait);
      logger.error('cloud deletion failed', {
        id,
        attempts: attempts + 1,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  async function drain(): Promise<void> {
    do {
      again = false;
      while (!stopped) {
        const due = await store.dueDeletions(now(), BATCH);
        if (due.length === 0) break;
        const next = due.values();
        await Promise.all(
          Array.from({ length: AT_ONCE }, async () => {
            for (const deletion of next) {
              if (stopped) return;
              await empty(deletion);
            }
          }),
        );
      }
    } while (again && !stopped);
  }

  return {
    /** Works off everything that is due. A call during another one makes that one look again. */
    run(): Promise<void> {
      again = true;
      running ??= drain().finally(() => (running = undefined));
      return running;
    },

    /**
     * A database put back from a backup does not know customers who came after that backup, and
     * their video would stay for ever. A person decides: an empty or wrong database must
     * never be able to delete everything.
     */
    async reportUnknown(): Promise<void> {
      const unknown = await store.unknownFolders(await bucket.folders());
      if (unknown.length > 0) {
        logger.error('cloud folders that belong to nobody', { count: unknown.length });
      }
    },

    /** What is left stays on the list for the next start. */
    stop() {
      stopped = true;
    },
    idle: async () => running,
  };
}

export type CloudDeletions = ReturnType<typeof createCloudDeletions>;
