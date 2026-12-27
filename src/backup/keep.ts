/**
 * "Keep clips": removes clips that are older than the customer chose to keep them.
 *
 * This is the only code that takes away files a customer has, so it keeps a file whenever
 * anything is uncertain. In Google Drive a file only ever goes to the trash. In Everkeep cloud
 * it is ours and nobody can have changed it, so it is deleted for good. On a PC or NAS
 * the customer's own program removes it, after the same questions (see routes/companion.ts).
 */
import type { Billing } from '../billing/ring.js';
import type { EverkeepCloud } from '../cloud/everkeepCloud.js';
import { ClockError, type DriveDestination } from '../drive/destination.js';
import type { Logger } from '../log.js';
import type { ClipRecord, KeepMonths, Stores, User } from '../store/types.js';
import { DEFAULT_TIME_ZONE, timeRanges } from '../time.js';
import { cameraFolder, dayFolder, localDateTime } from './naming.js';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
/** A little under a day, so that an hourly timer does not slip to every 25 hours. */
const RUN_EVERY_MS = 23 * HOUR_MS;
/** A clip that the customer moved or changed is looked at again after this long. */
export const LOOK_AGAIN_MS = 30 * DAY_MS;
/** Longer than any single request takes, so no removal is under way after it. */
export const CLAIM_MS = 2 * 60_000;
/** One customer's first big cleanup must not hold up the others. The rest goes next hour. */
const CLIPS_PER_RUN = 500;
const ACCOUNTS_AT_ONCE = 4;
/** One odd file must not hold up the rest, but after this many Google itself has a problem. */
const MAX_FAILURES = 3;

/**
 * Clips from before this moment are older than `months`: midnight at the start of the same
 * day, that many months ago, on the customer's own calendar.
 */
export function keepCutoff(now: number, months: KeepMonths, timeZone = DEFAULT_TIME_ZONE): number {
  const [year, month, day] = localDateTime(now, timeZone).date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  // Not every month has a 31st: then its last day.
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  const date = new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay)));
  const from = date.toISOString().slice(0, 10);
  return timeRanges({ from }, timeZone)![0]!.from;
}

export interface KeepDeps {
  stores: Stores;
  billing: Pick<Billing, 'isEntitled' | 'answered'>;
  drive?: Pick<DriveDestination, 'ready' | 'checkClipFile' | 'trashClipFile'>;
  cloud?: Pick<EverkeepCloud, 'deleteSoon'>;
  logger: Logger;
  now?: () => number;
}

/** What may be removed for this Ring account right now. */
export interface KeepRule {
  months: KeepMonths;
  before: number;
}

