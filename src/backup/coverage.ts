/**
 * What Everkeep knows about each camera: is it paid for, can its video be read,
 * and when was it offline. Ring's webhooks say most of it. A regular check
 * catches the rest, such as a camera deleted in Ring, which sends no webhook.
 */
import { awaitingRenewal, type Billing } from '../billing/ring.js';
import type { Logger } from '../log.js';
import type { RingClient } from '../ring/client.js';
import type { RingConnections } from '../ring/connections.js';
import type { Stores } from '../store/types.js';
import type { RingEvent } from '../webhooks/ringEvent.js';

const WEEK_MS = 7 * 24 * 60 * 60_000;
/** Ring normally answers well within this. Without an answer, the page opens and says so. */
const FIRST_CHECK_WAIT_MS = 3_500;
/** A page asks again this long after a check that failed. The regular check is hours away. */
const ASK_AGAIN_MS = 60_000;

export interface Camera {
  id: string;
  name: string;
  /** False when Ring did not tell us, so it could be a sensor. */
  isCamera: boolean;
  inPlan: boolean;
  /** Undefined when Ring did not tell us. */
  encrypted?: boolean;
  online?: boolean;
  /** Ring said motion detection is off, so it reports no motion. */
  motionOff?: boolean;
  /** Events of the past 7 days not saved because the camera is not in the plan. */
  missed: number;
}

export interface CoverageOptions {
  stores: Stores;
  client: RingClient;
  connections: RingConnections;
  billing: Billing;
  logger: Logger;
  now?: () => number;
  /** How long a page waits for the first check after a restart. */
  firstCheckWaitMs?: number;
}

