/** Which cameras are saving, which are not, and the one step to add one: pages and monthly email. */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage } from '../src/email/ses.js';
import type { ClipRecord } from '../src/store/types.js';
import { howToAdd, isWorthAdding, savingState } from '../src/ui/cameraSaving.js';
import type { FakeDevice } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const NOW = Date.parse('2026-11-10T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const second = { accountId: 'account-cabin', email: 'alice@example.com' };
const DOOR: FakeDevice = { id: 'd1', name: 'Front Door' };
const GARAGE: FakeDevice = { id: 'd2', name: 'Garage' };
const SHED: FakeDevice = { id: 'd3', name: 'Shed', encrypted: true };
const PRICE = '$2.99 per camera, per month';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function customer(devices: FakeDevice[], paid: string[], { drive = true, companion = false } = {}) {
  const mail: EmailMessage[] = [];
  const context = setup({
    companion,
    emailTransport: {
      async send(message) {
        mail.push(message);
        return { messageId: `m-${mail.length}` };
      },
    },
  });
  const cookie = (await link(context, alice)).headers['set-cookie']![0]!.split(';')[0]!;
  const pay = (expiresAt: number) =>
    context.fake.setSubscriptions(alice.accountId, [{ devices: paid, expiresAt }]);
  context.fake.setDevices(alice.accountId, devices);
  pay(NOW + 45 * DAY);
  await context.maintain();
  const connectDrive = async (accountId = alice.accountId) => {
    const res = await request(context.app)
      .post('/api/drive/connect')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId, timeZone: 'America/New_York' })
      .expect(303);
    context.google.addCode('google-code');
    await request(context.app)
      .get('/api/drive/callback')
      .set('Cookie', cookie)
      .query({ state: new URL(res.headers.location!).searchParams.get('state')!, code: 'google-code' })
      .expect(303);
  };
  if (drive) await connectDrive();
  const read = async (path: string) =>
    (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
  /** One camera's line, without tags. */
  const row = async (path: string, name: string) =>
    (await read(path))
      .split('<li>')
      .find((part) => part.includes(`<strong>${name}</strong>`))!
      .split('</li>')[0]!
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ');
  let serial = 0;
  const clip = (more: Partial<ClipRecord>) =>
    context.stores.clips.add({
      id: `clip-${(serial += 1)}`,
      accountId: alice.accountId,
      deviceId: 'd1',
      deviceName: 'Front Door',
      kind: 'motion',
      eventTime: Date.now(),
      createdAt: Date.now(),
      status: 'waiting',
      attempts: 1,
      ...more,
    });
  const signDriveOut = async () => {
    const record = (await context.stores.drive.get(alice.accountId))!;
    await context.stores.drive.put({ ...record, status: 'needs_reconnect', connectedAt: Date.now() });
  };
  /** The email that the real engine sends for November. */
  const monthly = async () => {
    vi.setSystemTime(Date.parse('2026-12-02T15:00:00Z'));
    pay(Date.now() + 20 * DAY);
    for (let day = 0; day < 3; day += 1) {
      await context.maintain();
      await context.alerts.runDue();
      vi.setSystemTime(Date.now() + DAY + MINUTE);
    }
    return mail.filter(({ subject }) => subject.includes('saved in November'));
  };
  return { ...context, cookie, read, row, clip, monthly, connectDrive, signDriveOut };
}

const saved = (at = Date.now()) => ({
  status: 'saved' as const,
  saved: { start: at, end: at + 20_000, prerollOffset: null, fileIds: ['file-1'] },
});

