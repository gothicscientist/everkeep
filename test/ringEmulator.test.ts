/**
 * The Ring Emulator's journey, played with the payloads Ring documents. The emulator itself
 * needs the developer portal: see docs/RING_EMULATOR.md. Its subscription events are
 * notifications only, so the Subscriptions API stays empty throughout.
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRingBilling } from '../src/billing/ring.js';
import type { RingClient } from '../src/ring/client.js';
import type { RingConnections } from '../src/ring/connections.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, emulator } from './helpers/webhooks.js';

const account = { accountId: 'ava1.ring.account.virtual', email: 'virtual@example.com' };
const id = account.accountId;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const NOW = Date.parse('2026-12-25T20:00:00.700Z');
const camera = { deviceId: 'd1' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

async function linked(testAccounts = id) {
  const context = setup({ env: { BILLING_TEST_ACCOUNT_IDS: testAccounts } });
  context.fake.setDevices(id, [{ id: 'd1', name: 'Front Door' }]);
  const response = await link(context, account);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  return { ...context, cookie };
}
type Context = Awaited<ReturnType<typeof linked>>;

async function send(context: Pick<Context, 'app' | 'queue'>, body: string) {
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
}

async function connectDrive(context: Context) {
  const response = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: id, timeZone: 'America/Chicago' })
    .expect(303);
  const state = new URL(response.headers.location!).searchParams.get('state')!;
  context.google.addCode('google-code');
  await request(context.app)
    .get('/api/drive/callback')
    .query({ state, code: 'google-code' })
    .set('Cookie', context.cookie)
    .expect(303);
}

/** Someone walks past, the recording ends, and Everkeep does its work. */
async function motion(context: Context) {
  const start = Date.now();
  context.fake.setEvents('d1', [
    { id: `event-${start}`, type: 'motion', start, end: start + 20 * SECOND, preroll: 0 },
  ]);
  later(5 * SECOND);
  await send(context, emulator.device(id, 'motion_detected', 'd1'));
  later(MINUTE);
  await context.backup.runDue();
}

const cancel = (at?: number) =>
  emulator.subscription(id, 'subscription_deactivated', ['d1'], { at });
const activate = (at?: number) =>
  emulator.subscription(id, 'subscription_activated', ['d1'], { at });
const saving = (context: Pick<Context, 'billing'>) => context.billing.isEntitled(id, camera);

describe('the Ring Emulator journey', () => {
  it('runs from linking to removal with the documented payloads', async () => {
    const context = await linked();
    await send(context, emulator.account(id, 'app_integration_added'));
    // One for each scope of the app, so the same camera is announced more than once.
    await send(context, emulator.device(id, 'device_added', 'd1'));
    await send(context, emulator.device(id, 'device_added', 'd1'));
    expect(await context.stores.cameras.list([id])).toHaveLength(1);
    await connectDrive(context);

    await send(
      context,
      emulator.subscription(id, 'subscription_activated', ['d1'], { trial: true }),
    );
    await motion(context);
    expect(context.google.videos()).toHaveLength(1);

    const state = async () => (await context.stores.cameras.list([id]))[0]!;
    context.fake.setDevices(id, [{ id: 'd1', name: 'Front Door', offline: true }]);
    await send(context, emulator.device(id, 'device_offline', 'd1'));
    expect(await state()).toMatchObject({ online: false });
    later(MINUTE);
    context.fake.setDevices(id, [{ id: 'd1', name: 'Front Door' }]);
    await send(context, emulator.device(id, 'device_online', 'd1'));
    expect(await state()).toMatchObject({ online: true });

    later(MINUTE);
    await send(context, cancel());
    await motion(context);
    expect(context.google.videos()).toHaveLength(1);

    await send(context, activate());
    await motion(context);
    expect(context.google.videos()).toHaveLength(2);

    await send(context, emulator.account(id, 'app_integration_removed'));
    expect(await context.stores.connections.get(id)).toBeUndefined();
    expect(await context.stores.billing.get(id)).toBeUndefined();
    expect(await context.stores.cameras.list([id])).toEqual([]);
    expect(context.google.videos()).toHaveLength(2); // the customer keeps what was saved
  });

  it('stops work that waits when the plan is cancelled', async () => {
    const context = await linked();
    await connectDrive(context);
    later(SECOND);
    await send(context, emulator.device(id, 'motion_detected', 'd1'));
    expect(await context.stores.clips.listScheduled(id)).toHaveLength(1);
    await send(context, cancel());
    expect(await context.stores.clips.listScheduled(id)).toEqual([]);
  });
});

