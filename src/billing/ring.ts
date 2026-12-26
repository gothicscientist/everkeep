/**
 * Ring bills customers directly, per device. We only ever read what they paid
 * for: the Subscriptions API, refreshed by Ring's subscription webhooks.
 */
import type { RingClient } from '../ring/client.js';
import type { RingConnections } from '../ring/connections.js';
import type { BillingRecord, BillingStore, PlanCoverage } from '../store/types.js';

/** Long enough to outlive the regular check, which renews it. */
const TEST_PLAN_MS = 30 * 24 * 60 * 60_000;
/** How long after Ring announced a plan its list may still leave it out. */
const CONFIRM_WITHIN_MS = 60 * 60_000;

/** How long a plan may be past its date before we take it for over, although Ring did not say so. */
const RENEWS_WITHIN_MS = 24 * 60 * 60_000;

/**
 * What ran out in the past day without a word from Ring, which tells us when a plan ends. The
 * new month is then probably paid, and Ring's notice or list is late. It pays for nothing yet.
 */
export function awaitingRenewal(record: BillingRecord | undefined, now: number): PlanCoverage[] {
  const coverage = record?.coverage ?? [];
  const active = coverage.filter(({ expiresAt }) => expiresAt > now);
  const has = (kind: 'deviceIds' | 'locationIds') => (id: string) =>
    active.some((entry) => entry[kind].includes(id));
  return coverage.filter(
    ({ deviceIds, locationIds, expiresAt, ended }) =>
      !ended &&
      expiresAt <= now &&
      expiresAt > now - RENEWS_WITHIN_MS &&
      !(deviceIds.every(has('deviceIds')) && locationIds.every(has('locationIds'))),
  );
}

/** Ring announced a plan that it does not list yet. The event is worth another try. */
class PlanNotListedError extends Error {
  override name = 'PlanNotListedError';
}

export interface DeviceRef {
  deviceId: string;
  locationId?: string;
}

export interface Billing {
  /** May this device's video be backed up right now? */
  isEntitled(accountId: string, device: DeviceRef): Promise<boolean>;
  /** Re-reads Ring, in case a webhook was missed. */
  reconcile(accountId: string): Promise<void>;
  /**
   * Whether Ring answered the latest question about this plan. Undefined after a restart.
   * False too while Ring's list leaves out a plan that it just announced, or that ran out
   * without Ring saying that it ended.
   */
  answered(accountId: string): boolean | undefined;
  onSubscriptionEvent(
    accountId: string,
    type: 'subscription_activated' | 'subscription_deactivated',
    deviceIds: string[],
    /** When Ring sent the event. */
    at?: number,
    subscriptionId?: string,
  ): Promise<void>;
  /**
   * The same from before the link: customers pay in Ring first. It pays for nothing and asks
   * Ring nothing, but until Ring lists the plan nobody is told to pay again.
   */
  onEarlySubscriptionEvent(
    accountId: string,
    type: 'subscription_activated' | 'subscription_deactivated',
    deviceIds: string[],
    at?: number,
  ): Promise<void>;
}

export interface RingBillingOptions {
  store: BillingStore;
  client: RingClient;
  connections: RingConnections;
  /**
   * Staging only. Ring lists no subscriptions for staging users, so these named
   * test accounts are let through without paying, and get a made-up plan of 30 days.
   * Ring's cancel event ends that plan for the whole account until the next start event,
   * because those events are all that the Ring Emulator sends.
   */
  testAccountIds?: string[];
  /** Motion that arrived after payment but before its confirmation can now be retried. */
  onActivated?: (accountId: string, deviceIds: string[], since: number) => Promise<void>;
  /** Called after deactivation reconciliation so pending jobs for revoked devices can be stopped. */
  onRevoked?: (accountId: string, deviceIds: string[]) => Promise<void>;
  now?: () => number;
}

