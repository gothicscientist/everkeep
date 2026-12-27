/**
 * Everkeep cloud: the place where we hold the video ourselves, for customers without Google
 * Drive or a computer. Every customer has a folder of their own with a random name, and every
 * file is checked against the account that asks for it before anything is read or linked.
 *
 * With the switch off nothing is saved and no plan end is counted, but what customers deleted
 * still goes.
 */
import { createHash, randomUUID } from 'node:crypto';
import { awaitingRenewal, type Billing } from '../billing/ring.js';
import { type ClipFile, type Destination, NoDestinationError } from '../backup/destination.js';
import type { FilePart } from '../drive/api.js';
import type { Logger } from '../log.js';
import type { CloudPlace, Stores, User } from '../store/types.js';
import type { CloudPlace as ScreenPlace } from '../ui/cloud.js';
import type { ClipBucket } from './bucket.js';
import { createCloudDeletions } from './deletions.js';
import { type CloudLimits, type CloudSummary, deletesAt, monthOf, summarize } from './state.js';

const DAY = 24 * 60 * 60_000;

/** The month's space is used, so the customer's own video cannot be added. */
export class MonthlySpaceError extends Error {
  constructor() {
    super('The space of this month is used');
    this.name = 'MonthlySpaceError';
  }
}

export interface EverkeepCloudOptions {
  stores: Stores;
  bucket: ClipBucket;
  limits: CloudLimits;
  /** The server's switch. */
  enabled: boolean;
  billing: Pick<Billing, 'answered' | 'reconcile'>;
  /** Emails the owner. Throws when it could not be sent, so it is tried again. */
  tell: {
    almostFull(user: User, summary: CloudSummary): Promise<void>;
    planEnded(user: User, deletesAt: number): Promise<void>;
  };
  logger: Logger;
  now?: () => number;
}

