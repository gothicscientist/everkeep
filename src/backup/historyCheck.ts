/**
 * Finds recordings that Everkeep never heard about, or gave up on. A webhook can get lost,
 * our server can be down for longer than Ring repeats one, and Google Drive can be
 * disconnected for longer than a clip is retried. Ring's event history still lists those
 * recordings, so this reads it from time to time and hands what is missing to the backup
 * worker.
 *
 * Never discover clips before the current link or across a gap in camera coverage.
 *
 * Ring's request limit is for all customers together. So this makes one request at a time,
 * remembers per camera how far it came, and usually needs one request per camera.
 */
import { createHash } from 'node:crypto';
import type { Billing } from '../billing/ring.js';
import type { Logger } from '../log.js';
import type { RingClient, RingHistoryEvent } from '../ring/client.js';
import { NeedsRelinkError, type RingConnections } from '../ring/connections.js';
import { RingApiError } from '../ring/http.js';
import type {
  CameraRecord,
  ClipRecord,
  HistoryPosition,
  RingConnection,
  Stores,
} from '../store/types.js';
import type { Destination } from './destination.js';
import { GIVE_UP_AFTER } from './worker.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Doorbell presses can take 12 minutes to be listed, and webhooks come first. */
const SETTLE = 15 * MINUTE;
/** A long recording is listed once it ends, under the time it began. */
const OVERLAP = 6 * HOUR;
/** Ring hands out video of the past 180 days. The clip still has to be downloaded. */
const REACH = 179 * DAY;
/**
 * A clip that failed again, or that Ring does not list, is not worth asking about more often.
 * Unless it was given up for want of a place to save, and there has been one since.
 */
const LOOK_AGAIN_AFTER = 7 * DAY;
/**
 * Ring listed it, but was not ready to hand over the video. That is mostly over by the next
 * run. Once we came back to it this long after it happened, the video is taken for gone, so
 * there are two more rounds at most.
 */
const NOT_READY_FOR = LOOK_AGAIN_AFTER;
/** Per camera and run. The next run goes on from there. */
const MAX_PAGES = 50;
/** Per account, so a long backlog comes in portions. New recordings go before these. */
const MAX_WAITING = 500;

export interface HistoryCheckOptions {
  stores: Stores;
  client: RingClient;
  connections: RingConnections;
  billing: Billing;
  destination: Pick<Destination, 'ready'>;
  /** Whether Ring answered the latest questions about the plan and the cameras. */
  isCurrent: (accountId: string) => boolean;
  logger: Logger;
  now?: () => number;
  maxPages?: number;
  maxWaiting?: number;
}

type Listed = RingHistoryEvent & { kind: 'motion' | 'ding' };

/** What is the same for all cameras of one account during one run. */
interface Account {
  connection: RingConnection;
  startedAt: number;
  /** Google Drive is connected. */
  drive: boolean;
  /** How many more clips may be queued. */
  room: number;
  /** Google Drive took a clip of this time, so older ones that did not fit can be tried again. */
  fullBefore: number;
  /** When Google Drive last took a clip. */
  roomAt: number;
  /** When Google Drive or a computer was last connected. */
  connectedAt: number;
}