describe('whether a camera is saving', () => {
  const fine = { encrypted: false, online: true };

  it('names the first broken link', () => {
    const known = { paid: true, planKnown: true, current: true, place: 'ready' as const };
    const unpaid = { ...known, paid: false };
    expect(savingState(fine, known)).toBe('saving');
    expect(savingState({ encrypted: true, online: false }, { paid: false, planKnown: false, current: false, place: 'none' })).toBe('encrypted');
    expect(savingState({ ...fine, online: false }, { ...unpaid, place: 'none' })).toBe('not_in_plan');
    // A silent Ring is not "no plan", also when it did answer about the cameras.
    expect(savingState(fine, { ...unpaid, planKnown: false })).toBe('plan_unknown');
    expect(savingState(fine, { ...known, planKnown: false })).toBe('saving');
    expect(savingState(fine, { ...known, current: false })).toBe('no_answer');
    expect(savingState({ online: true }, known)).toBe('unconfirmed');
    for (const place of ['none', 'signed_out', 'full'] as const) {
      expect(savingState({ ...fine, online: false }, { ...known, place })).toBe('no_place');
    }
    expect(savingState({ ...fine, online: false, motionOff: true }, known)).toBe('offline');
    expect(savingState({ ...fine, motionOff: true }, known)).toBe('motion_off');
  });

  it('offers only a camera that Everkeep could really save', () => {
    expect(isWorthAdding({ isCamera: true, encrypted: false }, false)).toBe(true);
    expect(isWorthAdding({ isCamera: true, encrypted: false }, true)).toBe(false);
    expect(isWorthAdding({ isCamera: false, encrypted: false }, false)).toBe(false);
    expect(isWorthAdding({ isCamera: true, encrypted: true }, false)).toBe(false);
    expect(isWorthAdding({ isCamera: true }, false)).toBe(false);
  });

  it('escapes names and counts them', () => {
    expect(howToAdd(['<b>'])).toContain('&#60;b&#62; is not in your plan. To add it,');
    expect(howToAdd(['A', 'B', 'C'])).toContain('A, B, and C are not in your plan. To add one,');
  });
});

describe('the Cameras page', () => {
  it('marks each camera and gives one step for the one that is out', async () => {
    const context = await customer([DOOR, GARAGE, SHED, { id: 'd4', name: 'Yard', offline: true }], ['d1', 'd4']);
    const page = await context.read('/ring/linked');
    expect(page).toContain('Everkeep is saving 1 of 4 cameras.');
    expect(await context.row('/ring/linked', 'Front Door')).toMatch(/In your plan\. Saving Online/);
    expect(await context.row('/ring/linked', 'Garage')).toMatch(/Not in your plan\. Not saving Online/);
    expect(await context.row('/ring/linked', 'Shed')).toMatch(/Video encryption is on.* Not saving/);
    expect(await context.row('/ring/linked', 'Yard')).toMatch(/In your plan\. Offline now/);
    const add = page.split('id="add-camera"')[1]!;
    expect(add).toContain('Garage is not in your plan. To add it, open Ring My Apps in the Ring app');
    expect(page.split(PRICE)).toHaveLength(2);
    expect(page).not.toContain('btn gold');
  });

  it('sells nothing when every camera is in the plan, but says which cameras it cannot see', async () => {
    const page = await (await customer([DOOR], ['d1'])).read('/ring/linked');
    expect(page).toContain('Everkeep is saving 1 of 1 camera.');
    expect(page).toContain('Everkeep sees only the cameras you share with it in Ring My Apps.');
    expect(page).not.toContain('$2.99');
  });

  it('says that nothing is saved when Google Drive is missing, signed out or full, and offers nothing', async () => {
    const none = await customer([DOOR, GARAGE], ['d1'], { drive: false });
    const out = await customer([DOOR, GARAGE], ['d1']);
    await out.signDriveOut();
    const full = await customer([DOOR, GARAGE], ['d1']);
    await full.clip({ reason: 'storage_full' });
    for (const [context, why] of [
      [none, 'Google Drive is not connected'],
      [out, 'Google Drive is signed out'],
      [full, 'Google Drive is full'],
    ] as const) {
      const page = await context.read('/ring/linked');
      expect(page, why).toContain(`No camera is being saved right now.</strong> ${why}.`);
      expect(page, why).not.toContain('class="chip">Saving');
      expect(page, why).not.toContain(PRICE);
      // Settings leads here, so it says what comes first instead of leading nowhere.
      const add = page.split('id="add-camera"');
      expect(add, why).toHaveLength(2);
      expect(add[1], why).toMatch(/^>Add a camera<\/h3><p>First (connect|reconnect|free up space in) Google Drive\. Until then, no camera can be saved\.<\/p>/);
      expect(await context.read('/settings'), why).toContain('href="/ring/linked#add-camera"');
      expect(await context.row('/settings', 'Front Door')).toContain(`Not saving · ${why}`);
    }
  });

  it('counts a camera with motion detection off as not fully saving', async () => {
    const context = await customer([DOOR, { ...GARAGE, motion: 'off' }], ['d1', 'd2']);
    expect(await context.read('/ring/linked')).toContain('Everkeep is saving 1 of 2 cameras.');
    expect(await context.row('/ring/linked', 'Garage')).toContain('Motion off');
  });

  it('has one place that Settings can link to, also with two Ring accounts', async () => {
    const context = await customer([DOOR, GARAGE], ['d1']);
    await link(context, second, 'code-2');
    context.fake.setDevices(second.accountId, [{ id: 'c1', name: 'Cabin' }]);
    context.fake.setSubscriptions(second.accountId, [{ devices: ['c1'], expiresAt: NOW + 45 * DAY }]);
    await context.maintain();
    await context.connectDrive(second.accountId);
    const page = await context.read('/ring/linked');
    expect(page.split('>Add a camera</h3>')).toHaveLength(3);
    expect(page.split('id="add-camera"')).toHaveLength(2);
    expect(await context.read('/settings')).toContain('href="/ring/linked#add-camera"');
  });
});