export function createRingBilling(options: RingBillingOptions): Billing {
  const { store, client, connections, testAccountIds = [], onRevoked } = options;
  const now = options.now ?? Date.now;

  /**
   * Accounts that Ring is being asked about right now. Two answers can arrive in the wrong
   * order, and the older one would then undo a payment or a cancellation. `latest` is the
   * number of the newest question or deactivation that the stored record includes.
   */
  const asking = new Map<string, { questions: number; latest: number }>();
  let order = 0;

  /** How the latest question about each plan ended, so a silent Ring is not taken for "no plan". */
  const answers = new Map<string, { ok: boolean; asked: number }>();
  /** When Ring said that a plan ended, by device or '' for all: older start events do not count. */
  const endedAt = new Map<string, Map<string, number>>();
  /** Announced or renewed plans that Ring does not list yet, so a customer who paid is not told to pay. */
  const announced = new Map<string, { deviceIds: string[]; until: number }>();
  connections.onRemoval(async (accountId) => {
    answers.delete(accountId);
    announced.delete(accountId);
    endedAt.delete(accountId);
  });

  /** Whether the record has the plan that was announced. */
  function lists(record: BillingRecord, deviceIds: string[]): boolean {
    const active = record.coverage.filter((entry) => entry.expiresAt > now());
    // Which cameras a location has is not known here.
    if (deviceIds.length === 0 || active.some((entry) => entry.locationIds.length > 0)) {
      return active.length > 0;
    }
    return deviceIds.every((id) => active.some((entry) => entry.deviceIds.includes(id)));
  }

  /** Takes the devices of a plan that ended out of what was announced. */
  function forget(accountId: string, deviceIds: string[], at: number | undefined): void {
    if (at !== undefined) {
      const ended = endedAt.get(accountId) ?? new Map<string, number>();
      endedAt.set(accountId, ended);
      for (const id of deviceIds.length > 0 ? deviceIds : ['']) ended.set(id, at);
    }
    const plan = announced.get(accountId);
    const left = plan?.deviceIds.filter((id) => !deviceIds.includes(id)) ?? [];
    if (plan && deviceIds.length > 0 && left.length > 0) {
      announced.set(accountId, { ...plan, deviceIds: left });
    } else {
      announced.delete(accountId);
    }
  }

  /** Until then, Ring's list may leave out a plan for these devices. */
  function expect(accountId: string, deviceIds: string[], until: number): void {
    const before = announced.get(accountId);
    announced.set(accountId, {
      deviceIds: [...new Set([...(before?.deviceIds ?? []), ...deviceIds])],
      until: Math.max(before?.until ?? 0, until),
    });
  }

  /** Whether a start event from then still counts for this device, or '' for all. */
  function holds(accountId: string, id: string, at: number): boolean {
    const ended = endedAt.get(accountId);
    return at > Math.max(ended?.get(id) ?? 0, ended?.get('') ?? 0);
  }

  function isUnconfirmed(accountId: string): boolean {
    const plan = announced.get(accountId);
    if (plan && plan.until <= now()) announced.delete(accountId);
    return announced.has(accountId);
  }

  function note(accountId: string, asked: number, ok: boolean): void {
    if ((answers.get(accountId)?.asked ?? 0) <= asked) answers.set(accountId, { ok, asked });
  }

  async function reconcile(accountId: string) {
    const asked = ++order;
    const account = asking.get(accountId) ?? { questions: 0, latest: 0 };
    asking.set(accountId, account);
    account.questions += 1;
    try {
      const { record, subscriptions } = await read(accountId);
      const newer = account.latest > asked && (await store.get(accountId));
      // An older answer must never reopen jobs after a newer cancellation.
      if (newer) return { record: newer, subscriptions: [] };
      account.latest = asked;
      await store.put(record);
      note(accountId, asked, true);
      const plan = announced.get(accountId);
      if (plan && lists(record, plan.deviceIds)) announced.delete(accountId);
      for (const { deviceIds, expiresAt } of awaitingRenewal(record, now())) {
        expect(accountId, deviceIds, expiresAt + RENEWS_WITHIN_MS);
      }
      return { record, subscriptions };
    } catch (error) {
      note(accountId, asked, false);
      throw error;
    } finally {
      account.questions -= 1;
      if (account.questions === 0) asking.delete(accountId);
    }
  }

  async function read(accountId: string) {
    const subscriptions = await connections.withAuth(accountId, (auth) =>
      client.getSubscriptions(auth),
    );
    const active = subscriptions
      .filter((subscription) => subscription.status === 'active')
      .map(({ deviceIds, locationIds, expiresAt }) => ({ deviceIds, locationIds, expiresAt }));
    // Ring stops listing a plan that is over. Keeping it, as ended, pays for nothing
    // and lets the customer see when it ended.
    const ended = async () =>
      ((await store.get(accountId))?.coverage ?? []).map((entry) =>
        entry.expiresAt > now() ? { ...entry, expiresAt: now(), ended: true } : entry,
      );
    // Each camera can have its own plan and date, so one can be late while others are listed.
    const late = async () => {
      return awaitingRenewal(await store.get(accountId), now()).filter(
        ({ deviceIds, locationIds }) =>
          !active.some(
            (listed) =>
              deviceIds.every((id) => listed.deviceIds.includes(id)) &&
              locationIds.every((id) => listed.locationIds.includes(id)),
          ),
      );
    };
    const isTest = testAccountIds.includes(accountId);
    const testPlanEnded = isTest && (await store.get(accountId))?.testPlanEnded === true;
    const madeUpPlan = isTest && !testPlanEnded;
    const record: BillingRecord = {
      accountId,
      // A test account's made-up plan is replaced below, so its old ones must not pile up.
      coverage: madeUpPlan
        ? active
        : active.length > 0
          ? [...active, ...(await late())]
          : await ended(),
      updatedAt: now(),
      ...(testPlanEnded && { testPlanEnded }),
    };
    if (madeUpPlan) {
      // In the record too, so pages and emails say what saving does.
      const devices = await connections.withAuth(accountId, (auth) => client.listDevices(auth));
      record.coverage.push({
        deviceIds: devices.map(({ id }) => id),
        locationIds: [],
        expiresAt: now() + TEST_PLAN_MS,
      });
    }
    return { record, subscriptions };
  }

  return {
    async isEntitled(accountId, { deviceId, locationId }) {
      const stored = await store.get(accountId);
      if (testAccountIds.includes(accountId) && !stored?.testPlanEnded) return true;
      const record = stored ?? (await reconcile(accountId)).record;
      return record.coverage.some(
        (entry) =>
          entry.expiresAt > now() &&
          (entry.deviceIds.includes(deviceId) ||
            (locationId !== undefined && entry.locationIds.includes(locationId))),
      );
    },

    async reconcile(accountId) {
      await reconcile(accountId);
    },

    answered: (accountId) => (isUnconfirmed(accountId) ? false : answers.get(accountId)?.ok),

    async onSubscriptionEvent(accountId, type, deviceIds, at, subscriptionId) {
      // Revoke first so a failed read cannot leave access open; the read then
      // restores anything another subscription still covers.
      const account = asking.get(accountId);
      const isTest = testAccountIds.includes(accountId);
      if (account && (isTest || type === 'subscription_deactivated')) account.latest = ++order;
      const record =
        (await store.get(accountId)) ??
        (isTest ? { accountId, coverage: [], updatedAt: now() } : undefined);
      if (isTest && record) {
        record.testPlanEnded = type === 'subscription_deactivated';
        if (type === 'subscription_activated') await store.put(record);
      }
      if (type === 'subscription_deactivated' && record) {
        if (isTest || deviceIds.length === 0) {
          // Location-wide or unscoped deactivation: expire active coverage immediately until reconciled.
          record.coverage = record.coverage.map((entry) => ({
            ...entry,
            expiresAt: Math.min(entry.expiresAt, now()),
            ended: true,
          }));
        } else {
          record.coverage = record.coverage.map((entry) => ({
            ...entry,
            deviceIds: entry.deviceIds.filter((id) => !deviceIds.includes(id)),
            // Which cameras a location has is not known here. Ring's list is, right below.
            ...(entry.locationIds.length > 0 && { ended: true }),
          }));
        }
        // Newer than the last list, also when Ring cannot be asked: see the alerts.
        record.updatedAt = now();
        await store.put(record);
      }
      if (type === 'subscription_deactivated') {
        forget(accountId, deviceIds, at);
        await reconcile(accountId);
        await onRevoked?.(accountId, deviceIds);
        return;
      }
      const { record: updated, subscriptions } = await reconcile(accountId);
      const sentAt = at ?? 0;
      const until = sentAt + CONFIRM_WITHIN_MS;
      if (isTest || until <= now()) return;
      const expected = deviceIds.filter((id) => holds(accountId, id, sentAt));
      if (deviceIds.length > 0 ? expected.length === 0 : !holds(accountId, '', sentAt)) return;
      // Only the signed event and the current list together identify which cameras
      // were paid for then. A different subscription covering one now is not enough.
      const matching =
        subscriptionId &&
        subscriptions.find(
          (item) => item.id === subscriptionId && item.status === 'active' && item.expiresAt > now(),
        );
      if (matching) {
        const confirmed = expected.filter((id) => matching.deviceIds.includes(id));
        if (confirmed.length) await options.onActivated?.(accountId, confirmed, sentAt);
      }
      if (lists(updated, expected)) return;
      expect(accountId, expected, until);
      throw new PlanNotListedError();
    },

    async onEarlySubscriptionEvent(accountId, type, deviceIds, at = 0) {
      // Some of these never link, and nothing else would forget them.
      for (const [id, { until }] of announced) if (until <= now()) announced.delete(id);
      const until = at + CONFIRM_WITHIN_MS;
      if (type === 'subscription_deactivated') {
        const plan = announced.get(accountId);
        if (plan && plan.until <= until) forget(accountId, deviceIds, undefined);
        return;
      }
      if (testAccountIds.includes(accountId) || until <= now()) return;
      const expected = deviceIds.filter((id) => holds(accountId, id, at));
      if (deviceIds.length > 0 ? expected.length === 0 : !holds(accountId, '', at)) return;
      const record = await store.get(accountId);
      if (record && lists(record, expected)) return;
      expect(accountId, expected, until);
    },
  };
}
