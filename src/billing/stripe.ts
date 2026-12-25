/** Stripe billing: one flat subscription covers the whole Ring account. */
import type { Logger } from '../log.js';
import type { BillingRecord, Stores, User } from '../store/types.js';
import type { BillingAdapter } from './adapter.js';
import type { StripeGateway } from './stripeGateway.js';

const PAID = ['active', 'trialing'];

export interface StripeBillingOptions {
  stores: Stores;
  gateway: StripeGateway;
  publicBaseUrl: string;
  logger: Logger;
  now?: () => number;
}

export interface StripeBillingAdapter extends BillingAdapter {
  /** Where to send a signed-in customer to start paying. */
  checkoutUrl(user: User, accountId: string): Promise<string>;
  /** Throws if the signature is wrong. */
  handleWebhook(rawBody: Buffer, signature: string): Promise<void>;
}

export function createStripeBilling(options: StripeBillingOptions): StripeBillingAdapter {
  const { stores, gateway, publicBaseUrl, logger } = options;
  const now = options.now ?? Date.now;

  /** Stripe is re-read every time, so late or reordered webhooks do no harm. */
  async function sync(subscriptionId: string): Promise<void> {
    const subscription = await gateway.getSubscription(subscriptionId);
    const { accountId } = subscription;
    if (!accountId) return;

    if (!(await stores.connections.get(accountId))) {
      // Paid after the app was removed: never keep charging for nothing.
      await gateway.cancelSubscription(subscription.id);
      logger.info('canceled a subscription without a Ring account', { accountId });
      return;
    }

    const paid = PAID.includes(subscription.status);
    const known = await stores.billing.get(accountId);
    // An old subscription ending must not switch off a newer one.
    if (!paid && known?.stripeSubscriptionId && known.stripeSubscriptionId !== subscription.id) {
      return;
    }
    const record: BillingRecord = {
      accountId,
      coverage: [],
      accountPaidUntil: paid ? subscription.periodEnd : undefined,
      stripeSubscriptionId: subscription.id,
      updatedAt: now(),
    };
    await stores.billing.put(record);
  }

  async function reconcile(accountId: string): Promise<void> {
    const id = (await stores.billing.get(accountId))?.stripeSubscriptionId;
    if (id) await sync(id);
  }

  async function isPaid(accountId: string): Promise<boolean> {
    let record = await stores.billing.get(accountId);
    if (record?.accountPaidUntil && record.accountPaidUntil <= now()) {
      await reconcile(accountId); // a renewal webhook may be late
      record = await stores.billing.get(accountId);
    }
    return (record?.accountPaidUntil ?? 0) > now();
  }

  return {
    mode: 'stripe',
    isEntitled: (accountId) => isPaid(accountId),
    reconcile,

    async removeAccount(accountId) {
      const id = (await stores.billing.get(accountId))?.stripeSubscriptionId;
      if (id) await gateway.cancelSubscription(id);
      await stores.billing.delete(accountId);
    },

    async checkoutUrl(user, accountId) {
      if (await isPaid(accountId)) return `${publicBaseUrl}/ring/linked`;
      return gateway.createCheckout({
        accountId,
        email: user.email,
        successUrl: `${publicBaseUrl}/ring/linked`,
        cancelUrl: `${publicBaseUrl}/ring/linked`,
        // Repeated clicks within an hour get the same checkout, not a second one.
        idempotencyKey: `checkout-${accountId}-${Math.floor(now() / 3_600_000)}`,
      });
    },

    async handleWebhook(rawBody, signature) {
      const { subscriptionId } = gateway.readWebhook(rawBody, signature);
      if (subscriptionId) await sync(subscriptionId);
    },
  };
}
