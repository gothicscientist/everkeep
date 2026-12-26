/**
 * A new customer's first hour, from linking Ring to the first clip in Google Drive, with
 * something going wrong at every step. Whatever happens, each page says what to do next and
 * the clip is saved without the customer having to ask for it.
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeGoogle } from './helpers/fakeGoogle.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, emulator } from './helpers/webhooks.js';

const mia = { accountId: 'account-mia', email: 'mia@example.com' };
const START = Date.parse('2026-12-01T15:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DOOR = { id: 'd1', name: 'Front Door' };

const PLANS = 'GET /v1/accounts/me/subscriptions';
const DEVICES = 'GET /v1/devices';
const EVENTS = 'GET /v1/history/devices/d1/events';
const MEDIA = 'POST /v1/devices/d1/media/video/download';
/** One question to Ring is asked three times before it counts as failed. */
const DOWN = [500, 500, 500];
const LOST = Array<'network'>(6).fill('network');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  // Waits between tries are real, so make them all fifty times shorter.
  const wait = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (work: () => void, ms = 0) => wait(work, ms / 50));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Break = 'network' | number;

function start() {
  const google = createFakeGoogle();
  const broken: { path: string; how: Break }[] = [];
  const wrapped = {
    ...google,
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input);
      const index = broken.findIndex(({ path }) => path === pathname);
      if (index < 0) return google.fetch(input, init);
      const [{ how } = { how: 500 as Break }] = broken.splice(index, 1);
      if (how === 'network') throw new TypeError('fetch failed');
      return Response.json({}, { status: how });
    }) as typeof fetch,
  };
  let context = setup({ google: wrapped });
  let cookie = '';
  let nextCheck = START + 30 * MINUTE;
  const { fake } = context;
  fake.setDevices(mia.accountId, [DOOR]);

  return {
    fake,
    google,
    get context() {
      return context;
    },
    /** The next requests to this Google address fail. */
    breakGoogle(path: string, ...how: Break[]) {
      broken.push(...how.map((one) => ({ path, how: one })));
    },
    restart() {
      const { stores, encryptionKey } = context;
      context = setup({ google: wrapped, fake, stores, encryptionKey });
    },
    /** What the server does by itself meanwhile. */
    async pass(ms: number) {
      for (const until = Date.now() + ms; Date.now() < until; ) {
        vi.setSystemTime(Date.now() + 10 * SECOND);
        await context.queue.resume();
        await context.queue.idle();
        await context.backup.runDue();
        if (Date.now() < nextCheck) continue;
        nextCheck += 30 * MINUTE;
        await context.checkNew();
      }
    },
    async link() {
      const response = await link(context, mia);
      cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
    },
    pay() {
      fake.setSubscriptions(mia.accountId, [{ devices: ['d1'], expiresAt: Date.now() + 30 * DAY }]);
    },
    async tellPaid() {
      await deliver(
        context.app,
        emulator.subscription(mia.accountId, 'subscription_activated', ['d1']),
      ).expect(200);
      await context.queue.idle();
    },
    async connectDrive() {
      const started = await request(context.app)
        .post('/api/drive/connect')
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ accountId: mia.accountId, timeZone: 'America/New_York' })
        .expect(303);
      google.addCode('google-code');
      return request(context.app)
        .get('/api/drive/callback')
        .set('Cookie', cookie)
        .query({
          state: new URL(started.headers.location!).searchParams.get('state')!,
          code: 'google-code',
        });
    },
    /** Somebody walks past. Ring lists it, and usually tells us. */
    async motion({ told = true } = {}) {
      const at = Date.now();
      fake.setEvents('d1', [{ id: 'e1', type: 'motion', start: at, end: at + 20 * SECOND, preroll: 0 }]);
      if (told) {
        await deliver(context.app, emulator.device(mia.accountId, 'motion_detected', 'd1', at)).expect(200);
        await context.queue.idle();
      }
    },
    async read(path: string) {
      const response = await request(context.app).get(path).set('Cookie', cookie).redirects(1);
      expect(response.status, path).toBe(200);
      return response.text;
    },
  };
}

type Customer = ReturnType<typeof start>;

async function expectSaved(customer: Customer) {
  expect(customer.google.videos()).toHaveLength(1);
  const clips = await customer.read('/clips');
  expect(clips).toContain('First clip saved');
  expect(clips).toContain('Front Door');
}

