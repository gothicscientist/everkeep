/**
 * Ring bills customers directly, per device. We only ever read what they paid
 * for: the Subscriptions API, refreshed by Ring's subscription webhooks.
 */
import type { RingClient } from '../ring/client.js';
import type { RingConnections } from '../ring/connections.js';
import type { BillingRecord, BillingStore } from '../store/types.js';

export interface DeviceRef {
  deviceId: string;
  locationId?: string;
}

export interface Billing {
  /** May this device's video be backed up right now? */
  isEntitled(accountId: string, device: DeviceRef): Promise<boolean>;
  /** Re-reads Ring, in case a webhook was missed. */
  reconcile(accountId: string): Promise<void>;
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
   * test accounts are let through without paying.
   */
  testAccountIds?: string[];
  now?: () => number;
}

export function createRingBilling(options: RingBillingOptions): Billing {
  const { store, client, connections, testAccountIds = [] } = options;
  const now = options.now ?? Date.now;

  async function reconcile(accountId: string): Promise<BillingRecord> {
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
    const record: BillingRecord = {
      accountId,
      coverage: active.length > 0 ? active : await ended(),
      updatedAt: now(),
    };
    await store.put(record);
    return record;
  }

  return {
    async isEntitled(accountId, { deviceId, locationId }) {
      if (testAccountIds.includes(accountId)) return true;
      const record = (await store.get(accountId)) ?? (await reconcile(accountId));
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

    async onSubscriptionEvent(accountId, type, deviceIds) {
      // Revoke first so a failed read cannot leave access open; the read then
      // restores anything another subscription still covers.
      const record = await store.get(accountId);
      if (type === 'subscription_deactivated' && record) {
        record.coverage = record.coverage.map((entry) => ({
          ...entry,
          deviceIds: entry.deviceIds.filter((id) => !deviceIds.includes(id)),
        }));
        await store.put(record);
      }
      await reconcile(accountId);
    },
  };
}
