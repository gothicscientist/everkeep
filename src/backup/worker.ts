/**
 * Turns a motion or doorbell webhook into plain MP4 files at the customer's own
 * destination, following Ring's documented clip flow: find the event in Event
 * History, wait until the recording is complete, download it, save it, then look
 * once more in case Ring revised it. Video is held in memory only, never stored.
 *
 * Every recording gets a record, saved or not, so gaps are visible.
 *
 * Several customers are served at once, each with one recording at a time: a long
 * recording of one does not hold up the others, and nobody's folders are made twice.
 *
 * Google Drive copies are made here. A paired PC or NAS fetches its own copy:
 * this worker only works out which recording it should ask for.
 */
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import type { Billing } from '../billing/ring.js';
import { DriveError } from '../drive/api.js';
import type { Logger } from '../log.js';
import { isMp4, type RingClient, type RingDevice, type RingHistoryEvent } from '../ring/client.js';
import { NeedsRelinkError, type RingConnections } from '../ring/connections.js';
import { RingApiError } from '../ring/http.js';
import type { ClipRecord, NotSavedReason, Stores } from '../store/types.js';
import type { RingEvent } from '../webhooks/ringEvent.js';
import { type ClipFile, type Destination, NoDestinationError } from './destination.js';
import { createMemoryBudget } from './memoryBudget.js';
import { clipPath, clipRanges } from './naming.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** How long to look for an event in Event History. */
const FIND_LIMIT = { motion: 2 * MINUTE, ding: 12 * MINUTE };
/** Stop waiting for pre-roll this long after the event ended. */
const PREROLL_LIMIT = 2 * MINUTE;
/** Look again this long after the event ended, in case Ring revised it. */
const RECHECK_AFTER = 5 * MINUTE;
/**
 * How long "not ready yet" answers are retried. Every delay is used, also when a long queue
 * makes this time pass between two tries.
 */
const NOT_READY_LIMIT = 2 * MINUTE;
const NOT_READY_DELAYS = [5, 10, 20, 30].map((seconds) => seconds * SECOND);
/** Problems the customer or a service can fix are retried this long. */
export const GIVE_UP_AFTER = 24 * HOUR;
/** How many customers are served at once. */
const MAX_PARALLEL = 8;
/** On the safe side: a megabyte per second is far more than Ring's cameras record. */
const BYTES_PER_MS = 1000;
/** Video in memory at once: many short recordings, or one part of 15 minutes. */
const MEMORY_BUDGET = 512 * 1024 * 1024;

/** The server is stopping before this recording was begun. It is still due. */
class StoppedError extends Error {}

export interface BackupOptions {
  stores: Stores;
  client: RingClient;
  connections: RingConnections;
  billing: Billing;
  destination: Destination;
  logger: Logger;
  now?: () => number;
  maxParallel?: number;
  memoryBudget?: number;
}

interface Outcome {
  /** Milliseconds until the next look; undefined when there is nothing left to do. */
  again?: number;
}

interface Due {
  record: ClipRecord;
  devices: () => Promise<RingDevice[]>;
}

