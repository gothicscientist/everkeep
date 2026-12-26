/**
 * A paying customer's second month and later, with everything that can end the saving of clips
 * without anybody noticing. Whatever happens, saving goes on by itself, or the customer gets an
 * email and Clips says what to do.
 */
import type { Response } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage } from '../src/email/ses.js';
import { createFakeGoogle } from './helpers/fakeGoogle.js';
import type { FakeEvent } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, emulator } from './helpers/webhooks.js';

const mia = { accountId: 'account-mia', email: 'mia@example.com' };
const START = Date.parse('2026-12-01T15:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DOOR = { id: 'd1', name: 'Front Door' };
const TOKEN = 'POST /oauth/token';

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

/** Linked, paid for a month, Google Drive connected and the first clip saved. */
async function settled({ drive = true } = {}) {
  const google = createFakeGoogle();
  const emails: EmailMessage[] = [];
  const emailTransport = {
    send: async (email: EmailMessage) => ({ messageId: String(emails.push(email)) }),
  };
  let context = setup({ google, emailTransport });
  let cookie = '';
  let up = true;
  let codes = 0;
  let clips = 0;
  const due = { new: START, all: START };
  const events = new Map<string, FakeEvent[]>();
  const { fake } = context;
  fake.setDevices(mia.accountId, [DOOR]);

  /** They sign in again when they come back: a sign-in lasts 30 days. */
  async function signIn(): Promise<void> {
    const { userId } = (await context.stores.connections.get(mia.accountId))!;
    const res = {
      cookie: (name: string, value: string) => void (cookie = `${name}=${encodeURIComponent(value)}`),
    };
    context.sessions.start(res as unknown as Response, userId);
  }

  const customer = {
    fake,
    google,
    emails,
    get context() {
      return context;
    },
    /** The server is gone, and starts again later with the same database. */
    stop: () => void (up = false),
    async start() {
      const { stores, encryptionKey } = context;
      context = setup({ google, emailTransport, fake, stores, encryptionKey });
      up = true;
      await context.maintain();
    },
    /** What the server does by itself meanwhile, as in `server.ts`. */
    async pass(ms: number, step = ms > 10 * DAY ? 3 * HOUR : ms > 2 * HOUR ? 30 * MINUTE : 30 * SECOND) {
      for (const until = Date.now() + ms; Date.now() < until; ) {
        vi.setSystemTime(Date.now() + step);
        if (!up) continue;
        await context.queue.resume();
        await context.queue.idle();
        await context.backup.runDue();
        if (Date.now() >= due.all) {
          due.all = Date.now() + 6 * HOUR;
          await context.maintain();
        } else if (Date.now() >= due.new) {
          due.new = Date.now() + 30 * MINUTE;
          await context.checkNew();
        }
        await context.checkConnected();
        await context.alerts.runDue();
      }
    },
    async link() {
      codes += 1;
      const response = await link(context, mia, `code-${codes}`);
      cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
    },
    pay(days = 30, devices = ['d1']) {
      fake.setSubscriptions(mia.accountId, [{ devices, expiresAt: Date.now() + days * DAY }]);
    },
    async tell(body: string) {
      await deliver(context.app, body).expect(200);
      await context.queue.idle();
    },
    async connectDrive() {
      await signIn();
      const started = await request(context.app)
        .post('/api/drive/connect')
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ accountId: mia.accountId, timeZone: 'America/New_York' })
        .expect(303);
      codes += 1;
      google.addCode(`google-${codes}`);
      await request(context.app)
        .get('/api/drive/callback')
        .set('Cookie', cookie)
        .query({
          state: new URL(started.headers.location!).searchParams.get('state')!,
          code: `google-${codes}`,
        })
        .expect(303);
    },
    /** Somebody walks past. Ring lists it, and usually tells us. */
    async motion({ told = true, device = 'd1' } = {}) {
      const at = Date.now();
      clips += 1;
      const event = { id: `e${clips}`, type: 'motion' as const, start: at, end: at + 20 * SECOND, preroll: 0 };
      events.set(device, [event, ...(events.get(device) ?? [])]);
      fake.setEvents(device, events.get(device)!);
      if (told) await customer.tell(emulator.device(mia.accountId, 'motion_detected', device, at));
    },
    async read(path: string) {
      await signIn();
      const response = await request(context.app).get(path).set('Cookie', cookie).redirects(1);
      expect(response.status, path).toBe(200);
      return response.text;
    },
    subjects: () => emails.map(({ subject }) => subject),
    saved: () => google.videos().length,
  };

  await customer.link();
  customer.pay();
  await customer.tell(emulator.subscription(mia.accountId, 'subscription_activated', ['d1']));
  if (drive) {
    await customer.connectDrive();
    await customer.motion();
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
  }
  return customer;
}