/** Pages that a new customer opens. None may fail or send them to pay twice. */
async function look(customer: Customer, { paid }: { paid: boolean }) {
  for (const path of ['/clips', '/onboarding', '/ring/linked', '/settings']) {
    const page = await customer.read(path);
    if (paid) expect(page, path).not.toMatch(/Start your plan|No plan/);
  }
}

describe("a new customer's first hour", () => {
  it('goes from linking Ring to the first clip, with a next step on Clips each time', async () => {
    const customer = start();
    await customer.link();
    expect(await customer.read('/clips')).toContain('Start your plan');
    customer.pay();
    await customer.tellPaid();
    expect(await customer.read('/clips')).toContain('Connect Google Drive');
    const connected = await customer.connectDrive();
    expect(connected.headers.location).toBe('/clips');
    expect(await customer.read('/clips')).toContain('Ready for your first clip');
    await customer.motion();
    expect(await customer.read('/clips')).toContain('First clip on its way');
    await customer.pass(3 * MINUTE);
    await expectSaved(customer);
  });

  type Step = 'link' | 'subscribe' | 'drive' | 'clip';
  const troubles: [Step, string, (customer: Customer) => void][] = [
    ['link', 'Ring does not list the cameras', ({ fake }) => fake.failNext(DEVICES, ...DOWN)],
    ['link', 'Ring does not tell the plan', ({ fake }) => fake.failNext(PLANS, ...DOWN)],
    ['link', 'the server restarts', (customer) => customer.restart()],
    ['subscribe', 'Ring does not tell the plan', ({ fake }) => fake.failNext(PLANS, ...DOWN)],
    ['subscribe', 'Ring refuses the plan', ({ fake }) => fake.failNext(PLANS, 403, 403)],
    ['subscribe', 'Ring refuses the cameras', ({ fake }) => fake.failNext(DEVICES, 403, 403)],
    ['subscribe', 'the server restarts', (customer) => customer.restart()],
    ['drive', 'Google fails to make the folder', (c) => c.breakGoogle('/drive/v3/files', 500, 500, 500, 500)],
    ['drive', 'Google cannot be reached for the folder', (c) => c.breakGoogle('/drive/v3/files', ...LOST)],
    ['drive', 'the server restarts', (customer) => customer.restart()],
    ['clip', 'Ring does not list the event', ({ fake }) => fake.failNext(EVENTS, ...DOWN)],
    ['clip', 'Ring refuses the cameras', ({ fake }) => fake.failNext(DEVICES, 403)],
    ['clip', 'Ring does not list the cameras', ({ fake }) => fake.failNext(DEVICES, ...DOWN)],
    ['clip', 'the video is not ready', ({ fake }) => fake.failNext(MEDIA, 425, 416)],
    ['clip', 'the video download fails', ({ fake }) => fake.failNext(MEDIA, 500)],
    ['clip', 'the Ring sign-in has expired', ({ fake }) => fake.revokeAccessTokens()],
    ['clip', 'Google is down', (c) => c.breakGoogle('/drive/v3/files', 503, 503, 503)],
    ['clip', 'Google cannot be reached', (c) => c.breakGoogle('/upload/drive/v3/files', 'network', 'network')],
    ['clip', 'the upload breaks off', ({ google }) => google.cutNextUpload(5)],
  ];

  it.each(troubles)('%s: saves the first clip although %s', async (step, _, fail) => {
    const customer = start();
    await customer.link();
    if (step === 'link') fail(customer);
    await look(customer, { paid: false });

    customer.pay();
    if (step === 'subscribe') fail(customer);
    await customer.tellPaid();
    await look(customer, { paid: true });
    await customer.pass(MINUTE);

    if (step === 'drive') fail(customer);
    expect((await customer.connectDrive()).headers.location).toBe('/clips');
    await look(customer, { paid: true });

    if (step === 'clip') fail(customer);
    await customer.motion();
    await customer.pass(10 * SECOND); // the worker meets the trouble before a page does
    await look(customer, { paid: true });
    await customer.pass(10 * MINUTE);
    await expectSaved(customer);
  });

  it('is told to try again when Google cannot be reached, and can', async () => {
    const customer = start();
    await customer.link();
    customer.pay();
    await customer.tellPaid();
    customer.breakGoogle('/token', 'network');
    const failed = await customer.connectDrive();
    expect(failed.status).toBe(400);
    expect(failed.text).toContain('Google Drive was not connected');
    expect(failed.text).toContain('Please try again.');
    expect(failed.text).toContain('href="/ring/linked"');

    await customer.motion(); // waits for Google Drive
    await customer.pass(5 * MINUTE);
    const clips = await customer.read('/clips');
    expect(clips).toContain('Connect Google Drive');
    expect(clips).toContain('1 clip waiting.');
    expect((await customer.connectDrive()).headers.location).toBe('/clips');
    await customer.pass(2 * MINUTE);
    await expectSaved(customer);
  });

  describe('when Ring lists a new plan later than it announces it', () => {
    it('does not ask for a second payment, and keeps the first clip', async () => {
      const customer = start();
      await customer.link();
      await customer.connectDrive();
      await look(customer, { paid: false });
      await customer.tellPaid();
      const clips = await customer.read('/clips');
      expect(clips).toContain('Already paid? Do not pay again.');
      await look(customer, { paid: true });

      await customer.motion();
      await customer.pass(12 * MINUTE);
      expect(customer.google.videos()).toHaveLength(0); // never before Ring confirms
      await look(customer, { paid: true });
      customer.pay();
      await customer.pass(2 * MINUTE);
      await expectSaved(customer);
      await look(customer, { paid: true });
    });

    it('stops waiting after an hour', async () => {
      const customer = start();
      await customer.link();
      await customer.connectDrive();
      await customer.tellPaid();
      await customer.motion();
      await customer.pass(HOUR + 2 * MINUTE);
      expect(await customer.read('/clips')).toContain('Start your plan');
      const [clip] = await customer.context.stores.clips.listByAccount(mia.accountId);
      expect(clip).toMatchObject({ status: 'not_saved', reason: 'not_subscribed' });
      expect(clip!.nextAttemptAt).toBeUndefined();
      const asked = customer.fake.calls('GET', '/v1/accounts/me/subscriptions').length;
      await customer.pass(20 * MINUTE);
      expect(customer.fake.calls('GET', '/v1/accounts/me/subscriptions').length - asked).toBeLessThan(4);
    });

    it('believes a cancellation that follows', async () => {
      const customer = start();
      await customer.link();
      await customer.connectDrive();
      await customer.tellPaid();
      await customer.pass(30 * SECOND);
      await deliver(
        customer.context.app,
        emulator.subscription(mia.accountId, 'subscription_deactivated', ['d1']),
      ).expect(200);
      await customer.context.queue.idle();
      expect(await customer.read('/clips')).toContain('Start your plan');
      await customer.pass(10 * MINUTE); // the first notice is tried again, and must not count
      expect(await customer.read('/clips')).toContain('Start your plan');
    });
  });

  describe('when the customer pays in Ring before linking', () => {
    const early = async (customer: Customer, type: 'activated' | 'deactivated', at = Date.now()) => {
      const payload = emulator.subscription(mia.accountId, `subscription_${type}`, ['d1'], { at });
      await deliver(customer.context.app, payload).expect(200);
      await customer.context.queue.idle();
    };

    it('does not ask for a second payment, and saves nothing until Ring lists the plan', async () => {
      const customer = start();
      await early(customer, 'activated');
      expect(customer.fake.calls('GET', '/v1/accounts/me/subscriptions')).toHaveLength(0);
      await customer.pass(MINUTE);
      await customer.link();
      const page = await customer.read('/ring/linked');
      expect(page).toContain('Already paid? Do not pay again.');
      await look(customer, { paid: true });
      expect(await customer.context.billing.isEntitled(mia.accountId, { deviceId: 'd1' })).toBe(false);

      customer.pay();
      await customer.connectDrive();
      expect(await customer.read('/ring/linked')).not.toContain('Already paid?');
      await customer.motion();
      await customer.pass(12 * MINUTE);
      await expectSaved(customer);
    });

    it('goes straight to the next step when Ring lists the plan by then', async () => {
      const customer = start();
      await early(customer, 'activated');
      customer.pay();
      await customer.link();
      const page = await customer.read('/ring/linked');
      expect(page).toContain('One step left');
      expect(page).toContain('data-tour');
      expect(page).not.toContain('Already paid?');
    });

    it('offers the plan again when Ring still does not list it after an hour', async () => {
      const customer = start();
      await early(customer, 'activated');
      await customer.link();
      await look(customer, { paid: true });
      vi.setSystemTime(START + HOUR + SECOND);
      expect(await customer.read('/ring/linked')).toContain('Start your plan');
    });

    it('believes a cancellation that follows, and not one from before', async () => {
      const customer = start();
      await customer.pass(MINUTE);
      await early(customer, 'activated');
      await early(customer, 'deactivated', START);
      await customer.link();
      await look(customer, { paid: true });

      const other = start();
      await early(other, 'activated');
      await other.pass(10 * SECOND);
      await early(other, 'deactivated');
      await other.link();
      expect(await other.read('/ring/linked')).toContain('Start your plan');
    });

    it('ignores a payment from more than an hour ago', async () => {
      const customer = start();
      await early(customer, 'activated', START - HOUR - SECOND);
      await customer.link();
      expect(await customer.read('/ring/linked')).toContain('Start your plan');
    });

    it('forgets the payment when the account is removed', async () => {
      const customer = start();
      await early(customer, 'activated');
      await customer.link();
      await customer.pass(MINUTE);
      await deliver(
        customer.context.app,
        emulator.account(mia.accountId, 'app_integration_removed'),
      ).expect(200);
      await customer.context.queue.idle();
      await customer.pass(MINUTE);
      await customer.link();
      expect(await customer.read('/ring/linked')).toContain('Start your plan');
    });
  });

  it('keeps waiting for the new camera when a plan with more cameras replaces the old one', async () => {
    const customer = start();
    const { billing } = customer.context;
    await customer.link();
    customer.pay();
    await customer.tellPaid();
    const at = Date.now() + SECOND;
    const more = billing.onSubscriptionEvent(mia.accountId, 'subscription_activated', ['d1', 'd2'], at);
    await expect(more).rejects.toThrow();
    await billing.onSubscriptionEvent(mia.accountId, 'subscription_deactivated', ['d1'], at + SECOND);
    expect(billing.answered(mia.accountId)).toBe(false);
    customer.fake.setSubscriptions(mia.accountId, [{ devices: ['d1', 'd2'] }]);
    await billing.reconcile(mia.accountId);
    expect(billing.answered(mia.accountId)).toBe(true);
  });

  it('finds the first clip within the hour when Ring never told us about it', async () => {
    const customer = start();
    await customer.link();
    customer.pay();
    await customer.tellPaid();
    await customer.connectDrive();
    await customer.motion({ told: false });
    await customer.pass(HOUR);
    await expectSaved(customer);

    // From then on, the regular check is enough.
    const asked = customer.fake.calls('GET', EVENTS.slice(4)).length;
    await customer.pass(HOUR);
    expect(customer.fake.calls('GET', EVENTS.slice(4))).toHaveLength(asked);
  });

  it('starts saving when Ring never told us about the payment', async () => {
    const customer = start();
    await customer.link();
    await customer.connectDrive();
    customer.pay();
    await customer.pass(31 * MINUTE);
    expect(await customer.read('/clips')).toContain('Ready for your first clip');
    await customer.motion();
    await customer.pass(3 * MINUTE);
    await expectSaved(customer);
  });

  it('does not say for hours that there are no cameras after one failed check', async () => {
    // Ring's last refusal comes 3 seconds in, and the page waits 3.5. Shortened, a busy computer
    // can swap those two, so here the waits are whole and end only when the test says so.
    // Set before the app starts, because it keeps the clock that it finds.
    vi.unstubAllGlobals();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: START });
    const customer = start();
    await customer.link();
    customer.pay();
    await customer.tellPaid();
    await customer.connectDrive();
    expect(vi.getTimerCount()).toBe(0);
    const asked = () => customer.fake.calls('GET', DEVICES.slice(4)).length;
    const before = asked();
    customer.fake.failNext(DEVICES, ...DOWN);

    let opened = false;
    const page = customer.read('/clips').finally(() => (opened = true));
    for (const [index, wait] of [SECOND, 2 * SECOND].entries()) {
      // The page waits for the check, and the check waits to ask Ring again.
      while (!opened && vi.getTimerCount() < 2) await new Promise((done) => setImmediate(done));
      expect({ opened, asked: asked() - before }).toEqual({ opened: false, asked: index + 1 });
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(vi.getTimerCount()).toBe(2); // neither has given up
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(await page).not.toContain('Ready for your first clip');
    expect(asked() - before).toBe(DOWN.length);
    expect(vi.getTimerCount()).toBe(0); // the check has ended, not only the page's wait for it

    vi.setSystemTime(Date.now() + MINUTE);
    expect(await customer.read('/clips')).toContain('Ready for your first clip');
  });
});
