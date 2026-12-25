/**
 * Work that must not hold up a webhook answer. A job is saved before Ring gets
 * its 200, so a restart loses nothing. Jobs can run twice (a crash just after
 * the work is done), so handlers must be safe to repeat.
 */
import type { Logger } from '../log.js';
import type { InboxStore } from '../store/types.js';

const MINUTE = 60_000;
const RETRY_DELAYS = [2_000, 10_000, MINUTE, 5 * MINUTE, 15 * MINUTE, 60 * MINUTE];
const GIVE_UP_AFTER = 24 * 60 * MINUTE;
const BATCH = 100;

export interface Queue<T> {
  /** Saves the job and starts it. An id that was seen before is ignored. */
  add(id: string, job: T): Promise<void>;
  /** Starts whatever is due: retries, and jobs left over from before a restart. */
  resume(): Promise<void>;
  /** Resolves once nothing is running. */
  idle(): Promise<void>;
}

export interface QueueOptions<T> {
  inbox: InboxStore;
  handle: (job: T) => Promise<void>;
  logger: Logger;
  /** True for work that must happen in the end, however long it takes. */
  mustFinish?: (job: T) => boolean;
  now?: () => number;
}

export function createQueue<T>(options: QueueOptions<T>): Queue<T> {
  const { inbox, handle, logger, mustFinish = () => false } = options;
  const now = options.now ?? Date.now;
  const running = new Map<string, Promise<void>>();

  async function run(id: string, job: T, attempts: number, receivedAt: number): Promise<void> {
    try {
      await handle(job);
    } catch (error) {
      logger.error('job failed', {
        attempt: attempts + 1,
        error: error instanceof Error ? error.name : 'unknown',
      });
      if (mustFinish(job) || now() - receivedAt < GIVE_UP_AFTER) {
        const baseDelay = RETRY_DELAYS[Math.min(attempts, RETRY_DELAYS.length - 1)]!;
        const retryAfterMs =
          typeof (error as { retryAfterMs?: unknown } | null)?.retryAfterMs === 'number'
            ? (error as { retryAfterMs: number }).retryAfterMs
            : 0;
        await inbox.retry(id, now() + Math.max(baseDelay, retryAfterMs));
        return;
      }
      logger.error('job dropped after a day of failures');
    }
    await inbox.finish(id);
  }

  function start(id: string, job: T, attempts: number, receivedAt: number): void {
    const task: Promise<void> = new Promise<void>((done) => setImmediate(done))
      .then(() => run(id, job, attempts, receivedAt))
      // The job is still saved and due, so a later resume() runs it again.
      .catch(() => logger.error('job state not saved'))
      .finally(() => running.delete(id));
    running.set(id, task);
  }

  return {
    async add(id, job) {
      const receivedAt = now();
      if (await inbox.add(id, JSON.stringify(job), receivedAt)) start(id, job, 0, receivedAt);
    },

    async resume() {
      // Taken before the read, so a job finishing meanwhile is not started again.
      const busy = new Set(running.keys());
      for (const entry of await inbox.due(now(), BATCH)) {
        if (busy.has(entry.requestId) || running.has(entry.requestId)) continue;
        start(entry.requestId, JSON.parse(entry.job) as T, entry.attempts, entry.receivedAt);
      }
    },

    async idle() {
      while (running.size > 0) await Promise.all(running.values());
    },
  };
}