describe('Settings', () => {
  it('checks off only a camera that is saving', async () => {
    const context = await customer([DOOR, GARAGE, SHED], ['d1']);
    expect(await context.row('/settings', 'Front Door')).toMatch(/✓ Front Door Saving · In your plan · Online/);
    expect(await context.row('/settings', 'Garage')).toContain('Not saving · Not in your plan');
    expect(await context.row('/settings', 'Shed')).toContain('Not saving · Video encryption is on');
    await context.signDriveOut();
    expect(await context.row('/settings', 'Front Door')).not.toContain('✓');
  });
});

describe('the Clips page', () => {
  it('tells who pays for an encrypted camera, without a price', async () => {
    const context = await customer([DOOR, SHED], ['d1', 'd3']);
    const page = await context.read('/clips');
    expect(page).toContain('<strong>Shed is not being saved</strong>');
    expect(page).toContain('In your plan, but video encryption is on.');
    expect(page).not.toContain('data-coverage-nudge');
    expect(page).not.toContain('$2.99');
    // Not in the plan and encrypted: their choice, so no note.
    expect(await (await customer([DOOR, SHED], ['d1'])).read('/clips')).not.toContain('Shed is not being saved');
  });

  it('gives the reason when a search for one camera is empty, and never an offer', async () => {
    const context = await customer([DOOR, GARAGE, SHED], ['d1']);
    await context.clip(saved());
    const garage = await context.read('/clips?camera=d2');
    expect(garage).toContain('Garage is not being saved now: it is not in your plan.');
    expect(garage).not.toContain('$2.99');
    expect(garage).not.toContain('data-coverage-nudge');
    expect(await context.read('/clips?camera=d3')).toContain('Shed is not being saved now: video encryption is on.');
    expect(await context.read('/clips?camera=d1&show=not_saved')).not.toContain('is not being saved now');
  });

  it('claims nothing about the plan while Ring does not answer', async () => {
    const context = await customer([DOOR, GARAGE], ['d1']);
    expect(await context.read('/clips')).toContain('data-coverage-nudge');
    context.fake.failNext('GET /v1/devices', 400);
    await context.read('/settings?checked=1');
    expect(await context.read('/clips')).not.toContain('data-coverage-nudge');
    expect(await context.read('/clips?camera=d2')).not.toContain('is not being saved now');
  });
});

