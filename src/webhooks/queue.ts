/**
 * Work that must not hold up a webhook answer. In memory for now: queued jobs
 * are lost on restart. A durable queue (SQS) replaces this before launch.
 */
import type { Logger } from '../log.js';

export interface Queue<T> {
  enqueue(job: T): Promise<void>;
  /** Resolves once nothing is queued or running. */
  idle(): Promise<void>;
}

export interface MemoryQueueOptions {
  logger: Logger;
  attempts?: number;
  retryDelayMs?: number;
}

export function createMemoryQueue<T>(
  handle: (job: T) => Promise<void>,
  { logger, attempts = 3, retryDelayMs = 2000 }: MemoryQueueOptions,
): Queue<T> {
  const running = new Set<Promise<void>>();

  async function run(job: T): Promise<void> {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await handle(job);
        return;
      } catch (error) {
        logger.error('job failed', {
          attempt,
          error: error instanceof Error ? error.name : 'unknown',
        });
        if (attempt < attempts) {
          await new Promise((done) => setTimeout(done, retryDelayMs * attempt));
        }
      }
    }
  }

  return {
    async enqueue(job) {
      const task: Promise<void> = new Promise<void>((done) => setImmediate(done))
        .then(() => run(job))
        .finally(() => running.delete(task));
      running.add(task);
    },
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