type Customer = Awaited<ReturnType<typeof settled>>;

/** A customer who pays may never be sent to pay again. */
async function expectNoSecondPayment(customer: Customer) {
  for (const path of ['/clips', '/onboarding', '/ring/linked', '/settings']) {
    const html = await customer.read(path);
    if (html.includes('Do not pay again')) continue; // says that the plan is not confirmed
    expect(html, path).not.toMatch(/Start your plan|Restart plan|No plan|Plan ended|Ended Dec/);
  }
}

vi.setConfig({ testTimeout: 30_000 });

describe('when motion arrives before confirmation of an added camera', () => {
  const yard = { id: 'd2', name: 'Yard' };
  const gate = { id: 'd3', name: 'Gate' };

  async function beforeConfirmation() {
    const customer = await settled();
    await customer.pass(2 * DAY);
    customer.fake.setDevices(mia.accountId, [DOOR, yard, gate]);
    await customer.tell(emulator.device(mia.accountId, 'device_added', yard.id));
    await customer.motion({ device: yard.id }); // before payment
    await customer.pass(3 * MINUTE);
    const at = Date.now();
    await customer.pass(MINUTE);
    await customer.motion({ device: yard.id }); // paid, but Ring still lists only the door
    await customer.motion({ device: gate.id }); // not part of this purchase
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
    const activation = (subscriptionId = 'subscription-1') =>
      emulator.subscription(mia.accountId, 'subscription_activated', [yard.id], { at, subscriptionId });
    const confirm = () => customer.fake.setSubscriptions(mia.accountId, [
      { devices: [DOOR.id] },
      { devices: [yard.id] },
    ]);
    return { customer, activation, confirm };
  }

  it('recovers the first paid clip once, without importing earlier motion or the other camera', async () => {
    const { customer, activation, confirm } = await beforeConfirmation();
    confirm();
    await customer.tell(activation());
    await customer.tell(activation());
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
    await customer.tell(activation());
    await customer.pass(7 * HOUR);
    const clips = await customer.context.stores.clips.listByAccount(mia.accountId);
    expect(clips).toHaveLength(4);
    expect(clips).toContainEqual(expect.objectContaining({ eventId: 'e3', status: 'saved' }));
    expect(clips.filter((clip) => clip.reason === 'not_subscribed')).toHaveLength(2);
    expect(customer.saved()).toBe(2);
  });

  it('waits for the same subscription and device to appear in the Ring list', async () => {
    const { customer, activation, confirm } = await beforeConfirmation();
    await customer.tell(activation());
    await customer.pass(MINUTE);
    expect(customer.saved()).toBe(1);
    confirm();
    await customer.pass(8 * MINUTE);
    expect(customer.saved()).toBe(2);
  });

  it('ignores an old subscription even if another now covers that camera', async () => {
    const { customer, activation, confirm } = await beforeConfirmation();
    confirm();
    await customer.tell(activation('previous-subscription'));
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
  });

  it('does not reopen old gaps after the one-hour confirmation window', async () => {
    const { customer, activation, confirm } = await beforeConfirmation();
    await customer.pass(HOUR);
    confirm();
    await customer.tell(activation());
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
  });

  it('does not use a different camera on the same plan as proof of payment', async () => {
    const { customer, activation } = await beforeConfirmation();
    customer.fake.setSubscriptions(mia.accountId, [
      { devices: [DOOR.id, yard.id] },
      { devices: [gate.id] },
    ]);
    await customer.tell(activation());
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
  });

  it('stops again if the payment ends before the worker runs', async () => {
    const { customer, activation, confirm } = await beforeConfirmation();
    confirm();
    await customer.tell(activation());
    expect(await customer.context.stores.clips.listScheduled(mia.accountId)).toHaveLength(1);
    customer.pay();
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_deactivated', [yard.id]));
    await customer.tell(activation());
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
  });
});