describe('the monthly email', () => {
  it('names the cameras that are not saved, once, without a price', async () => {
    const context = await customer([DOOR, GARAGE, SHED], ['d1']);
    await context.clip(saved());
    await context.clip({ deviceId: 'd2', deviceName: 'Garage', status: 'not_saved', reason: 'not_subscribed' });
    const mails = await context.monthly();
    expect(mails).toHaveLength(1);
    for (const body of [mails[0]!.html, mails[0]!.text]) {
      expect(body.split('Not being saved now:')).toHaveLength(2);
      expect(body).toContain('Garage (not in your plan) and Shed (video encryption is on).');
      expect(body).toContain('/ring/linked');
      expect(body).not.toContain('$');
      // The customer did not pay for it, so it is no failure.
      expect(body).not.toContain("wasn't saved");
      expect(body).not.toMatch(/0<\/|^0 not saved$/m);
    }
  });

  it('still counts a real failure', async () => {
    const context = await customer([DOOR, GARAGE], ['d1']);
    await context.clip(saved());
    await context.clip({ status: 'not_saved', reason: 'failed' });
    expect((await context.monthly())[0]!.text).toContain("1 clip wasn't saved.");
  });

  it('says that no camera is saved when Google Drive is signed out', async () => {
    const context = await customer([DOOR, GARAGE], ['d1']);
    await context.clip(saved());
    await context.signDriveOut();
    const [mail] = await context.monthly();
    for (const body of [mail!.html, mail!.text]) {
      expect(body).toContain('No camera is being saved now: Google Drive is signed out.');
      expect(body).not.toContain('Not being saved now:');
    }
  });

  it('says nothing extra when every camera is saved', async () => {
    const context = await customer([DOOR], ['d1']);
    await context.clip(saved());
    const [mail] = await context.monthly();
    expect(mail!.text).not.toMatch(/being saved now/);
    expect(mail!.text).not.toContain('See your cameras');
  });
});

/** Two Ring accounts of one customer: Front Door, Garage and Shed, and a cabin. */
async function withCabin(cabinPaid: string[], cabinDrive: boolean) {
  const context = await customer([DOOR, GARAGE, SHED], ['d1']);
  await link(context, second, 'code-2');
  context.fake.setDevices(second.accountId, [{ id: 'c1', name: 'Cabin' }, { id: 'c2', name: 'Barn' }]);
  context.fake.setSubscriptions(
    second.accountId,
    cabinPaid.length > 0 ? [{ devices: cabinPaid, expiresAt: NOW + 45 * DAY }] : [],
  );
  await context.maintain();
  if (cabinDrive) await context.connectDrive(second.accountId);
  return context;
}
const PAGES = ['/ring/linked', '/settings', '/clips', '/clips?camera=d2'];
const DO_NOT_PAY = 'If you already paid, do not pay again.';