export function createHistoryCheck(options: HistoryCheckOptions) {
  const { stores, client, connections, billing, destination, isCurrent, logger } = options;
  const now = options.now ?? Date.now;
  const maxPages = options.maxPages ?? MAX_PAGES;
  const maxWaiting = options.maxWaiting ?? MAX_WAITING;
  let stopped = false;

  /**
   * Clips we came back to before these times can have another try. A clip is tried for a
   * day, so one queued longer ago than that had been given up when the place came back.
   */
  function lookedBefore({ startedAt, connectedAt, roomAt }: Account) {
    const any = startedAt - LOOK_AGAIN_AFTER;
    return {
      any,
      no_destination: Math.max(any, connectedAt - GIVE_UP_AFTER),
      storage_full: Math.max(any, roomAt - GIVE_UP_AFTER),
    };
  }

  /** Not saved, but the reason can be over by now. */
  function canRetry(clip: ClipRecord, account: Account): boolean {
    if (clip.status !== 'not_saved' || clip.nextAttemptAt !== undefined) return false;
    const { fullBefore, startedAt } = account;
    // One noted as not listed by this very run can still be on the next page.
    const lookedAt = clip.lookedAgainAt ?? 0;
    const { any, no_destination, storage_full } = lookedBefore(account);
    const before = clip.unlisted
      ? any
      : clip.reason === 'no_destination'
        ? no_destination
        : clip.reason === 'storage_full'
          ? storage_full
          : any;
    if (lookedAt < startedAt && lookedAt >= before) return false;
    switch (clip.reason) {
      case 'no_destination':
        return true;
      case 'failed':
        return lookedAt === 0 || lookedAt >= startedAt; // once: it was tried for a day before
      case 'storage_full':
        return clip.eventTime < fullBefore;
      case 'no_recording':
        if (!clip.eventId) return true; // Ring listed it later than the worker looked
        // A computer asks for it by itself, and says so when Ring no longer has it.
        if (!account.drive) return false;
        return lookedAt >= startedAt
          ? clip.unlisted === true
          : lookedAt < clip.eventTime + NOT_READY_FOR;
      default:
        return false;
    }
  }

  const recordingOf = ({ start, end, prerollOffset }: RingHistoryEvent) => ({
    start,
    end,
    prerollOffset,
    version: `${start}-${end}-${prerollOffset ?? 'none'}`,
    settled: true as const,
  });

  async function queueNew(account: Account, camera: CameraRecord, event: Listed): Promise<void> {
    const { accountId, deviceId } = camera;
    // Ring's history does not say which camera module saw it, so each of them gets a clip.
    for (const componentId of camera.components?.map(({ id }) => id) ?? [undefined]) {
      await stores.clips.add({
        // The same every time, so a repeated check adds nothing.
        id: createHash('sha256')
          .update(['history', accountId, event.id, componentId ?? ''].join('\n'))
          .digest('hex')
          .slice(0, 32),
        accountId,
        deviceId,
        deviceName: camera.name,
        locationId: camera.locationId,
        componentId,
        kind: event.kind,
        eventTime: Math.min(event.start + (event.prerollOffset ?? 0), event.end),
        createdAt: now(),
        status: 'waiting',
        nextAttemptAt: now(),
        attempts: 0,
        eventId: event.id,
        recording: recordingOf(event),
      });
      account.room -= 1;
    }
  }

  async function queueAgain(account: Account, id: string, event: Listed): Promise<void> {
    const clip = await stores.clips.get(id);
    if (!clip || !canRetry(clip, account)) return;
    await stores.clips.update({
      ...clip,
      status: 'waiting',
      reason: undefined,
      nextAttemptAt: now(),
      attempts: 0,
      firstDownloadAt: undefined,
      notReady: undefined,
      lookedAgainAt: now(),
      unlisted: undefined,
      eventId: event.id,
      recording: recordingOf(event),
    });
    account.room -= 1;
  }

  /** Compares what Ring lists with what we have, between these times. */
  async function compare(
    account: Account,
    camera: CameraRecord,
    listed: Listed[],
    { from, before, settledBefore, discoverFrom }: {
      from: number;
      before: number;
      settledBefore: number;
      discoverFrom: number;
    },
  ): Promise<{ queued: number; again: number }> {
    const { accountId, deviceId } = camera;
    const clips = (
      await stores.clips.listByAccount(accountId, {
        from,
        before: Math.max(before, ...listed.map(({ end }) => end + 1)),
      })
    ).filter((clip) => clip.deviceId === deviceId);
    const unlisted = new Set(clips);
    const count = { queued: 0, again: 0 };

    for (const event of listed) {
      let known = clips.filter((clip) =>
        clip.eventId
          ? clip.eventId === event.id
          : clip.kind === event.kind && event.start <= clip.eventTime && clip.eventTime <= event.end,
      );
      known.forEach((clip) => unlisted.delete(clip));
      if (event.end > settledBefore) continue;
      if (known.length === 0) {
        known = (await stores.clips.listByEvent(accountId, event.id)).filter(
          (clip) => clip.deviceId === deviceId,
        );
      }
      // A paid clip may have waited for Drive through a lapse. That is the only
      // reason to revisit the older pages. Never import other recordings from them.
      if (event.start < discoverFrom) {
        known = known.filter((clip) => clip.reason === 'no_destination');
        if (known.length === 0) continue;
      }
      if (known.length === 0) {
        await queueNew(account, camera, event);
        count.queued += 1;
      }
      for (const clip of known) {
        if (!canRetry(clip, account)) continue;
        await queueAgain(account, clip.id, event);
        count.again += 1;
      }
    }

    // Ring does not list these. Without a note, every run would read back to the oldest one.
    for (const { id, eventTime } of unlisted) {
      if (eventTime >= before) continue;
      const clip = await stores.clips.get(id);
      if (eventTime < discoverFrom && clip?.reason !== 'no_destination') continue;
      if (clip && canRetry(clip, account)) {
        await stores.clips.update({ ...clip, lookedAgainAt: now(), unlisted: true });
      }
    }
    return count;
  }

  async function checkCamera(account: Account, camera: CameraRecord): Promise<void> {
    const { accountId, deviceId } = camera;
    const position: HistoryPosition = (await stores.historyPositions.get(accountId, deviceId)) ?? {
      accountId,
      deviceId,
    };
    const floor = Math.max(
      account.connection.confirmedAt,
      now() - REACH,
      position.retrySince ?? position.since ?? 0,
    );
    const discoverFrom = Math.max(floor, position.since ?? 0);
    const total = { queued: 0, again: 0 };
    let pages = 0;

    /** False when there is more to read, for the next run. */
    async function read(resume?: HistoryPosition['unfinished']): Promise<boolean> {
      const settledBefore = now() - SETTLE;
      let to = resume?.to ?? settledBefore;
      if (to <= floor) return true;
      const gap = await stores.clips.firstGap(accountId, deviceId, {
        from: floor,
        discoverFrom,
        lookedBefore: lookedBefore(account),
        fullBefore: account.fullBefore,
        notReadyFor: account.drive ? NOT_READY_FOR : undefined,
      });
      const from = Math.min(
        Math.max(discoverFrom, (position.checkedTo ?? discoverFrom) - OVERLAP),
        Math.max(floor, (gap ?? Infinity) - OVERLAP),
      );
      if (to <= from) return true;
      let key = resume?.key;
      /** The pages so far cover everything from here on. */
      let covered = resume?.covered ?? to;

      for (;;) {
        if (stopped || pages >= maxPages || account.room <= 0) return false;
        pages += 1;
        const page = await connections.withAuth(accountId, (auth) =>
          client.listEventPage(auth, deviceId, key),
        );
        const starts = page.events.map(({ start }) => start);
        const oldest = Math.min(covered, ...starts);
        // Ring can name a next page after an empty one, forever.
        const isLast = starts.length === 0 || !page.next || page.next === key;
        const reached = Math.max(floor, isLast ? Math.min(from, oldest) : oldest);

        const listed = page.events.filter(
          (event): event is Listed => event.kind !== undefined && event.start >= floor,
        );
        // Still recording, or only just over: the next run has to see it again.
        for (const { start, end } of listed) if (end > settledBefore) to = Math.min(to, start);
        const { queued, again } = await compare(account, camera, listed, {
          from: reached,
          discoverFrom,
          before: covered,
          settledBefore,
        });
        total.queued += queued;
        total.again += again;

        covered = reached;
        if (isLast || oldest < from) break;
        key = page.next;
        position.unfinished = { key: key!, to, covered };
        await stores.historyPositions.put(position);
      }
      position.checkedTo = Math.max(position.checkedTo ?? 0, to);
      position.unfinished = undefined;
      await stores.historyPositions.put(position);
      return true;
    }

    try {
      // What the last run left first, then everything since that run began.
      if (!position.unfinished || (await read(position.unfinished))) await read();
    } catch (error) {
      // The key of the next page may not last. Without it, the next run starts at the top.
      if (error instanceof RingApiError && error.httpStatus === 400 && position.unfinished) {
        await stores.historyPositions.put({ ...position, unfinished: undefined });
      }
      throw error;
    } finally {
      if (total.queued + total.again > 0) {
        logger.info('missed clips queued', { accountId, ...total });
      }
    }
  }

  /** Ring refuses our server for now, so other customers would get the same answer. */
  const concernsAll = (error: unknown) =>
    error instanceof RingApiError && (error.httpStatus === 429 || error.httpStatus === 406);

  async function checkAccount(connection: RingConnection): Promise<void> {
    const { accountId } = connection;
    // Without an answer, "not in the plan" is not known and would skip clips for good.
    if (!isCurrent(accountId)) return;
    const saving: CameraRecord[] = [];
    for (const camera of await stores.cameras.list([accountId])) {
      const { deviceId, locationId } = camera;
      if (
        !camera.removedAt &&
        !camera.encrypted &&
        (await billing.isEntitled(accountId, { deviceId, locationId }))
      ) {
        saving.push(camera);
      } else {
        // Once it is saved again, that starts from here.
        const at = now();
        const previous = await stores.historyPositions.get(accountId, deviceId);
        const retrySince = camera.removedAt || camera.encrypted
          ? at
          : previous?.retrySince ?? previous?.since ?? connection.confirmedAt;
        await stores.historyPositions.put({ accountId, deviceId, since: at, retrySince, checkedTo: at });
      }
    }
    // Nowhere to save: what is missed until then is found once there is.
    const drive = await destination.ready(accountId);
    const cloud = (await stores.cloud.get(accountId))?.connectedAt ?? 0;
    const computers = await stores.companions.listByAccount(accountId);
    if (!drive && computers.length === 0) return;

    const waiting = await stores.clips.listScheduled(accountId);
    const isFull = waiting.some((clip) => clip.reason === 'storage_full');
    const newest = isFull ? undefined : await stores.clips.lastInDrive(accountId);
    const account: Account = {
      connection,
      startedAt: now(),
      drive,
      room: maxWaiting - waiting.length,
      fullBefore: newest?.eventTime ?? 0,
      roomAt: newest?.saved?.files?.[0]?.savedAt ?? 0,
      connectedAt: Math.max(
        (drive && (await stores.drive.get(accountId))?.connectedAt) || 0,
        drive ? cloud : 0,
        ...computers.map(({ pairedAt }) => pairedAt),
      ),
    };
    for (const camera of saving) {
      if (stopped) return;
      try {
        await checkCamera(account, camera);
      } catch (error) {
        if (error instanceof NeedsRelinkError || concernsAll(error)) throw error;
        logger.error('camera history not checked', {
          accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
  }

  return {
    /** One pass over all accounts, or over `only` these. Safe to repeat and to interrupt. */
    async run(only?: string[]): Promise<void> {
      for (const connection of await stores.connections.list()) {
        if (stopped) return;
        if (only && !only.includes(connection.accountId)) continue;
        if (connection.status !== 'active') continue;
        try {
          await checkAccount(connection);
        } catch (error) {
          logger.error('account history not checked', {
            accountId: connection.accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
          if (concernsAll(error)) return;
        }
      }
    },

    /** The server is stopping: ends after the request under way. */
    stop(): void {
      stopped = true;
    },
  };
}