describe('when Ring renews the plan', () => {
  it('goes on although Ring never told us', async () => {
    const customer = await settled();
    await customer.pass(29.9 * DAY);
    customer.pay(31);
    await customer.pass(3 * HOUR, 10 * MINUTE);
    await expectNoSecondPayment(customer);
    await customer.motion();
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
  });

  it.each([1, 10])('does not send a customer to pay twice right after the renewal (%s minutes)', async (minutes) => {
    const customer = await settled();
    await customer.pass(30 * DAY - 4 * MINUTE);
    customer.pay(31);
    vi.setSystemTime(START + 30 * DAY + minutes * MINUTE);
    await expectNoSecondPayment(customer);
  });

  it('keeps the clips of the hours in which Ring did not list the new month yet', async () => {
    const customer = await settled();
    await customer.pass(30 * DAY + HOUR);
    await customer.motion();
    await customer.pass(HOUR);
    await customer.motion({ told: false });
    await customer.pass(3 * HOUR);
    await expectNoSecondPayment(customer);
    await customer.start(); // remembers it
    await customer.pass(4 * HOUR);
    await expectNoSecondPayment(customer);
    expect(customer.saved()).toBe(1); // never before Ring confirms
    customer.pay(30);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_activated', ['d1']));
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(3);
  });

  it('waits for one camera while the plan of another goes on', async () => {
    const customer = await settled();
    const yard = { id: 'd2', name: 'Yard' };
    customer.fake.setDevices(mia.accountId, [DOOR, yard]);
    const plans = [
      { devices: ['d1'], expiresAt: START + 30 * DAY },
      { devices: ['d2'], expiresAt: START + 45 * DAY },
    ];
    customer.fake.setSubscriptions(mia.accountId, plans);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_activated', ['d2']));
    await customer.pass(30 * DAY + HOUR);
    customer.fake.setSubscriptions(mia.accountId, plans.slice(1));
    await customer.motion();
    await customer.motion({ device: 'd2' });
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(2);
    customer.fake.setSubscriptions(mia.accountId, [
      { devices: ['d1'], expiresAt: START + 60 * DAY },
      ...plans.slice(1),
    ]);
    await customer.pass(HOUR);
    expect(customer.saved()).toBe(3);
  });

  it('gives up after a day in which Ring never listed it', async () => {
    const customer = await settled();
    await customer.pass(30 * DAY + HOUR);
    customer.fake.setSubscriptions(mia.accountId, []);
    await customer.motion();
    await customer.pass(DAY);
    const [clip] = await customer.context.stores.clips.listByAccount(mia.accountId);
    expect(clip).toMatchObject({ status: 'not_saved', reason: 'not_subscribed' });
    expect(await customer.read('/clips')).toContain('Ended Dec 31');
  });

  it('stops at once when Ring says that the plan ended', async () => {
    const customer = await settled();
    await customer.pass(30 * DAY);
    customer.fake.setSubscriptions(mia.accountId, []);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_deactivated', ['d1']));
    await customer.motion();
    await customer.pass(3 * MINUTE);
    const [clip] = await customer.context.stores.clips.listByAccount(mia.accountId);
    expect(clip).toMatchObject({ status: 'not_saved', reason: 'not_subscribed' });
    expect(await customer.read('/clips')).toContain('Ended Dec 31');
  });

  it('saves again once a lapsed plan is restarted, also when Ring does not tell us', async () => {
    const customer = await settled();
    await customer.pass(33 * DAY);
    expect(await customer.read('/clips')).toMatch(/Ended Dec 31/);
    customer.pay(30);
    await customer.pass(7 * HOUR);
    await expectNoSecondPayment(customer);
    await customer.motion({ told: false });
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(2);
  });
});

