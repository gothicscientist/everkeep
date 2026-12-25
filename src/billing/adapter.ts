/**
 * The only thing the rest of the app knows about payment. Ring either bills the
 * customer per device ("Ring bills customers") or we charge per account through
 * Stripe ("You bill customers", which needs Ring's written permission).
 */
export interface DeviceRef {
  deviceId: string;
  locationId?: string;
}

export interface BillingAdapter {
  readonly mode: 'ring' | 'stripe';
  /** May this device's video be backed up right now? */
  isEntitled(accountId: string, device: DeviceRef): Promise<boolean>;
  /** Re-reads the billing system, in case a webhook was missed. */
  reconcile(accountId: string): Promise<void>;
  /** The Ring account is gone: stop any charging and forget what we know. */
  removeAccount(accountId: string): Promise<void>;
  /** Ring's own subscription webhooks. Only Ring billing uses them. */
  onRingSubscriptionEvent?(
    accountId: string,
    type: 'subscription_activated' | 'subscription_deactivated',
    deviceIds: string[],
  ): Promise<void>;
}

/** Staging only: lets named Ring test accounts through without paying. */
export function withTestAccounts<T extends BillingAdapter>(adapter: T, accountIds: string[]): T {
  if (accountIds.length === 0) return adapter;
  const isEntitled = adapter.isEntitled.bind(adapter);
  return {
    ...adapter,
    isEntitled: async (accountId: string, device: DeviceRef) =>
      accountIds.includes(accountId) || isEntitled(accountId, device),
  };
}