export function createBackup(options: BackupOptions) {
  const { stores, client, connections, billing, destination, logger } = options;
  const now = options.now ?? Date.now;
  const maxParallel = options.maxParallel ?? MAX_PARALLEL;
  const inBudget = createMemoryBudget(options.memoryBudget ?? MEMORY_BUDGET);
  /** The accounts being served. */
  const active = new Map<string, Promise<void>>();
  /** What the last look found due and nobody has begun. */
  let pending: Due[] = [];
  let looking: Promise<void> | undefined;
  /**
   * Accounts whose Google Drive is full. Until then, waiting clips at least this long
   * (milliseconds) are not downloaded from Ring again just to be refused.
   */
  const full = new Map<string, { until: number; length: number }>();
  let stopped = false;

  const recordId = (...parts: string[]) =>
    createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 32);

  async function persist(record: ClipRecord): Promise<void> {
    const live = await stores.clips.get(record.id);
    if (!live) return;
    // A PC or NAS can finish while we work: whatever Drive does, it is saved.
    if (await stores.companions.hasSavedCopy(record.id)) {
      record.status = 'saved';
      if (record.reason === 'waiting_for_pc' || record.reason === 'no_destination') {
        record.reason = undefined;
      }
    }
    // If cancelled mid-flight (subscription revoked or device removed) before a copy succeeded,
    // keep the cancellation instead of rescheduling retries.
    if (
      !record.saved &&
      record.status !== 'saved' &&
      (live.status === 'not_saved' || live.status === 'removed') &&
      live.nextAttemptAt === undefined
    ) {
      return;
    }
    // Never resurrect a scheduled recheck or retry after mid-flight cancellation cleared it.
    if (live.nextAttemptAt === undefined) {
      record.nextAttemptAt = undefined;
    }
    await stores.clips.update(record);
  }

  const wait = (record: ClipRecord, delay: number, reason?: NotSavedReason): Outcome => {
    record.reason = reason;
    return { again: delay };
  };

  const giveUp = (record: ClipRecord, reason: NotSavedReason): Outcome => {
    record.status = 'not_saved';
    record.reason = reason;
    return {};
  };

  /** Retries for a day, then records the gap. */
  function retryForADay(record: ClipRecord, delay: number, reason: NotSavedReason): Outcome {
    return now() - Math.max(record.createdAt, record.lookedAgainAt ?? 0) > GIVE_UP_AFTER
      ? giveUp(record, reason)
      : wait(record, delay, reason);
  }

  const lengthOf = ({ recording }: ClipRecord) =>
    recording ? recording.end - recording.start : 0;

  /** Google Drive had no room for this one. */
  function driveIsFull(record: ClipRecord): Outcome {
    const { accountId } = record;
    const known = full.get(accountId);
    // New clips are always tried. They must not put off the next try of the waiting ones.
    const until = known && known.until > now() ? known.until : now() + HOUR;
    const length = known?.until === until ? known.length : Infinity;
    full.set(accountId, { until, length: Math.min(length, lengthOf(record)) });
    return retryForADay(record, until - now(), 'storage_full');
  }

  const backoff = (record: ClipRecord) =>
    Math.min(30 * SECOND * 2 ** Math.min(record.attempts, 7), HOUR);

  async function findEvent(record: ClipRecord): Promise<RingHistoryEvent | undefined> {
    const isIt = (event: RingHistoryEvent) =>
      record.eventId
        ? event.id === record.eventId
        : event.start <= record.eventTime && record.eventTime <= event.end;
    // After an outage, a busy camera has pages of events newer than this one. The margin
    // is for a start that Ring corrected.
    const notYetThere = (page: RingHistoryEvent[]) =>
      !page.some(isIt) && page.every((event) => event.start > record.eventTime - MINUTE);
    const events = await connections.withAuth(record.accountId, (auth) =>
      client.listEvents(auth, record.deviceId, record.kind, notYetThere),
    );
    return events.find(isIt);
  }

  /** Several webhooks can point at one recording. */
  async function isDuplicate(record: ClipRecord, eventId: string): Promise<boolean> {
    const others = await stores.clips.listByEvent(record.accountId, eventId);
    return others.some(
      (other) =>
        other.id !== record.id &&
        other.deviceId === record.deviceId &&
        other.componentId === record.componentId,
    );
  }

  /** Downloads and saves one event, 15 minutes at a time. */
  async function copy(record: ClipRecord, event: RingHistoryEvent) {
    const user = await stores.connections
      .get(record.accountId)
      .then((connection) => connection && stores.users.findById(connection.userId));
    const fileIds: string[] = [];
    const files: NonNullable<NonNullable<ClipRecord['saved']>['files']> = [];
    let partial = false;

    /** False when we cannot read what Ring sent. */
    async function copyPart(index: number, start: number, duration: number): Promise<boolean> {
      const clip = await connections.withAuth(record.accountId, (auth) =>
        client.downloadClip(auth, record.deviceId, {
          start,
          duration,
          componentId: record.componentId,
          sound: user?.saveSound,
        }),
      );
      // Never count something we cannot read as a backup.
      if (!isMp4(clip.data)) return false;
      partial ||= clip.partial;
      const sha256 = createHash('sha256').update(clip.data).digest('hex');
      const file: ClipFile = {
        ...clipPath(record, user?.timeZone, index + 1),
        // A revised recording gets a new key, so it is uploaded again. So does a copy with sound:
        // a silent one that an interrupted try left in Drive has other bytes.
        // That one stays: no record names it, and we do not delete a file on a guess.
        key: [
          event.id,
          record.componentId ?? '',
          start,
          duration,
          event.prerollOffset ?? 'none',
          ...(clip.sound ? ['sound'] : []),
        ].join('|'),
        data: clip.data,
      };
      const id = await destination.save(record.accountId, file);
      fileIds.push(id);
      files.push({
        id,
        name: file.name,
        bytes: clip.data.length,
        sha256,
        crc32: crc32(clip.data),
        savedAt: now(),
      });
      return true;
    }

    for (const [index, { start, duration }] of clipRanges(event.start, event.end).entries()) {
      const readable = await inBudget(duration * BYTES_PER_MS, () => {
        if (stopped && index === 0) throw new StoppedError();
        // Not before its turn: Ring's "not ready yet" is only retried for a while.
        record.firstDownloadAt ??= now();
        return copyPart(index, start, duration);
      });
      if (!readable) return undefined;
    }
    return { fileIds, files, partial };
  }

  const recordingOf = ({ start, end, prerollOffset }: RingHistoryEvent) => ({
    start,
    end,
    prerollOffset,
    version: `${start}-${end}-${prerollOffset ?? 'none'}`,
  });

  async function save(record: ClipRecord, device: RingDevice, drive: boolean): Promise<Outcome> {
    // The history check has read this one from Ring already, long after it ended.
    const settled = record.recording?.settled ? record.recording : undefined;
    const event =
      settled && record.eventId ? { id: record.eventId, ...settled } : await findEvent(record);
    if (!event) {
      if (record.recording) return {}; // keep what we already know
      const age = now() - record.createdAt;
      if (age > FIND_LIMIT[record.kind]) return giveUp(record, 'no_recording');
      return wait(record, age < 2 * MINUTE ? 10 * SECOND : 30 * SECOND);
    }
    if (await isDuplicate(record, event.id)) {
      await stores.clips.delete(record.id);
      return {};
    }
    record.eventId = event.id;
    record.deviceName = device.name;
    record.locationId = device.locationId;

    const complete = event.end <= now() && event.prerollOffset !== null;
    if (!complete && now() < event.end + PREROLL_LIMIT) return wait(record, 10 * SECOND);

    // The customer can switch encryption on at any time.
    const encrypted = await connections.withAuth(record.accountId, (auth) =>
      client.isVideoEncrypted(auth, record.deviceId),
    );
    if (encrypted) return giveUp(record, 'encrypted');
    const revised = record.recording?.version !== recordingOf(event).version;
    record.recording = settled ?? recordingOf(event);

    if (!drive) {
      record.attempts = 0;
      // A gap a computer already reported stands, unless Ring changed the recording.
      if (record.status === 'waiting' || (record.status === 'not_saved' && revised)) {
        record.status = 'waiting';
        record.reason = 'waiting_for_pc';
      }
      const untilRecheck = event.end + RECHECK_AFTER - now();
      return untilRecheck > 0 ? { again: untilRecheck } : {};
    }

    // One waiting clip an hour shows whether there is room again.
    const noRoom = full.get(record.accountId);
    if (noRoom && noRoom.until <= now()) full.delete(record.accountId);
    else if (noRoom && record.reason === 'storage_full' && lengthOf(record) >= noRoom.length) {
      return retryForADay(record, noRoom.until - now(), 'storage_full');
    }

    const copied = await copy(record, event);
    if (!copied) return giveUp(record, 'unreadable');
    if (noRoom && lengthOf(record) >= noRoom.length) full.delete(record.accountId);

    const { start, end, prerollOffset } = event;
    record.status = 'saved';
    record.reason = undefined;
    record.attempts = 0; // the second look gets its own retries
    record.partial = copied.partial;
    record.saved = { start, end, prerollOffset, fileIds: copied.fileIds, files: copied.files };
    return settled ? {} : wait(record, Math.max(end + RECHECK_AFTER - now(), 0));
  }

  /** One look, a few minutes later: replace the copy if Ring changed the recording. */
  async function recheck(record: ClipRecord): Promise<void> {
    const saved = record.saved!;
    const event = await findEvent(record);
    if (
      !event ||
      (event.start === saved.start &&
        event.end === saved.end &&
        event.prerollOffset === saved.prerollOffset)
    ) {
      return;
    }
    // The customer can switch encryption on after the first copy; keep the readable copy we have.
    const encrypted = await connections.withAuth(record.accountId, (auth) =>
      client.isVideoEncrypted(auth, record.deviceId),
    );
    if (encrypted) return;
    record.recording = recordingOf(event);
    const copied = await copy(record, event);
    if (!copied) return; // keep the copy we have

    const { start, end, prerollOffset } = event;
    record.saved = { start, end, prerollOffset, fileIds: copied.fileIds, files: copied.files };
    record.partial = copied.partial;
    // Only now is it safe to remove what was replaced. Best effort: the new copy is already saved.
    for (const fileId of saved.fileIds) {
      if (copied.fileIds.includes(fileId)) continue;
      try {
        await destination.remove(record.accountId, fileId);
      } catch (error) {
        logger.error('replaced clip cleanup failed', {
          accountId: record.accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
  }

  async function attempt(record: ClipRecord, devices: () => Promise<RingDevice[]>) {
    const { accountId, deviceId } = record;
    const drive = await destination.ready(accountId);
    const paired = (await stores.companions.listByAccount(accountId)).length > 0;
    const inPlan = (camera?: { locationId?: string }) =>
      billing.isEntitled(accountId, { deviceId, locationId: camera?.locationId });

    if (!drive && !paired) {
      // This is tried every minute, so do not ask Ring about a camera we know is paid.
      const cameras = await stores.cameras.list([accountId]);
      if (await inPlan(cameras.find((camera) => camera.deviceId === deviceId))) {
        return retryForADay(record, MINUTE, 'no_destination');
      }
    }
    const device = (await devices()).find((item) => item.id === deviceId);
    if (!device) return giveUp(record, 'not_authorized');
    if (!(await inPlan(device))) {
      // A missed renewal webhook must not leave a paid camera unsaved.
      await billing.reconcile(accountId);
      if (!(await inPlan(device))) {
        // Ring announced or renewed a plan that it does not list yet.
        const waitingForDrive = record.reason === 'no_destination' ? record.reason : undefined;
        if (billing.answered(accountId) === false) {
          return wait(record, now() - record.createdAt < HOUR ? MINUTE : 15 * MINUTE, waitingForDrive);
        }
        return giveUp(record, waitingForDrive ?? 'not_subscribed');
      }
    }
    if (!drive && !paired) return retryForADay(record, MINUTE, 'no_destination');
    return save(record, device, drive);
  }

  function onError(record: ClipRecord, error: unknown): Outcome {
    if (error instanceof NeedsRelinkError) return retryForADay(record, HOUR, 'relink_needed');
    if (error instanceof NoDestinationError) {
      return retryForADay(record, MINUTE, 'no_destination');
    }
    if (error instanceof DriveError && error.storageFull) {
      return driveIsFull(record);
    }
    if (error instanceof RingApiError) {
      if (error.operation === 'media download') {
        if (error.httpStatus === 416 || error.httpStatus === 425) {
          const deadline =
            Math.max(record.firstDownloadAt ?? now(), record.saved?.end ?? 0) + NOT_READY_LIMIT;
          const before = record.notReady ?? 0;
          record.notReady = before + 1;
          if (now() > deadline && before >= NOT_READY_DELAYS.length) {
            return giveUp(record, 'no_recording');
          }
          const delay = NOT_READY_DELAYS[Math.min(before, NOT_READY_DELAYS.length - 1)]!;
          return wait(record, delay + Math.floor(Math.random() * SECOND));
        }
        if (error.httpStatus === 422) return giveUp(record, 'unreadable');
        if (error.httpStatus === 400 || error.httpStatus === 404) return giveUp(record, 'failed');
      }
      // 403 (forbidden or before consent date) and 404 on device reads never self-heal. Being
      // refused the plan or the camera list says nothing about this recording, so that is retried.
      const aboutAccount =
        error.operation === 'subscription read' || error.operation === 'device list';
      if (error.httpStatus === 403 && !aboutAccount) return giveUp(record, 'not_authorized');
      if (
        error.httpStatus === 404 &&
        (error.operation === 'event history read' || error.operation === 'configuration read')
      ) {
        return giveUp(record, 'not_authorized');
      }
      if (error.httpStatus === 406) {
        logger.error('backup attempt blocked by ring', {
          accountId: record.accountId,
          attempts: record.attempts,
        });
        return retryForADay(record, HOUR, 'failed');
      }
      if (error.retryAfterMs !== undefined) {
        logger.error('backup attempt rate limited', {
          accountId: record.accountId,
          attempts: record.attempts,
          status: error.httpStatus,
        });
        return retryForADay(record, Math.max(backoff(record), error.retryAfterMs), 'failed');
      }
    }
    logger.error('backup attempt failed', {
      accountId: record.accountId,
      attempts: record.attempts,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return retryForADay(record, backoff(record), 'failed');
  }

  async function handle(snapshot: ClipRecord, devices: () => Promise<RingDevice[]>) {
    // Re-read the live row: an earlier clip in this pass may have taken a while,
    // and meanwhile this clip could have been deleted or cancelled (e.g. WH-09 revocation).
    const record = await stores.clips.get(snapshot.id);
    if (!record || record.nextAttemptAt === undefined || record.nextAttemptAt > now()) return;
    if (!(await stores.connections.get(record.accountId))) {
      await stores.clips.delete(record.id);
      return;
    }

    if (record.saved) {
      try {
        await recheck(record);
      } catch (error) {
        if (error instanceof StoppedError) throw error;
        // The first copy stays. Stop at once if access ended, Drive is off, or the revision is unreadable.
        const stopRecheck =
          error instanceof NeedsRelinkError ||
          error instanceof NoDestinationError ||
          (error instanceof RingApiError &&
            (error.httpStatus === 403 || error.httpStatus === 404 || error.httpStatus === 422));
        record.attempts += 1;
        logger.error('backup recheck failed', {
          accountId: record.accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
        if (!stopRecheck && record.attempts < 5) {
          const waitMs =
            error instanceof RingApiError && error.retryAfterMs !== undefined
              ? Math.max(backoff(record), error.retryAfterMs)
              : backoff(record);
          record.nextAttemptAt = now() + waitMs;
          await persist(record);
          return;
        }
      }
      record.nextAttemptAt = undefined;
      await persist(record);
      return;
    }

    let outcome: Outcome;
    try {
      outcome = await attempt(record, devices);
      // isDuplicate removed it: do not write it back.
      if (!(await stores.clips.get(record.id))) return;
    } catch (error) {
      if (error instanceof StoppedError) throw error;
      outcome = onError(record, error);
      record.attempts += 1; // counts failures only, so backoff starts small
    }
    record.nextAttemptAt = outcome.again === undefined ? undefined : now() + outcome.again;
    await persist(record);
  }

  async function serve({ record, devices }: Due): Promise<void> {
    try {
      await handle(record, devices);
    } catch (error) {
      if (error instanceof StoppedError) return;
      // Still due. The clips after it must not wait for whatever is wrong with this one.
      logger.error('backup record not handled', {
        accountId: record.accountId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  /** Begins what there is room for, one recording per account. */
  function begin(): void {
    while (!stopped && active.size < maxParallel) {
      const index = pending.findIndex(({ record }) => !active.has(record.accountId));
      if (index < 0) return;
      const [due] = pending.splice(index, 1);
      const { accountId } = due!.record;
      active.set(
        accountId,
        serve(due!).finally(() => {
          active.delete(accountId);
          begin();
        }),
      );
    }
  }

  /** Finds what is due now, also while earlier recordings are still on their way. */
  async function look(): Promise<void> {
    if (stopped) return;
    const deviceLists = new Map<string, Promise<RingDevice[]>>();
    // One device list per account per look.
    const devicesOf = (accountId: string) => {
      let list = deviceLists.get(accountId);
      if (!list) {
        list = connections.withAuth(accountId, (auth) => client.listDevices(auth));
        list.catch(() => deviceLists.delete(accountId));
        deviceLists.set(accountId, list);
      }
      return list;
    };
    const due = await stores.clips.listDue(now());
    pending = due.map((record) => ({ record, devices: () => devicesOf(record.accountId) }));
    begin();
  }

  /** Whoever finishes begins the next, so nobody active means nothing left. */
  async function idle(): Promise<void> {
    while (active.size > 0) await Promise.all(active.values());
  }

  return {
    /** Records a webhook. Delivering the same one twice adds nothing. */
    async accept(event: RingEvent): Promise<void> {
      // A glass break sensor has no camera.
      if (event.subType === 'glass_break' || !event.source) return;
      const kind = event.type === 'button_press' ? 'ding' : 'motion';
      const components = event.componentIds?.length ? event.componentIds : [undefined];
      const eventTime = event.timestamp ?? now();
      for (const componentId of components) {
        const id = recordId(event.accountId, event.requestId, componentId ?? '');
        if (await stores.clips.get(id)) continue;
        await stores.clips.add({
          id,
          accountId: event.accountId,
          deviceId: event.source,
          componentId,
          kind,
          subType: event.subType,
          eventTime,
          createdAt: now(),
          status: 'waiting',
          nextAttemptAt: now(),
          attempts: 0,
        });
      }
    },

    /**
     * Does everything that is due. A call made meanwhile adds what became due since, so a
     * recording that takes minutes does not hold up another customer.
     */
    async runDue(): Promise<void> {
      looking ??= look().finally(() => (looking = undefined));
      await looking;
      await idle();
    },

    /** Finishes the recordings in progress and starts no other. */
    async stop(): Promise<void> {
      stopped = true;
      pending = [];
      await looking?.catch(() => {}); // whoever asked for it reports the problem
      await idle();
    },
  };
}

export type Backup = ReturnType<typeof createBackup>;