describe('when Google Drive is lost', () => {
  it.each([HOUR, 2 * DAY])('recovers only paid clips after a lapse with Drive off for %i ms', async (off) => {
    const customer = await settled({ drive: false });
    await customer.motion();
    await customer.pass(off);
    customer.fake.setSubscriptions(mia.accountId, []);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_deactivated', ['d1']));
    await customer.pass(DAY);
    await customer.motion({ told: false }); // unknown event while unpaid
    await customer.pass(HOUR);
    await customer.motion(); // known event while unpaid
    await customer.pass(DAY);
    await customer.start();
    expect(customer.saved()).toBe(0);
    customer.pay();
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_activated', ['d1']));
    await customer.connectDrive();
    await customer.pass(3 * MINUTE);
    await customer.pass(7 * HOUR);
    const clips = await customer.context.stores.clips.listByAccount(mia.accountId);
    expect(clips).toHaveLength(2);
    expect(clips).toContainEqual(expect.objectContaining({ eventId: 'e1', status: 'saved' }));
    expect(clips).toContainEqual(expect.objectContaining({ reason: 'not_subscribed' }));
    expect(customer.saved()).toBe(1);
  });

  it('says so by email, again a week later, and catches up once it is back', async () => {
    const customer = await settled();
    customer.google.withdrawAccess();
    await customer.pass(DAY);
    await customer.motion();
    await customer.pass(HOUR);
    const wanted = 'Everkeep: Reconnect Google Drive to keep saving clips';
    const told = () => customer.subjects().filter((subject) => subject === wanted).length;
    expect(told()).toBe(1);
    expect(await customer.read('/clips')).toContain('Reconnect Drive');
    await customer.pass(6 * DAY);
    expect(told()).toBe(1);
    await customer.pass(2 * DAY);
    expect(told()).toBe(2);
    await customer.connectDrive();
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(2);
    await customer.pass(9 * DAY);
    expect(told()).toBe(2);
  });

  it('saves clips that Ring is about to delete', async () => {
    const customer = await settled();
    customer.google.withdrawAccess();
    await customer.pass(DAY);
    await customer.motion();
    for (let month = 0; month < 6; month += 1) {
      customer.pay(35);
      await customer.pass(29 * DAY, 6 * HOUR);
    }
    await customer.pass(3 * DAY);
    await customer.connectDrive();
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(2);
  });

  it('writes to a customer who pays and never connected it', async () => {
    const customer = await settled({ drive: false });
    await customer.motion();
    await customer.pass(30 * MINUTE);
    expect(customer.emails).toHaveLength(0); // may well be busy with it
    await customer.pass(HOUR);
    expect(customer.subjects()).toEqual(['Everkeep: Connect Google Drive to save clips']);
    await customer.connectDrive();
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);
  });
});

describe('when the Ring sign-in fails', () => {
  it('says so by email, again a week later and then monthly, until Ring is linked again', async () => {
    const customer = await settled();
    customer.fake.revokeAccessTokens();
    customer.fake.revokeRefreshTokens();
    const wanted = 'Everkeep: Ring is signed out, saving has stopped';
    const told = () => customer.subjects().filter((subject) => subject === wanted).length;
    await customer.pass(DAY);
    expect(told()).toBe(1);
    expect(await customer.read('/clips')).toContain('Ring signed out');
    await customer.pass(7 * DAY);
    expect(told()).toBe(2);
    await customer.pass(28 * DAY);
    expect(told()).toBe(2);
    await customer.pass(3 * DAY);
    expect(told()).toBe(3);
    await customer.link();
    customer.pay();
    await customer.motion();
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
  });

  it('does not write again after the plan was cancelled', async () => {
    const customer = await settled();
    customer.fake.revokeAccessTokens();
    customer.fake.revokeRefreshTokens();
    await customer.pass(DAY);
    const before = customer.emails.length;
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_deactivated', []));
    await customer.pass(9 * DAY);
    expect(customer.emails).toHaveLength(before);
  });

  it('writes within minutes when the link has ended', async () => {
    const customer = await settled();
    await customer.pass(DAY);
    customer.fake.revokeAccessTokens();
    customer.fake.revokeRefreshTokens();
    await customer.motion();
    await customer.pass(10 * MINUTE);
    expect(customer.subjects()).toContain('Everkeep: Ring is signed out, saving has stopped');
  });

  it('goes on by itself after a day in which Ring refused our own password', async () => {
    const customer = await settled();
    customer.fake.failNext(TOKEN, ...Array<number>(2000).fill(401));
    await customer.pass(DAY);
    await customer.motion();
    await customer.pass(DAY);
    customer.fake.failNext(TOKEN);
    await customer.pass(7 * HOUR);
    expect(customer.subjects()).not.toContain('Everkeep: Ring is signed out, saving has stopped');
    await expectNoSecondPayment(customer);
    expect(customer.saved()).toBe(2);
  });

  it('asks for a new link within hours when Ring refuses only this customer', async () => {
    const customer = await settled();
    const other = { accountId: 'account-zoe', email: 'zoe@example.com' };
    await customer.pass(DAY - HOUR);
    customer.fake.failNext(TOKEN, 401, 401);
    await customer.pass(2 * HOUR);
    expect(customer.subjects()).toHaveLength(1); // the first clip
    const refused = await customer.context.stores.connections.get(mia.accountId);
    expect(refused).toMatchObject({ status: 'active', refusedSince: expect.any(Number) });
    customer.fake.failNext(TOKEN);
    await link(customer.context, other, 'code-zoe');
    vi.setSystemTime(Date.now() + 5 * HOUR);
    customer.fake.failNext(TOKEN, 401);
    await expect(customer.context.connections.authFor(mia.accountId)).rejects.toThrow('link Ring');
  });

  it('asks for a new link when Ring goes on refusing', async () => {
    const customer = await settled();
    customer.fake.failNext(TOKEN, ...Array<number>(9000).fill(401));
    await customer.pass(4 * DAY);
    expect(customer.subjects()).toContain('Everkeep: Ring is signed out, saving has stopped');
  });
});