describe('Garage was just paid for, and Ring does not answer about the plan', () => {
  it.each([1, 2])('stays unconfirmed on every page until Ring answers (%i Ring accounts)', async (accounts) => {
    const context = accounts === 1 ? await customer([DOOR, GARAGE, SHED], ['d1']) : await withCabin(['c1', 'c2'], true);
    await context.clip(saved());
    expect(await context.read('/clips')).toContain('data-coverage-nudge');
    await context.clip({ deviceId: 'd2', deviceName: 'Garage', status: 'not_saved', reason: 'not_subscribed' });
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1', 'd2'], expiresAt: NOW + 45 * DAY }]);
    context.fake.silencePlan(alice.accountId);
    const silent = async (when: string) => {
      for (const path of PAGES) {
        const text = await context.read(path);
        expect(text, `${when} ${path}`).not.toMatch(/not in your plan|data-coverage-nudge|1 event was/i);
        if (path !== '/settings') expect(text, `${when} ${path}`).not.toContain('$2.99');
      }
      expect(await context.row('/ring/linked', 'Garage'), when).toMatch(/Garage : Plan not confirmed\./);
      expect(await context.row('/settings', 'Garage'), when).toContain('Plan not confirmed');
      expect(await context.read('/ring/linked'), when).toContain(DO_NOT_PAY);
      const settings = await context.read('/settings');
      expect(settings, when).toContain(DO_NOT_PAY);
      expect(settings, when).toContain('in your ' + (accounts === 1 ? 'plan' : 'plans') + ' when Ring last answered.');
      expect(await context.read('/clips?camera=d2&show=kept'), when).toContain(
        'Ring did not answer, so Everkeep cannot tell whether Garage is in your plan.',
      );
    };
    await context.read('/ring/linked?checked=1');
    await silent('after the check');
    // Only the cameras answer again. That says nothing about the plan.
    await context.coverage.sync(alice.accountId);
    expect(context.coverage.isCurrent(alice.accountId)).toBe(true);
    const clips = await context.read('/clips');
    expect(clips).not.toContain('data-coverage-nudge');
    expect(clips).not.toContain('$2.99');
    expect(await context.read('/clips?camera=d2&show=kept')).toContain('cannot tell whether Garage is in your plan');
    await silent('after a camera refresh');

    context.fake.silencePlan(alice.accountId, false);
    await context.read('/settings');
    expect(await context.row('/settings', 'Garage')).toContain('Saving · In your plan');
    expect(await context.read('/settings')).not.toContain(DO_NOT_PAY);
  });

  it('says so in both formats of the monthly email, and blames nobody', async () => {
    const context = await customer([DOOR, GARAGE, SHED], ['d1']);
    await context.clip(saved());
    await context.clip({ deviceId: 'd2', deviceName: 'Garage', status: 'not_saved', reason: 'not_subscribed' });
    context.fake.silencePlan(alice.accountId);
    const mails = await context.monthly();
    expect(mails).toHaveLength(1);
    for (const body of [mails[0]!.html, mails[0]!.text]) {
      expect(body).toContain('Ring did not answer, so your plan is not confirmed for Garage.');
      expect(body).toContain('Not being saved now: Shed (video encryption is on).');
      expect(body).not.toMatch(/not in your plan|cameras? in your plan|wasn't saved|\$/);
      expect(body).not.toMatch(/0<\/|^0 not saved$/m);
    }
  });
});

describe('two Ring accounts', () => {
  it('offers a camera only in an account where it would be saved', async () => {
    // The first account saves. The second has a plan, but nowhere to save to.
    const context = await withCabin(['c1'], false);
    let nudge = /<aside class="nudge"[\s\S]*?<\/aside>/.exec(await context.read('/clips'))![0];
    expect(nudge).toContain('Garage is not in your plan.');
    expect(nudge).not.toContain('Barn is');
    expect(nudge).not.toContain('Ring account with Cabin');
    expect(await context.read('/clips?camera=c1')).toContain(
      'Cabin is not being saved now: Google Drive is not connected.',
    );
    await context.connectDrive(second.accountId);
    nudge = /<aside class="nudge"[\s\S]*?<\/aside>/.exec(await context.read('/clips'))![0];
    expect(nudge).toContain('2 cameras are not being saved');
    expect(nudge).toContain('Garage and Barn are not in your plan.');
  });

  it('offers nothing in an account without a plan', async () => {
    const context = await withCabin([], true);
    const nudge = /<aside class="nudge"[\s\S]*?<\/aside>/.exec(await context.read('/clips'))![0];
    expect(nudge).not.toMatch(/Cabin is|Barn is/);
  });

  it('leads "Add another camera" to the account that can have one', async () => {
    const context = await withCabin(['c1'], true);
    await context.signDriveOut();
    const page = await context.read('/ring/linked');
    expect(page.split('id="add-camera"')).toHaveLength(2);
    expect(page.split('id="add-camera"')[1]).toMatch(/^>Add a camera<\/h3><p>Barn is not in your plan\./);
  });
});

describe('"Add another camera" in Settings', () => {
  it('always leads to something', async () => {
    const paid = await customer([DOOR, GARAGE], ['d1']);
    const states: Record<string, () => void | Promise<void>> = {
      paid: () => undefined,
      'Ring is silent about an active plan': () => paid.fake.silencePlan(alice.accountId),
      'no answer about cameras': () => {
        paid.fake.silencePlan(alice.accountId, false);
        paid.fake.failNext('GET /v1/devices', 400);
      },
      'plan ended': () => {
        paid.fake.setSubscriptions(alice.accountId, []);
      },
      'every camera encrypted': () => paid.fake.setDevices(alice.accountId, [SHED]),
      'no cameras': () => paid.fake.setDevices(alice.accountId, []),
    };
    for (const [name, change] of Object.entries(states)) {
      await change();
      expect((await paid.read('/ring/linked')).split('id="add-camera"'), name).toHaveLength(2);
    }
  });
});

describe('after video encryption is turned off', () => {
  const check = async (context: Awaited<ReturnType<typeof customer>>) => {
    context.fake.setDevices(alice.accountId, [DOOR, { ...SHED, encrypted: false }]);
    const res = await request(context.app)
      .post('/api/cameras/check')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: alice.accountId, deviceId: 'd3' })
      .expect(200);
    expect(res.text).toContain('Shed is not encrypted');
    return res.text;
  };

  it.each([['paid', ['d1', 'd3']], ['not paid', ['d1']]])('names the place to save first (%s)', async (_, paid) => {
    const none = await customer([DOOR, SHED], paid, { drive: false });
    const out = await customer([DOOR, SHED], paid);
    await out.signDriveOut();
    const full = await customer([DOOR, SHED], paid);
    await full.clip({ reason: 'storage_full' });
    for (const [context, words] of [
      [none, 'Google Drive is not connected. First connect Google Drive.'],
      [out, 'Google Drive is signed out. First reconnect Google Drive.'],
      [full, 'Google Drive is full. First free up space in Google Drive.'],
    ] as const) {
      const text = await check(context);
      expect(text).toContain(`${words} Until then, no camera can be saved.`);
      expect(text).not.toContain('$2.99');
      expect(text).not.toContain('New clips will be saved');
    }
  });

  it('offers or promises only what is true once there is a place', async () => {
    expect(await check(await customer([DOOR, SHED], ['d1', 'd3']))).toContain('New clips will be saved.');
    expect(await check(await customer([DOOR, SHED], ['d1']))).toContain('Shed is not in your plan. To add it,');
    const silent = await customer([DOOR, SHED], ['d1']);
    silent.fake.silencePlan(alice.accountId);
    const text = await check(silent);
    expect(text).toContain(`your plan is not confirmed. ${DO_NOT_PAY}`);
    expect(text).not.toContain('$2.99');
    // Paid a moment ago, and the webhook has not come: the check asks for the plan too.
    const justPaid = await customer([DOOR, SHED], ['d1']);
    justPaid.fake.setSubscriptions(alice.accountId, [{ devices: ['d1', 'd3'], expiresAt: NOW + 45 * DAY }]);
    expect(await check(justPaid)).toContain('New clips will be saved.');
  });
});

describe('motion detection off on the only paid camera', () => {
  it('says on every page that doorbell presses can still be saved', async () => {
    const context = await customer([{ ...DOOR, motion: 'off' }, GARAGE], ['d1']);
    const only = 'only doorbell button presses can be saved';
    const cameras = await context.read('/ring/linked');
    expect(cameras).toContain(only);
    expect(cameras).toContain('Doorbell button presses can still be saved.');
    expect(cameras).not.toContain('Everkeep is saving 0');
    const clips = await context.read('/clips');
    expect(clips).toContain('Saving new clips');
    expect(clips).toContain(only);
    expect(clips).not.toContain('walk past a camera');
    expect(await context.row('/settings', 'Front Door')).toContain(only);
    await context.clip(saved());
    const later = await context.read('/clips');
    expect(later).toContain('Front Door');
    expect(later).toContain(only);
    // With no place to save to, a press is not saved either.
    await context.signDriveOut();
    for (const path of ['/ring/linked', '/settings', '/clips']) {
      expect(await context.read(path), path).not.toContain('presses can');
    }
  });
});
