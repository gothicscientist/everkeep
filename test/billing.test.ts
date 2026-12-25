import request from 'supertest';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import {
  createStripeGateway,
  type CheckoutInput,
  type StripeGateway,
  type StripeSubscriptionState,
} from '../src/billing/stripeGateway.js';
import { loadBillingConfig } from '../src/config.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const porch = { deviceId: 'porch' };

describe('Ring billing', () => {
  async function linked() {
    const context = setup();
    await link(context, alice);
    return context;
  }

  it('covers only the devices and locations Ring lists', async () => {
    const context = await linked();
    context.fake.setSubscriptions(alice.accountId, [
      { devices: ['porch'] },
      { locations: ['home'] },
      { devices: ['old'], status: 'inactive' },
      { devices: ['lapsed'], expiresAt: Date.now() - 1000 },
    ]);
    const entitled = (deviceId: string, locationId?: string) =>
      context.billing.isEntitled(alice.accountId, { deviceId, locationId });

    expect(await entitled('porch')).toBe(true);
    expect(await entitled('garage', 'home')).toBe(true);
    expect(await entitled('garage')).toBe(false);
    expect(await entitled('old')).toBe(false);
    expect(await entitled('lapsed')).toBe(false);
  });

  it('revokes on deactivation even when the follow-up read fails', async () => {
    const context = await linked();
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'] }]);
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(true);

    context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    await expect(
      context.billing.onRingSubscriptionEvent!(alice.accountId, 'subscription_deactivated', [
        'porch',
      ]),
    ).rejects.toThrow();
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(false);
  });

  it('reads new coverage when Ring says a subscription started', async () => {
    const context = await linked();
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(false);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'] }]);

    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'subscription_activated',
        deviceIds: ['porch'],
      }),
    ).expect(200);
    await context.queue.idle();

    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(true);
  });
});

function fakeStripe() {
  const subscriptions = new Map<string, StripeSubscriptionState>();
  const checkouts: CheckoutInput[] = [];
  const canceled: string[] = [];
  const gateway: StripeGateway = {
    async createCheckout(input) {
      checkouts.push(input);
      return 'https://checkout.stripe.test/session';
    },
    async getSubscription(id) {
      return { ...subscriptions.get(id)! };
    },
    async cancelSubscription(id) {
      canceled.push(id);
      subscriptions.get(id)!.status = 'canceled';
    },
    readWebhook: (rawBody) => JSON.parse(rawBody.toString()) as { subscriptionId?: string },
  };
  const put = (id: string, status: string, accountId = alice.accountId) =>
    subscriptions.set(id, { id, status, accountId, periodEnd: Date.now() + 86_400_000 });
  return { gateway, checkouts, canceled, put };
}

const stripeEnv = {
  BILLING_MODE: 'stripe',
  STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_WEBHOOK_SECRET: 'whsec_x',
  STRIPE_PRICE_ID: 'price_x',
};

describe('Stripe billing', () => {
  async function linked() {
    const stripe = fakeStripe();
    const context = setup({ env: stripeEnv, stripeGateway: stripe.gateway });
    const res = await link(context, alice);
    const cookie = res.headers['set-cookie']![0]!;
    const webhook = (subscriptionId: string) =>
      request(context.app).post('/webhooks/stripe').send(JSON.stringify({ subscriptionId }));
    return { context, stripe, cookie, webhook };
  }

  it('sends a signed-in customer to checkout for their Ring account', async () => {
    const { context, stripe, cookie } = await linked();
    const res = await request(context.app)
      .post('/api/billing/checkout')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .expect(303);
    expect(res.headers.location).toBe('https://checkout.stripe.test/session');
    expect(stripe.checkouts[0]!.accountId).toBe(alice.accountId);
  });

  it('refuses checkout without a session or from another site', async () => {
    const { context, cookie } = await linked();
    await request(context.app).post('/api/billing/checkout').set('Origin', ORIGIN).expect(401);
    await request(context.app).post('/api/billing/checkout').set('Cookie', cookie).expect(403);
  });

  it('covers every device while paid and none after cancellation', async () => {
    const { context, stripe, webhook } = await linked();
    stripe.put('sub_1', 'active');
    await webhook('sub_1').expect(200);
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(true);

    stripe.put('sub_1', 'past_due');
    await webhook('sub_1').expect(200);
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(false);
  });

  it('is not switched off by an older subscription ending late', async () => {
    const { context, stripe, webhook } = await linked();
    stripe.put('sub_new', 'active');
    stripe.put('sub_old', 'canceled');
    await webhook('sub_new');
    await webhook('sub_old');
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(true);
  });

  it('cancels the subscription when the Ring app is removed', async () => {
    const { context, stripe, webhook } = await linked();
    stripe.put('sub_1', 'active');
    await webhook('sub_1');

    await context.connections.remove(alice.accountId);

    expect(stripe.canceled).toEqual(['sub_1']);
    expect(await context.stores.billing.get(alice.accountId)).toBeUndefined();
  });

  it('cancels a payment that arrives for an account that is gone', async () => {
    const { stripe, webhook } = await linked();
    stripe.put('sub_2', 'active', 'removed-account');
    await webhook('sub_2').expect(200);
    expect(stripe.canceled).toEqual(['sub_2']);
  });
});

describe('Stripe webhook signature', () => {
  const gateway = createStripeGateway({
    secretKey: 'sk_test_x',
    webhookSecret: 'whsec_test',
    priceId: 'price_x',
  });
  const payload = JSON.stringify({
    id: 'evt_1',
    object: 'event',
    type: 'customer.subscription.updated',
    data: { object: { id: 'sub_9' } },
  });

  it('accepts a body signed by Stripe and refuses anything else', () => {
    const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({
      payload,
      secret: 'whsec_test',
    });
    expect(gateway.readWebhook(Buffer.from(payload), header)).toEqual({ subscriptionId: 'sub_9' });
    expect(() => gateway.readWebhook(Buffer.from(`${payload} `), header)).toThrow();
  });
});

describe('billing config', () => {
  it('will not take live Stripe payments without Ring permission on record', () => {
    const live = { ...stripeEnv, NODE_ENV: 'production' };
    expect(() => loadBillingConfig(live)).toThrow(/RING_WRITTEN_BILLING_APPROVAL/);
    expect(loadBillingConfig({ ...live, APP_STAGE: 'staging' }).mode).toBe('stripe');
  });

  it('will not start live with free test accounts', () => {
    expect(() =>
      loadBillingConfig({ NODE_ENV: 'production', BILLING_TEST_ACCOUNT_IDS: 'a' }),
    ).toThrow(/staging/);
  });
});
