/**
 * Ring bills customers directly, per device. We only ever read what they paid
 * for: the Subscriptions API, refreshed by Ring's subscription webhooks.
 */
import type { RingClient } from '../ring/client.js';
import type { RingConnections } from '../ring/connections.js';
import type { BillingRecord, BillingStore } from '../store/types.js';

/** Long enough to outlive the regular check, which renews it. */
const TEST_PLAN_MS = 30 * 24 * 60 * 60_000;

export interface DeviceRef {
  deviceId: string;
  locationId?: string;
}

export interface Billing {
  /** May this device's video be backed up right now? */
  isEntitled(accountId: string, device: DeviceRef): Promise<boolean>;
  /** Re-reads Ring, in case a webhook was missed. */
  reconcile(accountId: string): Promise<void>;
  /** Whether Ring answered the latest question about this plan. Undefined after a restart. */
  answered(accountId: string): boolean | undefined;
  onSubscriptionEvent(
    accountId: string,
    type: 'subscription_activated' | 'subscription_deactivated',
    deviceIds: string[],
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
  connections.onRemoval(async (accountId) => {
    answers.delete(accountId);
  });
  function note(accountId: string, asked: number, ok: boolean): void {
    if ((answers.get(accountId)?.asked ?? 0) <= asked) answers.set(accountId, { ok, asked });
  }

  async function reconcile(accountId: string): Promise<BillingRecord> {
    const asked = ++order;
    const account = asking.get(accountId) ?? { questions: 0, latest: 0 };
    asking.set(accountId, account);
    account.questions += 1;
    try {
      const record = await read(accountId);
      const newer = account.latest > asked && (await store.get(accountId));
      if (newer) return newer;
      account.latest = asked;
      await store.put(record);
      note(accountId, asked, true);
      return record;
    } catch (error) {
      note(accountId, asked, false);
      throw error;
    } finally {
      account.questions -= 1;
      if (account.questions === 0) asking.delete(accountId);
    }
  }

  async function read(accountId: string): Promise<BillingRecord> {
    const subscriptions = await connections.withAuth(accountId, (auth) =>
      client.getSubscriptions(auth),
    );
    const active = subscriptions
      .filter((subscription) => subscription.status === 'active')
      .map(({ deviceIds, locationIds, expiresAt }) => ({ deviceIds, locationIds, expiresAt }));
    // Ring stops listing a plan that is over. Keeping it, as ended, pays for nothing
    // and lets the customer see when it ended.
    const ended = async () =>
      ((await store.get(accountId))?.coverage ?? []).map((entry) => ({
        ...entry,
        expiresAt: Math.min(entry.expiresAt, now()),
      }));
    const isTest = testAccountIds.includes(accountId);
    const testPlanEnded = isTest && (await store.get(accountId))?.testPlanEnded === true;
    const madeUpPlan = isTest && !testPlanEnded;
    const record: BillingRecord = {
      accountId,
      // A test account's made-up plan is replaced below, so its old ones must not pile up.
      coverage: active.length > 0 || madeUpPlan ? active : await ended(),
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
    return record;
  }

  return {
    async isEntitled(accountId, { deviceId, locationId }) {
      const stored = await store.get(accountId);
      if (testAccountIds.includes(accountId) && !stored?.testPlanEnded) return true;
      const record = stored ?? (await reconcile(accountId));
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

    answered: (accountId) => answers.get(accountId)?.ok,

    async onSubscriptionEvent(accountId, type, deviceIds) {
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
          }));
        } else {
          record.coverage = record.coverage.map((entry) => ({
            ...entry,
            deviceIds: entry.deviceIds.filter((id) => !deviceIds.includes(id)),
          }));
        }
        await store.put(record);
      }
      await reconcile(accountId);
      if (type === 'subscription_deactivated') {
        await onRevoked?.(accountId, deviceIds);
      }
    },
  };
}
