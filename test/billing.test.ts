import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadBillingConfig } from '../src/config.js';
import { link, setup } from './helpers/setup.js';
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
      context.billing.onSubscriptionEvent(alice.accountId, 'subscription_deactivated', [
        'porch',
      ]),
    ).rejects.toThrow();
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(false);
  });

  it('remembers when a plan ended after Ring stops listing it, and gives no access', async () => {
    const context = await linked();
    const paidUntil = Date.now() + 86_400_000;
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'], expiresAt: paidUntil }]);
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(true);

    // Ended early, for example after a failed payment: Ring lists it as inactive, then not at all.
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'], status: 'inactive' }]);
    const before = Date.now();
    await context.billing.reconcile(alice.accountId);
    const [ended] = (await context.stores.billing.get(alice.accountId))!.coverage;
    expect(ended!.expiresAt).toBeGreaterThanOrEqual(before);
    expect(ended!.expiresAt).toBeLessThanOrEqual(Date.now());
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(false);

    context.fake.setSubscriptions(alice.accountId, []);
    await context.billing.reconcile(alice.accountId);
    expect((await context.stores.billing.get(alice.accountId))!.coverage).toEqual([ended]);
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(false);

    // A new plan replaces it.
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['garage'] }]);
    await context.billing.reconcile(alice.accountId);
    expect((await context.stores.billing.get(alice.accountId))!.coverage).toHaveLength(1);
    expect(await context.billing.isEntitled(alice.accountId, { deviceId: 'garage' })).toBe(true);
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

describe('billing config', () => {
  it('will not start live with free test accounts', () => {
    const env = { NODE_ENV: 'production', BILLING_TEST_ACCOUNT_IDS: 'a, b' };
    expect(() => loadBillingConfig(env)).toThrow(/staging/);
    expect(loadBillingConfig({ ...env, APP_STAGE: 'staging' }).testAccountIds).toEqual(['a', 'b']);
  });

  it('lets a named staging test account through and nobody else', async () => {
    const context = setup({ env: { BILLING_TEST_ACCOUNT_IDS: alice.accountId } });
    await link(context, alice);
    expect(await context.billing.isEntitled(alice.accountId, porch)).toBe(true);
    expect(await context.billing.isEntitled('someone-else', porch).catch(() => false)).toBe(false);
  });

  it('shows a test account the plan that its clips are saved with', async () => {
    const plan = async (testAccounts: string) => {
      const context = setup({ env: { BILLING_TEST_ACCOUNT_IDS: testAccounts } });
      const response = await link(context, alice);
      const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
      context.fake.setDevices(alice.accountId, [{ id: 'porch', name: 'Porch' }]);
      await context.maintain();
      await context.maintain();
      const kept = (await context.stores.billing.get(alice.accountId))!.coverage;
      expect(kept.length).toBeLessThanOrEqual(1);
      const read = (path: string) => request(context.app).get(path).set('Cookie', cookie).expect(200);
      return (await read('/settings')).text;
    };
    expect(await plan(alice.accountId)).toContain('Paid through');
    const paying = await plan('someone-else');
    expect(paying).toContain('Not saving yet');
    expect(paying).not.toContain('Saving is paused'); // it never started
    expect(paying).not.toContain('Paid through');
  });
});