/** A name that says nothing, but is the same for the same content: a repeat replaces the file. */
function fileName(...parts: string[]): string {
  const hex = createHash('sha256').update(parts.join('\n')).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

export function createEverkeepCloud(options: EverkeepCloudOptions) {
  const { stores, bucket, limits, enabled, billing, tell, logger } = options;
  const now = options.now ?? Date.now;
  const deletions = createCloudDeletions({ store: stores.cloud, bucket, logger, now });
  const checking = new Map<string, Promise<void>>();

  /** The caller does not wait: what is on the list is deleted now, or at the next look. */
  function deleteSoon(): void {
    deletions.run().catch((error: unknown) => {
      logger.error('cloud deletions not read', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    });
  }

  /** Where new clips go. Undefined when nothing new is saved here. */
  async function open(accountId: string): Promise<CloudPlace | undefined> {
    const place = enabled ? await stores.cloud.get(accountId) : undefined;
    return place?.saving && place.planEndedAt === undefined ? place : undefined;
  }

  async function paidCameras(accountId: string): Promise<number> {
    const coverage = (await stores.billing.get(accountId))?.coverage ?? [];
    const active = coverage.filter(({ expiresAt }) => expiresAt > now());
    const locations = new Set(active.flatMap(({ locationIds }) => locationIds));
    const paid = new Set(active.flatMap(({ deviceIds }) => deviceIds));
    if (locations.size > 0) {
      for (const camera of await stores.cameras.list([accountId])) {
        if (camera.removedAt || !camera.isCamera || !camera.locationId) continue;
        if (locations.has(camera.locationId)) paid.add(camera.deviceId);
      }
    }
    return paid.size;
  }

  async function summary(accountId: string): Promise<CloudSummary> {
    const at = now();
    return summarize({
      place: await stores.cloud.get(accountId),
      usedBytes: await stores.cloud.usedBytes(accountId, monthOf(at)),
      cameras: await paidCameras(accountId),
      limits,
      now: at,
    });
  }

  /** Whether the month has space left. What is under way when it runs out is still saved. */
  const hasRoom = async (accountId: string) => (await summary(accountId)).state !== 'full';

  /** Sends one file. `send` gets the name to save it under. */
  async function upload(
    accountId: string,
    bytes: number,
    name: (attempt: number) => string,
    send: (file: string) => Promise<void>,
  ): Promise<string> {
    const place = await open(accountId);
    if (!place || (await paidCameras(accountId)) === 0) throw new NoDestinationError();
    const at = now();
    // A clip that was deleted and is saved again gets another name while the old file goes.
    for (let attempt = 0; attempt < 20; attempt++) {
      const file = `${place.folder}${name(attempt)}.mp4`;
      if (!(await stores.cloud.beginUpload({ accountId, file, month: monthOf(at), bytes, now: at }))) {
        if ((await stores.cloud.get(accountId))?.folder !== place.folder) break;
        continue;
      }
      try {
        await send(file);
      } catch (error) {
        // A timeout may mean that S3 accepted the write but the reply was lost.
        await stores.cloud.discard(file, now());
        deleteSoon();
        throw error;
      }
      // The customer can have deleted everything meanwhile. The folder is looked at once more
      // for that, and this file must not be called saved.
      if (await stores.cloud.isStored(accountId, file)) return file;
      break;
    }
    throw new NoDestinationError();
  }

  /** Ours, this account's, and not being deleted. */
  const owned = (accountId: string, file: string) => stores.cloud.isStored(accountId, file);
  async function readable(accountId: string, file: string): Promise<boolean> {
    if (!enabled || !(await owned(accountId, file))) return false;
    const place = await stores.cloud.get(accountId);
    if (place?.planEndedAt !== undefined) return now() < deletesAt(place.planEndedAt, limits);
    // The end of a plan is noted at the next look, hours later. The clips play meanwhile too.
    const coverage = (await stores.billing.get(accountId))?.coverage ?? [];
    return coverage.some(({ expiresAt }) => now() < deletesAt(expiresAt, limits));
  }

  const destination: Destination = {
    ready: async (accountId) => (await open(accountId)) !== undefined,
    save: (accountId, file: ClipFile) =>
      upload(
        accountId,
        file.data.length,
        (attempt) => fileName(accountId, file.key, ...(attempt > 0 ? [String(attempt)] : [])),
        (name) => bucket.put(name, file.data),
      ),
    async remove(accountId, file) {
      if (!(await owned(accountId, file))) return;
      await stores.cloud.discard(file, now());
      deleteSoon();
    },
  };

  /**
   * Whether the plan is certainly over. Never when Ring did not answer or may still renew it:
   * then nothing is stopped, and above all nothing is deleted.
   */
  async function planIsOver(accountId: string): Promise<boolean | undefined> {
    const record = await stores.billing.get(accountId);
    if (record?.coverage.some(({ expiresAt }) => expiresAt > now())) return false;
    const connection = await stores.connections.get(accountId);
    if (connection?.status !== 'active' || billing.answered(accountId) !== true) return undefined;
    if (!record || record.coverage.length === 0) return undefined; // never had one
    return awaitingRenewal(record, now()).length > 0 ? undefined : true;
  }

  async function ownerOf(accountId: string): Promise<User | undefined> {
    const connection = await stores.connections.get(accountId);
    return connection && stores.users.findById(connection.userId);
  }

  async function check(accountId: string): Promise<void> {
    // Nobody can download with the switch off, so no customer's days may run out then.
    if (!enabled) return;
    const place = await stores.cloud.get(accountId);
    if (!place) return;
    const over = await planIsOver(accountId);
    if (over === undefined) return;
    if (!over) {
      if (place.planEndedAt !== undefined) {
        await stores.cloud.note(accountId, { planEndedAt: null, endNoticeAt: null });
      }
      await warn(accountId, place);
      return;
    }

    const at = now();
    if (place.endNoticeAt === undefined) {
      // The days to download count from the email. One that could not be sent moves the date.
      const endedAt =
        place.planEndedAt !== undefined && at - place.planEndedAt < DAY ? place.planEndedAt : at;
      if (endedAt !== place.planEndedAt) await stores.cloud.note(accountId, { planEndedAt: endedAt });
      if (await stores.cloud.holdsFiles(accountId)) {
        const user = await ownerOf(accountId);
        if (!user) return;
        await tell.planEnded(user, deletesAt(endedAt, limits));
      }
      await stores.cloud.note(accountId, { endNoticeAt: at });
      return;
    }
    if (at < deletesAt(place.planEndedAt ?? at, limits)) return;
    // The last question before everything goes, asked now and not remembered from earlier.
    await billing.reconcile(accountId);
    if ((await planIsOver(accountId)) !== true) return;
    await stores.cloud.remove(accountId, 'plan_ended', { at, why: 'plan_ended' });
    logger.info('cloud clips deleted after the plan', { accountId });
    deleteSoon();
  }

  /** Once a month, from 80% on. */
  async function warn(accountId: string, place: CloudPlace): Promise<void> {
    const month = monthOf(now());
    if (place.warnedMonth === month) return;
    const current = await summary(accountId);
    if (current.state !== 'almost_full' && current.state !== 'full') return;
    const user = await ownerOf(accountId);
    if (!user) return;
    await tell.almostFull(user, current);
    await stores.cloud.note(accountId, { warnedMonth: month });
  }

  return {
    enabled,
    destination,
    summary,
    hasRoom,
    place(retention: number): ScreenPlace {
      return {
        limits: { gbPerCamera: limits.bytesPerCamera / 1e9, downloadDays: limits.daysAfterPlan },
        downloadPath: '/cloud/download',
        async status(accountId) {
          const { state, usedBytes, limitBytes, resetsAt, deletesAt } = await summary(accountId);
          return {
            chosen: ['saving', 'almost_full', 'full'].includes(state),
            hasClips: await stores.cloud.holdsFiles(accountId),
            monthBytes: usedBytes,
            monthLimitBytes: limitBytes,
            month: state === 'almost_full' ? 'high' : state === 'full' ? 'used' : 'ok',
            monthEnds: resetsAt,
            downloadUntil: deletesAt,
          };
        },
        async start(accountId) {
          if (enabled) await stores.cloud.connect(accountId, now());
        },
        stop: (accountId) => stores.cloud.stop(accountId),
        async save(clip) {
          const at = now();
          return !!(await open(clip.accountId)) && stores.clips.saveByHand(clip.id, at - retention, at);
        },
      };
    },

    connect: async (accountId: string) => enabled && stores.cloud.connect(accountId, now()),
    /** Stops saving. The clips stay and still play. */
    disconnect: (accountId: string) => stores.cloud.stop(accountId),
    /** Stops saving and deletes every clip here. Returns the receipt. */
    async deleteAll(accountId: string): Promise<string | undefined> {
      const receipt = await stores.cloud.remove(accountId, 'place_deleted', {
        at: now(),
        why: 'deleted',
      });
      deleteSoon();
      return receipt;
    },
    async deleteClip(clipId: string): Promise<string | undefined> {
      const receipt = await stores.cloud.removeClip(clipId, { at: now(), why: 'deleted' });
      deleteSoon();
      return receipt;
    },

    /** The customer's own video for an incident. */
    async saveParts(accountId: string, parts: AsyncIterable<FilePart>): Promise<string> {
      if (!(await hasRoom(accountId))) throw new MonthlySpaceError();
      const month = monthOf(now());
      let bytes = 0;
      async function* counted() {
        for await (const { data } of parts) {
          bytes += data.length;
          yield data;
        }
      }
      let name = '';
      try {
        const file = await upload(
          accountId,
          0,
          () => randomUUID(),
          (key) => bucket.putParts((name = key), counted()),
        );
        // Only now is it known how much of the month's space it takes.
        await stores.cloud.beginUpload({ accountId, file, month, bytes, now: now() });
        return file;
      } catch (error) {
        if (name && (await owned(accountId, name))) await stores.cloud.discard(name, now());
        deleteSoon();
        throw error;
      }
    },

    /** The size. Undefined when it is not this account's, or gone. */
    async info(accountId: string, file: string): Promise<{ bytes: number } | undefined> {
      const bytes = (await readable(accountId, file)) ? await bucket.size(file) : undefined;
      return bytes === undefined ? undefined : { bytes };
    },
    async *read(accountId: string, file: string, bytes: number, stop?: AbortSignal) {
      if (!(await readable(accountId, file))) throw new NoDestinationError();
      yield* bucket.read(file, bytes, stop);
    },
    /** Works for 5 minutes. Undefined when it is not this account's, or gone. */
    async link(accountId: string, file: string, download?: string): Promise<string | undefined> {
      return (await readable(accountId, file)) ? bucket.link(file, download) : undefined;
    },

    /** Warns, says that the plan ended, or deletes what was kept long enough after that. */
    checkPlan(accountId: string): Promise<void> {
      const running = checking.get(accountId);
      if (running) return running;
      const work = check(accountId)
        .catch((error: unknown) => {
          logger.error('cloud plan not checked', {
            accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
        })
        .finally(() => checking.delete(accountId));
      checking.set(accountId, work);
      return work;
    },

    deleteSoon,
    runDeletions: deletions.run,
    reportUnknown: deletions.reportUnknown,
    stop: deletions.stop,
    async idle(): Promise<void> {
      await Promise.all(checking.values());
      await deletions.idle().catch(() => {});
    },
  };
}

export type EverkeepCloud = ReturnType<typeof createEverkeepCloud>;
