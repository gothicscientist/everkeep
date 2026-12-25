/**
 * An orderly stop. A release sends SIGTERM while clips may be on their way from Ring
 * to Google Drive, and a clip that Ring stops offering cannot be fetched again.
 */
import type { Server } from 'node:http';
import type { Logger } from './log.js';

/** The longest a clip may still take. Shorter than the stop_grace_period in deploy/. */
export const CLIP_WAIT_MS = 100_000;
/** For answers in progress and webhooks already accepted. */
export const FINISH_WAIT_MS = 10_000;

export interface StopSteps {
  server: Server;
  /** Stops scheduled work and makes `/readyz` fail. */
  begin: () => void;
  /** Finishes the clips in progress. Requests are still answered meanwhile. */
  clips: () => Promise<unknown>;
  /** Resolves when nothing else is writing. */
  rest: () => Promise<unknown>;
  /** The last step: closes the database. */
  close: () => void;
  logger: Logger;
  clipWaitMs?: number;
  finishWaitMs?: number;
}

/** False when the time was up first. */
async function within(ms: number, work: Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => (timer = setTimeout(resolve, ms, false)));
  try {
    return await Promise.race([work.then(() => true), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Returns the function to call on SIGTERM. A second call joins the first. */
export function createStop(steps: StopSteps): () => Promise<void> {
  const { server, logger } = steps;
  let stopping: Promise<void> | undefined;

  async function stop(): Promise<void> {
    logger.info('stopping');
    steps.begin();
    const clips = await within(steps.clipWaitMs ?? CLIP_WAIT_MS, steps.clips());

    const closed = new Promise((resolve) => server.close(resolve));
    server.closeIdleConnections();
    const rest = await within(
      steps.finishWaitMs ?? FINISH_WAIT_MS,
      closed.then(() => steps.rest()),
    );
    server.closeAllConnections();
    steps.close();
    // Unfinished work is still marked as due, so the next start does it again.
    logger.info('stopped', { finished: clips && rest });
  }

  return () => (stopping ??= stop());
}