describe('when a paying customer adds cameras', () => {
  const yard = { id: 'd2', name: 'Yard' };
  const porch = { id: 'd3', name: 'Porch' };
  const key = (html: string) => html.match(/data-coverage-key="([^"]+)"/)?.[1];

  it('checks a newly shared camera against what was just paid, even before the plan webhook', async () => {
    const customer = await settled();
    customer.pay(30, ['d1', 'd2']);
    customer.fake.setDevices(mia.accountId, [DOOR, yard]);
    await customer.tell(emulator.device(mia.accountId, 'device_added', 'd2'));
    expect(key(await customer.read('/clips'))).toBeUndefined();
    await customer.motion({ device: 'd2' });
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
  });

  it('keeps a dismissal through repeat notices and renames, but not a same-name replacement', async () => {
    const customer = await settled();
    const add = async (camera: typeof yard) => {
      customer.fake.setDevices(mia.accountId, [DOOR, camera]);
      await customer.tell(emulator.device(mia.accountId, 'device_added', camera.id));
      return key(await customer.read('/clips'));
    };
    const first = await add(yard);
    expect(first).toBeTruthy();
    expect(await add(yard)).toBe(first);
    expect(await add({ ...yard, name: 'Garden' })).toBe(first);
    const replaced = await add({ ...porch, name: yard.name });
    expect(replaced).toBeTruthy();
    expect(replaced).not.toBe(first);
  });

  it('shows one per-camera price, points to Ring, and saves only the cameras selected there', async () => {
    const customer = await settled();
    customer.fake.setDevices(mia.accountId, [DOOR, yard, porch, { id: 'd4', name: 'Gate', encrypted: true }]);
    for (const id of ['d2', 'd3', 'd2']) {
      await customer.tell(emulator.device(mia.accountId, 'device_added', id));
    }
    const html = await customer.read('/clips');
    expect(html.match(/data-coverage-nudge/g)).toHaveLength(1);
    expect(html).toContain('<span>2 cameras not in plan</span><span class="offer-why">$2.99/mo each</span>');
    const target = html.match(/href="\/ring\/linked#([^"]+)">Add</)?.[1];
    expect(target).toBeTruthy();
    expect(await customer.read('/ring/linked')).toContain(`id="${target}">Add cameras in Ring My Apps`);
    await customer.motion({ device: 'd2' });
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(1);

    customer.pay(30, ['d1', 'd2']);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_activated', ['d2']));
    // What Yard missed before it was added is not a reason to add Porch.
    expect(await customer.read('/clips')).toContain('<span>Porch not in plan</span><span class="offer-why">$2.99/mo</span>');
    await customer.motion({ device: 'd2' });
    await customer.motion({ device: 'd3' });
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
    expect(await customer.read('/clips')).toContain('<span class="offer-why">1 clip not saved · $2.99/mo</span>');
    customer.pay(30, ['d1', 'd2', 'd3']);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_activated', ['d3']));
    expect(key(await customer.read('/clips'))).toBeUndefined();
    await customer.motion({ device: 'd3' });
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(3);
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(3);
  });
});

