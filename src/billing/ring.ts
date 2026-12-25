/** Ring billing: coverage is per device, or per location. */
import type { RingClient } from '../ring/client.js';
import type { RingConnections } from '../ring/connections.js';
import type { BillingRecord, BillingStore } from '../store/types.js';
import type { BillingAdapter } from './adapter.js';

export interface RingBillingOptions {
  store: BillingStore;
  client: RingClient;
  connections: RingConnections;
  now?: () => number;
}

export function createRingBilling(options: RingBillingOptions): BillingAdapter {
  const { store, client, connections } = options;
  const now = options.now ?? Date.now;

  async function reconcile(accountId: string): Promise<BillingRecord> {
    const subscriptions = await connections.withAuth(accountId, (auth) =>
      client.getSubscriptions(auth),
    );
    const record: BillingRecord = {
      accountId,
      coverage: subscriptions
        .filter((subscription) => subscription.status === 'active')
        .map(({ deviceIds, locationIds, expiresAt }) => ({ deviceIds, locationIds, expiresAt })),
      updatedAt: now(),
    };
    await store.put(record);
    return record;
  }

  return {
    mode: 'ring',

    async isEntitled(accountId, { deviceId, locationId }) {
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

    async removeAccount(accountId) {
      await store.delete(accountId);
    },

    async onRingSubscriptionEvent(accountId, type, deviceIds) {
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