export function createKeep(deps: KeepDeps) {
  const { stores, billing, drive, cloud, logger } = deps;
  const now = deps.now ?? Date.now;
  const lastRun = new Map<string, number>();
  let stopping = false;
  let running: Promise<void> | undefined;

  const paid = (accountId: string, device: { deviceId: string; locationId?: string }) =>
    billing.isEntitled(accountId, device);

  /**
   * Undefined when nothing may go: the customer keeps clips forever, the Ring account is
   * signed out, or Ring did not confirm the plan.
   */
  async function rule(accountId: string): Promise<KeepRule | undefined> {
    const connection = await stores.connections.get(accountId);
    if (connection?.status !== 'active' || billing.answered(accountId) !== true) return undefined;
    const user = await stores.users.findById(connection.userId);
    if (!user?.keepMonths) return undefined;
    return { months: user.keepMonths, before: keepCutoff(now(), user.keepMonths, user.timeZone) };
  }

  /** Read again right before each file, because the customer can change their mind meanwhile. */
  async function claim(clip: ClipRecord, place: string, asked: KeepRule): Promise<boolean> {
    const current = await rule(clip.accountId);
    if (current?.months !== asked.months || !(await paid(clip.accountId, clip))) return false;
    const at = now();
    return stores.clips.claimRemoval({
      clipId: clip.id,
      accountId: clip.accountId,
      place,
      months: current.months,
      before: Math.min(current.before, asked.before),
      now: at,
      until: at + CLAIM_MS,
    });
  }

  function check(clip: ClipRecord, file: { id: string }) {
    const known = clip.saved!.files!.find(({ id }) => id === file.id)!;
    // The day folder has the customer's date, and they can have changed their time zone since.
    const days = [-DAY_MS, 0, DAY_MS].map((shift) => localDateTime(clip.eventTime + shift).date);
    return drive!.checkClipFile(clip.accountId, { ...known, happenedAt: clip.eventTime }, [
      [cameraFolder(clip)],
      days.map((date) => dayFolder(clip, date)),
    ]);
  }

  /** A removal that stopped halfway: writes down what became of the file, and removes nothing. */
  async function settle(clip: ClipRecord, months?: KeepMonths): Promise<void> {
    for (const file of clip.saved?.files ?? []) {
      if ((await check(clip, file)) === 'trashed') {
        await stores.clips.removedFromDrive(clip.id, file.id, { at: now(), months });
      }
    }
    await stores.clips.releaseRemoval(clip.id, 'drive');
  }

  /** Every file of the clip, or none when one of them is not as we left it. */
  async function removeFromDrive(clip: ClipRecord, asked: KeepRule): Promise<number> {
    const files = clip.saved!.files!;
    const states = [];
    for (const file of files) states.push(await check(clip, file));
    if (states.includes('keep')) {
      await stores.clips.keptInDrive(clip.id, now());
      return 0;
    }
    let count = 0;
    for (const [index, file] of files.entries()) {
      // A look at the first one just now is fresh enough. The others waited for their turn.
      const state = index === 0 ? states[0] : await check(clip, file);
      if (state === 'keep') break;
      if (state === 'ours') {
        if (!(await claim(clip, 'drive', asked))) break;
        await drive!.trashClipFile(clip.accountId, file.id);
        count += 1;
      }
      await stores.clips.removedFromDrive(clip.id, file.id, {
        at: now(),
        ...(state === 'ours' && { months: asked.months }),
      });
    }
    await stores.clips.releaseRemoval(clip.id, 'drive');
    return count;
  }

  /** The cameras with old clips whose plan is paid. */
  async function paidWithOld(
    accountId: string,
    asked: KeepRule,
    where: { drive: boolean; cloud?: boolean },
  ): Promise<string[]> {
    const deviceIds: string[] = [];
    for (const camera of await stores.clips.countOld(accountId, { ...asked, ...where })) {
      if (await paid(accountId, camera)) deviceIds.push(camera.deviceId);
    }
    return deviceIds;
  }

  /** The store looks at the customer's choice and the incidents again in the same step. */
  async function runCloud(accountId: string): Promise<boolean> {
    if (!cloud) return false;
    const asked = await rule(accountId);
    if (!asked) return false;
    const deviceIds = await paidWithOld(accountId, asked, { drive: false, cloud: true });
    if (deviceIds.length === 0) return false;
    const clips = await stores.cloud.removeOld(accountId, {
      ...asked,
      deviceIds,
      limit: CLIPS_PER_RUN,
      now: now(),
    });
    if (clips > 0) {
      logger.info('old clips deleted from the cloud', { accountId, clips });
      cloud.deleteSoon();
    }
    return clips === CLIPS_PER_RUN;
  }

  /** True when there is more to do than fits in one run. */
  async function runAccount(accountId: string): Promise<boolean> {
    // First, so that a problem at Google does not hold it up.
    const more = await runCloud(accountId);
    return (await runDrive(accountId)) || more;
  }

  async function runDrive(accountId: string): Promise<boolean> {
    if (!drive || !(await drive.ready(accountId))) return false;
    const connection = await stores.connections.get(accountId);
    const user = connection && (await stores.users.findById(connection.userId));
    let failures = 0;
    const attempt = async (work: () => Promise<number | void>): Promise<number> => {
      try {
        return (await work()) ?? 0;
      } catch (error) {
        failures += 1;
        if (error instanceof ClockError || failures === MAX_FAILURES) throw error;
        return 0;
      }
    };
    for (const clip of await stores.clips.brokenRemovals(accountId, now())) {
      await attempt(() => settle(clip, user?.keepMonths));
    }
    const asked = await rule(accountId);
    if (!asked) return false;
    const deviceIds = await paidWithOld(accountId, asked, { drive: true });
    const clips = await stores.clips.listOldInDrive(accountId, {
      before: asked.before,
      keptBefore: now() - LOOK_AGAIN_MS,
      limit: CLIPS_PER_RUN,
      deviceIds,
    });
    let files = 0;
    try {
      for (const clip of clips) {
        if (stopping || (await rule(accountId))?.months !== asked.months) return false;
        files += await attempt(() => removeFromDrive(clip, asked));
      }
    } finally {
      if (files > 0) logger.info('old clips moved to the trash', { accountId, files });
    }
    return clips.length === CLIPS_PER_RUN;
  }

  async function runAll(): Promise<void> {
    const due = (await stores.connections.list()).filter(
      ({ accountId }) => now() - (lastRun.get(accountId) ?? 0) >= RUN_EVERY_MS,
    );
    const worker = async () => {
      for (let next = due.shift(); next && !stopping; next = due.shift()) {
        const { accountId } = next;
        try {
          if (!(await runAccount(accountId))) lastRun.set(accountId, now());
        } catch (error) {
          // Google did not answer, or not as it should. The next run tries again.
          logger.error('old clips not removed', {
            accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
        }
      }
    };
    await Promise.all(Array.from({ length: ACCOUNTS_AT_ONCE }, worker));
  }

  return {
    rule,
    claim,

    /** Runs often, and does each account once a day. A run under way is not started twice. */
    async runDue(): Promise<void> {
      running ??= runAll().finally(() => (running = undefined));
      await running;
    },

    /** The customer chose: do not wait for tomorrow. */
    chosen(accountIds: string[]): void {
      for (const accountId of accountIds) lastRun.delete(accountId);
    },

    /**
     * How many clips go if the customer keeps them for this long. Also counts those that wait
     * for a paid plan or for Google Drive to be connected again: they go after that.
     */
    async count(user: User, accountIds: string[], months: KeepMonths): Promise<number> {
      const before = keepCutoff(now(), months, user.timeZone);
      let total = 0;
      for (const accountId of accountIds) {
        const cameras = await stores.clips.countOld(accountId, {
          before,
          drive: !!drive,
          cloud: !!cloud,
        });
        for (const { clips } of cameras) total += clips;
      }
      return total;
    },

    stop(): void {
      stopping = true;
    },

    async idle(): Promise<void> {
      await running?.catch(() => {});
    },
  };
}

export type Keep = ReturnType<typeof createKeep>;