describe('the email about an added camera', () => {
  const YARD = { id: 'd2', name: 'Yard' };
  const PORCH = { id: 'd3', name: 'Porch' };
  const about = (customer: Customer) => customer.emails.filter(({ subject }) => subject.includes('not being saved'));
  /** A paying customer whose first-clip email is more than a day old. */
  async function quiet() {
    const customer = await settled();
    await customer.pass(26 * HOUR);
    return customer;
  }
  async function add(customer: Customer, ...cameras: { id: string; name: string; encrypted?: boolean }[]) {
    customer.fake.setDevices(mia.accountId, [DOOR, ...cameras]);
    for (const { id } of cameras) await customer.tell(emulator.device(mia.accountId, 'device_added', id));
  }

  it('comes once, within the hour, and opens the page that says how to add it', async () => {
    const customer = await quiet();
    await add(customer, YARD);
    await customer.pass(20 * MINUTE);
    expect(about(customer)).toHaveLength(0);
    await customer.pass(40 * MINUTE);
    const [email, ...more] = about(customer);
    expect(more).toHaveLength(0);
    expect(email!.to).toBe(mia.email);
    expect(email!.subject).toBe('Yard is not being saved');
    expect(email!.text).toContain('It is not in your plan.');
    // It says what happened. The price is on the page, and there is no checkout but Ring's.
    expect(email!.text + email!.html).not.toMatch(/\$|2\.99|trial|checkout/i);
    const anchor = email!.text.match(/How to add it: \S+\/ring\/linked#(\S+)/)?.[1];
    expect(anchor).toBeTruthy();
    expect(await customer.read('/ring/linked')).toContain(`id="${anchor}">Add cameras in Ring My Apps`);
    expect(email!.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    // Not again: after a rename, a repeated webhook, a restart or a month.
    await add(customer, { ...YARD, name: 'Garden' });
    customer.stop();
    await customer.start();
    await customer.pass(12 * DAY);
    expect(about(customer)).toHaveLength(1);
  });

  it('names cameras added together in one email', async () => {
    const customer = await quiet();
    await add(customer, YARD);
    await customer.pass(10 * MINUTE);
    await add(customer, YARD, PORCH);
    await customer.pass(2 * HOUR);
    expect(about(customer).map(({ subject }) => subject)).toEqual(['2 cameras are not being saved']);
    expect(about(customer)[0]!.text).toContain('Porch and Yard are not in your plan.');
  });

  it('is not sent to someone who has just paid, although Ring never told us', async () => {
    const customer = await quiet();
    await add(customer, YARD);
    customer.pay(30, ['d1', 'd2']);
    await customer.pass(3 * HOUR);
    expect(about(customer)).toHaveLength(0);
    await customer.motion({ device: 'd2' });
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
  });

  it('waits while Ring does not answer about the plan', async () => {
    const customer = await quiet();
    await add(customer, YARD);
    customer.fake.silencePlan(mia.accountId);
    await customer.pass(3 * HOUR);
    expect(about(customer)).toHaveLength(0);
    customer.fake.silencePlan(mia.accountId, false);
    await customer.pass(HOUR);
    expect(about(customer)).toHaveLength(1);
  });

  it('says nothing about cameras they had when they paid, or took out of the plan', async () => {
    const customer = await settled();
    customer.pay(30, ['d1', 'd2']);
    await add(customer, YARD, PORCH);
    // The account is seen with its plan for the first time only now.
    await customer.context.connections.removeCustomer(
      (await customer.context.stores.connections.get(mia.accountId))!.userId,
    );
    await customer.link();
    await customer.connectDrive();
    await customer.pass(2 * DAY);
    customer.pay(30, ['d1']);
    await customer.tell(emulator.subscription(mia.accountId, 'subscription_deactivated', ['d2']));
    await customer.pass(3 * DAY);
    expect(about(customer)).toHaveLength(0);
  });

  it.each(['encrypted', 'switched off', 'removed again', 'Drive signed out'])('is not sent when: %s', async (why) => {
    const customer = await quiet();
    if (why === 'switched off') {
      const { userId } = (await customer.context.stores.connections.get(mia.accountId))!;
      await customer.context.stores.alerts.setPrefs(userId, { savingStopped: false }, Date.now());
    }
    if (why === 'Drive signed out') {
      const drive = (await customer.context.stores.drive.get(mia.accountId))!;
      await customer.context.stores.drive.put({ ...drive, status: 'needs_reconnect' });
    }
    await add(customer, { ...YARD, encrypted: why === 'encrypted' });
    if (why === 'removed again') {
      customer.fake.setDevices(mia.accountId, [DOOR]);
      await customer.tell(emulator.device(mia.accountId, 'device_removed', 'd2'));
    }
    await customer.pass(3 * DAY);
    expect(about(customer)).toHaveLength(0);
  });

  it('never comes within a day of another routine email', async () => {
    const customer = await settled();
    await add(customer, YARD);
    await customer.pass(20 * HOUR);
    expect(customer.subjects()).toEqual(['Your first clip is saved']);
    await customer.pass(6 * HOUR);
    expect(customer.subjects()).toEqual(['Your first clip is saved', 'Yard is not being saved']);
  });
});

describe('when a camera goes away', () => {
  it('saves again after it was removed and shared again', async () => {
    const customer = await settled();
    customer.fake.setDevices(mia.accountId, []);
    await customer.tell(emulator.device(mia.accountId, 'device_removed', 'd1'));
    expect(await customer.read('/clips')).toContain('No camera');
    await customer.pass(2 * DAY);
    customer.fake.setDevices(mia.accountId, [DOOR]);
    await customer.tell(emulator.device(mia.accountId, 'device_added', 'd1'));
    await customer.motion({ told: false });
    await customer.pass(7 * HOUR);
    expect(customer.saved()).toBe(2);
  });

  it('shows when a replaced camera is not paid for', async () => {
    const customer = await settled();
    customer.fake.setDevices(mia.accountId, [{ id: 'd2', name: 'Front Door' }]);
    await customer.tell(emulator.device(mia.accountId, 'device_added', 'd2'));
    await customer.pass(HOUR);
    expect(await customer.read('/clips')).toContain('No camera');
    customer.pay(30, ['d2']);
    await customer.motion({ device: 'd2' });
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
  });

  it('says which replaced camera is not in the plan, next to one that is', async () => {
    const customer = await settled();
    const yard = { id: 'd2', name: 'Yard' };
    customer.fake.setDevices(mia.accountId, [DOOR, yard]);
    customer.pay(30, ['d1', 'd2']);
    await customer.tell(emulator.device(mia.accountId, 'device_added', 'd2'));
    await customer.pass(7 * HOUR);
    customer.fake.setDevices(mia.accountId, [DOOR, { id: 'd3', name: 'Yard' }]);
    await customer.tell(emulator.device(mia.accountId, 'device_added', 'd3'));
    await customer.motion({ device: 'd3' });
    await customer.pass(HOUR);
    expect(await customer.read('/clips')).toMatch(/Yard[^\n]{0,40}not in plan/);
  });

  it('writes when it is offline for days, and when it is back', async () => {
    const customer = await settled();
    await customer.pass(2 * DAY);
    await customer.tell(emulator.device(mia.accountId, 'device_offline', 'd1'));
    customer.fake.setDevices(mia.accountId, [{ ...DOOR, offline: true }]);
    await customer.pass(3 * DAY);
    expect(await customer.read('/clips')).toContain('<span>Offline</span>');
    const during = customer.subjects().filter((subject) => /offline/i.test(subject));
    expect(during).toHaveLength(1);
    customer.fake.setDevices(mia.accountId, [DOOR]); // Ring does not tell us
    await customer.pass(7 * HOUR);
    expect(customer.subjects().at(-1)).toMatch(/back online/i);
    await customer.motion();
    await customer.pass(3 * MINUTE);
    expect(customer.saved()).toBe(2);
  });
});

describe('when our server is away', () => {
  it('finds everything after five days, also a renewal', async () => {
    const customer = await settled();
    await customer.pass(27 * DAY);
    customer.stop();
    for (let day = 0; day < 5; day += 1) {
      await customer.motion({ told: false });
      await customer.pass(DAY);
    }
    customer.pay(30);
    await customer.start();
    await expectNoSecondPayment(customer);
    await customer.pass(10 * MINUTE);
    expect(customer.saved()).toBe(6);
  });
});