export function createCoverage(options: CoverageOptions) {
  const { stores, client, connections, billing, logger } = options;
  const now = options.now ?? Date.now;
  const firstCheckWaitMs = options.firstCheckWaitMs ?? FIRST_CHECK_WAIT_MS;

  const readEncryption = (accountId: string, deviceId: string) =>
    connections.withAuth(accountId, (auth) => client.isVideoEncrypted(auth, deviceId));

  async function find(accountId: string, deviceId: string) {
    const cameras = await stores.cameras.list([accountId]);
    return cameras.find((camera) => camera.deviceId === deviceId && !camera.removedAt);
  }

  /** Whether Ring answered the latest camera check of an account. Empty after a restart. */
  const answered = new Map<string, { ok: boolean; check: number; at: number }>();
  let checks = 0;
  connections.onRemoval(async (accountId) => {
    answered.delete(accountId);
  });
  /**
   * First checks under way, so that pages opened together ask Ring once. Each settles when
   * Ring answers or when pages have waited long enough, whichever comes first.
   */
  const firstChecks = new Map<string, Promise<void>>();
  /** First checks that go on, but that pages no longer wait for. */
  const overdue = new Set<string>();

  /** Notes how a check ended, unless one that started later has already ended. */
  function note(accountId: string, check: number, ok: boolean): void {
    if ((answered.get(accountId)?.check ?? 0) <= check) {
      answered.set(accountId, { ok, check, at: now() });
    }
  }

  function firstCheck(accountId: string): Promise<void> {
    let settled = firstChecks.get(accountId);
    if (!settled) {
      settled = new Promise((done) => {
        const timer = setTimeout(() => {
          overdue.add(accountId);
          done();
        }, firstCheckWaitMs);
        timer.unref?.();
        // Without an answer, isCurrent is false: the page says that it does not know.
        void ask(accountId)
          .catch(() => undefined)
          .finally(() => {
            clearTimeout(timer);
            overdue.delete(accountId);
            firstChecks.delete(accountId);
            done();
          });
      });
      firstChecks.set(accountId, settled);
    }
    return settled;
  }

  /** Asks Ring for the cameras and notes what changed. */
  async function sync(accountId: string): Promise<void> {
    const check = ++checks;
    try {
      await readCameras(accountId);
      note(accountId, check, true);
    } catch (error) {
      note(accountId, check, false);
      throw error;
    }
  }

  /** Asks Ring for the plan and the cameras. */
  async function ask(accountId: string): Promise<void> {
    const check = ++checks;
    try {
      // The customer has often just paid: do not rely on the webhook having arrived.
      await billing.reconcile(accountId);
      await sync(accountId);
    } catch (error) {
      // Without the plan, the cameras were not asked for either.
      note(accountId, check, false);
      throw error;
    }
  }

  async function readCameras(accountId: string): Promise<void> {
    // Taken before asking: an event that arrives meanwhile is newer than the answer.
    const checkedAt = now();
    const devices = await connections.withAuth(accountId, (auth) => client.listDevices(auth));
    // One that Ring says nothing about stays in: showing a sensor beats hiding a camera.
    const cameras = devices.filter((device) => device.camera !== false);
    const known = new Map(
      (await stores.cameras.list([accountId])).map((camera) => [camera.deviceId, camera]),
    );
    for (const { id, name, locationId, online, ...device } of cameras) {
      // What a device is does not change, so an answer without it does not undo it.
      const { isCamera, components } = device.camera
        ? { isCamera: true, components: device.components }
        : { isCamera: false, ...known.get(id) };
      const encrypted =
        device.encrypted ?? (await readEncryption(accountId, id).catch(() => undefined));
      await stores.cameras.put({
        accountId,
        deviceId: id,
        name,
        locationId,
        isCamera,
        encrypted,
        motionOff: device.motionOff || undefined,
        components,
        checkedAt,
      });
      if (online !== undefined) {
        await stores.cameras.observe({
          accountId,
          deviceId: id,
          at: checkedAt,
          state: online ? 'online' : 'offline',
          source: 'check',
        });
      }
    }

    const listed = new Set(cameras.map((camera) => camera.id));
    for (const camera of await stores.cameras.list([accountId])) {
      // One that was added while we asked is newer than the answer.
      if (listed.has(camera.deviceId) || camera.removedAt || camera.checkedAt > checkedAt) continue;
      await stores.cameras.put({ ...camera, checkedAt, removedAt: checkedAt });
      await stores.cameras.observe({
        accountId,
        deviceId: camera.deviceId,
        at: checkedAt,
        state: 'removed',
        source: 'check',
      });
      await cancelScheduledClips(accountId, camera.deviceId);
    }
  }

  /** Stops pending downloads and rechecks for a removed device without deleting saved clips. */
  async function cancelScheduledClips(accountId: string, deviceId: string): Promise<void> {
    let cancelled = 0;
    for (const clip of await stores.clips.listScheduled(accountId)) {
      if (clip.deviceId !== deviceId) continue;
      if (await stores.clips.cancel(clip.id, 'not_authorized')) cancelled += 1;
    }
    if (cancelled > 0) {
      logger.info('removed device jobs cancelled', { accountId, cancelled });
    }
  }

  const inPlan = (accountId: string, camera: { deviceId: string; locationId?: string }) =>
    billing.isEntitled(accountId, { deviceId: camera.deviceId, locationId: camera.locationId });

  return {
    sync,

    /** False when the latest check failed or is overdue: do not present what is stored as true now. */
    isCurrent: (accountId: string) => answered.get(accountId)?.ok ?? !overdue.has(accountId),

    /**
     * False when Ring did not answer the latest question about the plan. Then "no plan" is not
     * known, also when a later check of only the cameras worked.
     */
    isPlanCurrent: (accountId: string) => billing.answered(accountId) ?? !overdue.has(accountId),

    /** False after a restart, until the first check: what is stored can be from long ago. */
    wasChecked: (accountId: string) => answered.has(accountId),

    /**
     * Asks Ring about accounts not checked since a restart, or since their plan ran out,
     * before a page shows them. Once, or again a while after it did not answer.
     * A silent Ring holds the page for a few seconds only; the check itself goes on.
     */
    async checkFirst(accountIds: string[]): Promise<void> {
      const isDue = async (id: string) => {
        const last = answered.get(id);
        const plan = billing.answered(id);
        if (!last || plan === undefined) return true;
        const ranOut = awaitingRenewal(await stores.billing.get(id), now());
        if (ranOut.some(({ expiresAt }) => expiresAt > last.at)) return true;
        return !(last.ok && plan) && now() - last.at >= ASK_AGAIN_MS;
      };
      await Promise.all(
        accountIds.map(async (id) => {
          if (await isDue(id)) await firstCheck(id);
        }),
      );
    },

    /** `asOf` is set when Ring did not answer and this is what it said before. */
    async list(accountId: string): Promise<{ cameras: Camera[]; asOf?: number }> {
      let failure: unknown;
      try {
        await ask(accountId);
      } catch (error) {
        failure = error;
      }
      const known = (await stores.cameras.list([accountId])).filter((camera) => !camera.removedAt);
      if (failure) {
        if (known.length === 0) throw failure;
        logger.error('camera check failed', {
          accountId,
          error: failure instanceof Error ? failure.name : 'unknown',
        });
      }
      const missed = await stores.archive.missed(accountId, now() - WEEK_MS);
      const cameras = await Promise.all(
        known.map(async (camera) => ({
          id: camera.deviceId,
          name: camera.name,
          isCamera: camera.isCamera,
          inPlan: await inPlan(accountId, camera),
          encrypted: camera.encrypted,
          online: camera.online,
          motionOff: camera.motionOff,
          missed: missed.get(camera.deviceId) ?? 0,
        })),
      );
      return failure
        ? { cameras, asOf: Math.min(...known.map((camera) => camera.checkedAt)) }
        : { cameras };
    },

    /** Asks Ring about one camera's encryption right now. Undefined if it is not theirs. */
    async recheck(accountId: string, deviceId: string) {
      const camera = await find(accountId, deviceId);
      if (!camera) return undefined;
      const checkedAt = now();
      const encrypted = await readEncryption(accountId, deviceId);
      await stores.cameras.put({ ...camera, encrypted, checkedAt });
      return {
        name: camera.name,
        isCamera: camera.isCamera,
        encrypted,
        inPlan: await inPlan(accountId, camera),
      };
    },

    /** Webhooks: online, offline, added, removed. Safe to repeat, in any order. */
    async onCameraChange(event: RingEvent): Promise<void> {
      const { accountId, type, source: deviceId } = event;
      if (type !== 'device_online' && type !== 'device_offline') {
        // Ring sends one per permission, so only its device list says what is true now.
        // A newly shared camera may already be paid for, with the plan webhook still
        // on its way. Check before showing an offer. Repeated scopes need only a sync.
        if (type === 'device_added' && deviceId && !(await find(accountId, deviceId))) {
          await ask(accountId);
        } else {
          await sync(accountId);
        }
        return;
      }
      if (!deviceId) return;
      if (!(await find(accountId, deviceId))) {
        await sync(accountId);
        if (!(await find(accountId, deviceId))) return; // a sensor
      }
      await stores.cameras.observe({
        accountId,
        deviceId,
        at: Math.min(event.timestamp ?? now(), now()),
        state: type === 'device_online' ? 'online' : 'offline',
        source: 'event',
      });
    },
  };
}

export type Coverage = ReturnType<typeof createCoverage>;