describe('a cancelled test plan', () => {
  const settings = async (context: Context) =>
    (await request(context.app).get('/settings').set('Cookie', context.cookie).expect(200)).text;

  it('stays cancelled through the regular check and a restart, and shows on the page', async () => {
    const context = await linked();
    await context.maintain();
    expect(await settings(context)).toContain('Paid through');
    later(SECOND);
    await send(context, cancel());
    expect(await saving(context)).toBe(false);
    later(MINUTE);
    await context.maintain();
    expect(await saving(context)).toBe(false);
    expect(await settings(context)).not.toContain('Paid through');

    const { stores, encryptionKey, fake, google } = context;
    const env = { BILLING_TEST_ACCOUNT_IDS: id };
    const restarted = setup({ env, stores, encryptionKey, fake, google });
    await restarted.billing.reconcile(id);
    expect(await saving(restarted)).toBe(false);

    later(SECOND);
    await send(restarted, activate());
    expect(await saving(restarted)).toBe(true);
    expect(await settings({ ...context, app: restarted.app })).toContain('Paid through');
  });

  it('is cancelled before anything was read from Ring, and when that read fails', async () => {
    const context = await linked();
    expect(await context.stores.billing.get(id)).toBeUndefined();
    context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    await expect(
      context.billing.onSubscriptionEvent(id, 'subscription_deactivated', ['d1']),
    ).rejects.toThrow();
    expect(await saving(context)).toBe(false);
  });

  it('is not undone by an answer that Ring gave before the event', async () => {
    const { stores } = await linked();
    const answers: (() => void)[] = [];
    const billing = createRingBilling({
      store: stores.billing,
      client: {
        getSubscriptions: () => new Promise((done) => answers.push(() => done([]))),
        listDevices: () => Promise.resolve([{ id: 'd1' }]),
      } as unknown as RingClient,
      connections: {
        withAuth: (_id: string, use: (auth: object) => unknown) => use({}),
        onRemoval: () => undefined,
      } as unknown as RingConnections,
      testAccountIds: [id],
    });
    for (const type of ['subscription_deactivated', 'subscription_activated'] as const) {
      answers.length = 0;
      const regular = billing.reconcile(id);
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      const event = billing.onSubscriptionEvent(id, type, ['d1']);
      await vi.waitFor(() => expect(answers).toHaveLength(2));
      answers[1]!();
      await event;
      answers[0]!();
      await regular;
      expect(await billing.isEntitled(id, camera)).toBe(type === 'subscription_activated');
    }
  });

  it('changes nothing for anyone who is not a test account', async () => {
    const context = await linked('someone-else');
    later(SECOND);
    await send(context, activate());
    expect(await saving(context)).toBe(false); // Ring lists no plan
    context.fake.setSubscriptions(id, [{ devices: ['d1'] }]);
    await send(context, cancel()); // of another plan: Ring still lists this one
    expect(await saving(context)).toBe(true);
  });
});

describe('a subscription event in the second of the link', () => {
  // Ring's `meta.time` says 20:00:00, and the link was confirmed at 20:00:00.700.
  it('is not taken for one from before the link', async () => {
    const context = await linked('nobody');
    context.fake.setSubscriptions(id, []);
    await context.billing.reconcile(id);
    context.fake.setSubscriptions(id, [{ devices: ['d1'] }]);
    await send(context, activate(NOW + 100));
    expect(await saving(context)).toBe(true);
  });

  it('is still ignored when it is from before that second', async () => {
    const context = await linked('nobody');
    await context.billing.reconcile(id);
    context.fake.setSubscriptions(id, [{ devices: ['d1'] }]);
    await send(context, activate(NOW - SECOND));
    expect(await saving(context)).toBe(false);
  });
});
