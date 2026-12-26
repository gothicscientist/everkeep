/** Ring's preflight checks on what customers see: camera status, empty states, guidance, linking. */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeDevice } from './helpers/fakeRing.js';
import { link, linkParams, ORIGIN, setup } from './helpers/setup.js';
import { OFFLINE_MEANS } from '../src/ui/ringSettings.js';

const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const bob = { accountId: 'account-bob', email: 'bob@example.com' };
const DOOR: FakeDevice = { id: 'd1', name: 'Front Door' };
const GARAGE: FakeDevice = { id: 'd2', name: 'Garage' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;

async function customer(devices: FakeDevice[], paid = ['d1', 'd2']) {
  const context = setup();
  const cookie = cookieOf(await link(context, alice));
  context.fake.setDevices(alice.accountId, devices);
  context.fake.setSubscriptions(
    alice.accountId,
    paid.length > 0 ? [{ devices: paid, expiresAt: NOW + 30 * DAY }] : [],
  );
  await context.maintain();
  const read = async (path: string) =>
    (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
  /** One camera's row, without tags. */
  const row = async (path: string, name: string) =>
    (await read(path))
      .split('<li>')
      .find((part) => part.includes(`<strong>${name}</strong>`))!
      .split('</li>')[0]!
      .replace(/<[^>]*>/g, ' ');
  /** Ring stops accepting Everkeep's access. */
  const signOut = async () => {
    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
  };
  return { ...context, cookie, read, row, signOut };
}

async function connectDrive(context: ReturnType<typeof setup> & { cookie: string }, accountId: string) {
  const post = await request(context.app).post('/api/drive/connect').set('Cookie', context.cookie)
    .set('Origin', ORIGIN).type('form').send({ accountId, timeZone: 'America/New_York' }).expect(303);
  context.google.addCode(`google-${accountId}`);
  await request(context.app).get('/api/drive/callback').set('Cookie', context.cookie).query({
    state: new URL(post.headers.location!).searchParams.get('state')!,
    code: `google-${accountId}`,
  }).expect(303);
}

describe('camera status', () => {
  it('labels offline cameras with a clean chip and clears it once back online', async () => {
    const context = await customer([DOOR, { ...GARAGE, offline: true }]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Front Door'), path).toContain('In plan');
      expect(await context.row(path, 'Front Door'), path).toContain('Online');
      // Ring wants the camera's own state next to the plan, dimmed, and said what it means, once.
      const row = await context.row(path, 'Garage');
      expect(row, path).toContain('Offline');
      expect(row, path).toContain('In plan');
      expect(await context.read(path), path).toContain('class="grow cam-off"');
      expect((await context.read(path)).split(OFFLINE_MEANS), path).toHaveLength(2);
    }
    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.read(path), path).not.toContain('Offline');
    }
  });

  it('labels cameras that are not in the plan or are encrypted too', async () => {
    const context = await customer(
      [{ ...DOOR, encrypted: true }, { ...GARAGE, offline: true }],
      ['d1'],
    );
    expect(await context.row('/settings', 'Front Door')).toContain('Encrypted');
    expect(await context.row('/settings', 'Garage')).toContain('Not in plan');
  });

  it('claims nothing when Ring did not say, or signed Everkeep out', async () => {
    const context = await customer([
      { ...DOOR, missing: ['status'] },
      GARAGE,
      { id: 'd3', name: 'Shed', offline: true },
    ], ['d1', 'd2', 'd3']);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Front Door'), path).not.toContain('Offline');
      expect(await context.row(path, 'Shed'), path).toContain('Offline');
    }
    await context.signOut();
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Garage'), path).toContain('Signed out');
      expect(await context.row(path, 'Shed'), path).not.toContain('Offline');
    }
  });

  it('keeps encrypted and unpaid cameras cleanly labeled without promising saving', async () => {
    const context = await customer(
      [
        { ...DOOR, offline: true },
        { ...GARAGE, offline: true, encrypted: true },
      ],
      ['d2'],
    );
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('Not in plan');
      expect(text, path).toContain('Encrypted');
      expect(text, path).not.toContain('reconnects');
    }
  });

  it('says how to connect a camera when Ring shares none', async () => {
    const context = await customer([]);
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('No cameras shared from Ring.');
      expect(text, path).toContain('Open Ring Appstore, find Everkeep, and pick your cameras.');
      expect(text, path).not.toMatch(/\bPC\b|\bNAS\b/);
      expect(text, path).toContain(`<a href="${path}?checked=1">Check again</a>`);
    }
    context.fake.setDevices(alice.accountId, [DOOR]);
    expect(await context.row('/settings?checked=1', 'Front Door')).toContain('In plan');
  });

  it('gives the Ring Appstore steps once when there is no plan either', async () => {
    const context = await customer([], []);
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('<p class="sub">No cameras shared from Ring.</p>');
      expect(text.split('Find Everkeep in the Ring Appstore'), path).toHaveLength(2);
      expect(text.split('Check my plan'), path).toHaveLength(2);
      expect(text, path).not.toContain('Check again');
    }
  });

  it('does not blame Ring for sharing no cameras when it was not asked or did not answer', async () => {
    const context = await customer([]);
    context.fake.failNext('GET /v1/devices', 400);
    expect(await context.read('/settings?checked=1')).not.toContain('No cameras shared from Ring');
    await context.signOut();
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).not.toContain('No cameras shared from Ring');
    }
  });
});

describe('when Ring does not answer', () => {
  const DEVICES = 'GET /v1/devices';
  const SUBSCRIPTIONS = 'GET /v1/accounts/me/subscriptions';

  it('never says Ring shared no cameras when the camera list was never read', async () => {
    const context = setup();
    const cookie = cookieOf(await link(context, alice));
    const read = async (path: string) =>
      (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
    context.fake.setDevices(alice.accountId, [DOOR]);
    context.fake.setSubscriptions(alice.accountId, [
      { devices: ['d1'], expiresAt: NOW + 30 * DAY },
    ]);
    await context.billing.reconcile(alice.accountId);
    expect(await context.stores.cameras.list([alice.accountId])).toEqual([]);

    for (const path of ['/settings', '/settings?checked=1', '/ring/linked']) {
      context.fake.failNext(DEVICES, 400);
      const text = await read(path);
      expect(text, path).not.toContain('No cameras shared from Ring');
    }
    const text = await read('/settings');
    expect(text).toContain('<strong>Front Door</strong>');
    expect(text).not.toContain('No cameras shared from Ring');
  });

  it('asks Ring before Settings says that none are shared any more', async () => {
    const context = await customer([DOOR]);
    context.fake.setDevices(alice.accountId, []);
    await context.maintain();
    context.fake.failNext(DEVICES, 400);
    expect(await context.read('/settings')).not.toContain('No cameras shared from Ring');
    expect(await context.read('/settings')).toContain('No cameras shared from Ring');
  });

  it('shows no status from before as if it were true now', async () => {
    const devices = [{ ...DOOR, motion: 'off' as const }, { ...GARAGE, offline: true }];
    for (const operation of [DEVICES, SUBSCRIPTIONS]) {
      for (const path of ['/ring/linked', '/ring/linked?checked=1', '/settings?checked=1']) {
        const label = `${operation} ${path}`;
        const context = await customer(devices);
        context.fake.failNext(operation, 400);
        const text = await context.read(path);
        expect(text, label).toContain('<strong>Garage</strong>');
        expect(text, label).not.toMatch(/>Offline<|>Motion off</);
      }
    }
  });

  it('remembers a failed check on a page that does not ask, until Ring answers', async () => {
    const context = await customer([DOOR, { ...GARAGE, offline: true }]);
    for (const check of [() => context.read('/ring/linked'), () => context.maintain()]) {
      context.fake.failNext(DEVICES, 400);
      await check();
      const text = await context.read('/settings');
      expect(text).not.toContain('>Offline<');

      await context.maintain();
      expect(await context.row('/settings', 'Front Door')).toContain('In plan');
      expect(await context.row('/settings', 'Garage')).toContain('Offline');
    }
  });
});

describe('Clips before Ring has listed the cameras', () => {
  const DEVICES = 'GET /v1/devices';
  const second = { accountId: 'account-alice-2', email: alice.email };
  const plan = (...devices: string[]) => [{ devices, expiresAt: NOW + 30 * DAY }];
  const NONE = 'No cameras shared from Ring.';

  /** The card at the top of Clips. */
  function hero(html: string) {
    const card = html.split('<section data-live-poll')[1]!.split('</section>')[0]!;
    const words = (part: RegExp) => card.match(part)?.[1]?.replace(/<[^>]*>/g, '');
    return {
      status: words(/<span class="pill (?:warn|live)">(.*?)<\/span><\/span>/),
      headline: words(/<p class="headline">(.*?)<\/p>/),
      detail: words(/<p class="sub">(.*?)<\/p>/),
      action: words(/<a class="btn gold"[^>]*>(.*?)<\/a>/),
    };
  }
  const WAITING = {
    status: 'Waiting for Ring',
    headline: 'Checking cameras',
    detail: undefined,
    action: undefined,
  };
  const EMPTY = {
    status: 'No camera',
    headline: 'Check cameras',
    detail: NONE,
    action: 'Review cameras',
  };

  /** Linked and paid. Ring has not been asked for the cameras. */
  async function paid(devices: FakeDevice[], options: Parameters<typeof setup>[0] = {}) {
    const context = setup(options);
    const cookie = cookieOf(await link(context, alice));
    context.fake.setDevices(alice.accountId, devices);
    context.fake.setSubscriptions(alice.accountId, plan('d1'));
    await context.billing.reconcile(alice.accountId);
    expect(await context.stores.cameras.list([alice.accountId])).toEqual([]);
    const clips = async () =>
      (await request(context.app).get('/clips').set('Cookie', cookie).expect(200)).text;
    const asked = () => context.fake.calls('GET', '/v1/devices').length;
    return { ...context, cookie, clips, asked };
  }

  it.each([true, false])('waits for a list that failed, then shows the camera (Drive: %s)', async (drive) => {
    const context = await paid([DOOR]);
    if (drive) await connectDrive(context, alice.accountId);
    context.fake.failNext(DEVICES, 400);
    for (let i = 0; i < 2; i++) {
      const page = await context.clips();
      expect(hero(page)).toEqual(WAITING);
      expect(page).not.toContain('slim-bar');
    }
    expect(context.asked()).toBe(1);

    vi.setSystemTime(NOW + MINUTE);
    expect(hero(await context.clips()).headline).toBe(
      drive ? 'Ready for your first clip' : 'Connect Google Drive',
    );
    expect(context.asked()).toBe(2);
  });

  it('waits for a list that is late, and shows it once it is there', async () => {
    let answer = () => {};
    const silence = new Promise<void>((done) => {
      answer = done;
    });
    const { fake } = setup();
    const fetch: typeof fake.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input;
      if (new URL(url).pathname === '/v1/devices') await silence;
      return fake.fetch(input, init);
    };
    const context = await paid([DOOR], { fake: { ...fake, fetch }, firstCheckWaitMs: 40 });
    await connectDrive(context, alice.accountId);
    expect(hero(await context.clips())).toEqual(WAITING);
    answer();
    await vi.waitFor(async () =>
      expect(hero(await context.clips()).headline).toBe('Ready for your first clip'),
    );
    expect(context.asked()).toBe(1);
  });

  it('says that none are shared only while that is what Ring last answered', async () => {
    const context = await paid([]);
    expect(hero(await context.clips())).toEqual(EMPTY);
    expect(hero(await context.clips())).toEqual(EMPTY);
    expect(context.asked()).toBe(1);

    context.fake.failNext(DEVICES, 400);
    await context.coverage.sync(alice.accountId).catch(() => undefined);
    expect(hero(await context.clips())).toEqual(WAITING);
    vi.setSystemTime(NOW + MINUTE);
    expect(hero(await context.clips())).toEqual(EMPTY);
  });

  it('keeps what is known about cameras, the plan and the sign-in when Ring is silent', async () => {
    const fail = async (context: Awaited<ReturnType<typeof customer>>) => {
      context.fake.failNext(DEVICES, 400);
      await context.coverage.sync(alice.accountId).catch(() => undefined);
      expect(context.coverage.isCurrent(alice.accountId)).toBe(false);
      return hero(await context.read('/clips'));
    };
    expect(await fail(await customer([{ ...DOOR, encrypted: true }]))).toMatchObject({
      status: 'No camera',
      detail: expect.stringContaining('ncrypt') as string,
    });
    expect(await fail(await customer([DOOR], ['d2']))).toMatchObject({
      status: 'No camera',
      detail: 'No cameras ready to save.',
    });
    expect(await fail(await customer([], []))).toMatchObject({ status: 'No plan' });

    const unknown = await customer([], []);
    unknown.fake.silencePlan(alice.accountId);
    await unknown.read('/settings?checked=1');
    expect(hero(await unknown.read('/clips'))).toMatchObject({ status: 'Unconfirmed' });

    const signedOut = await customer([]);
    await signedOut.signOut();
    expect(await fail(signedOut)).toMatchObject({ status: 'Ring signed out' });
  });

  describe('with a second Ring account that Ring did not list', () => {
    async function two(devices: FakeDevice[], covered: string[]) {
      const context = await customer(devices, covered);
      await link(context, second, 'code-2');
      context.fake.setDevices(second.accountId, [{ id: 'd9', name: 'Barn' }]);
      context.fake.setSubscriptions(second.accountId, plan('d9'));
      await context.billing.reconcile(second.accountId);
      context.fake.failNext(DEVICES, 400);
      return context;
    }

    it('says that saving works for the first one, and nothing about the other', async () => {
      const context = await two([DOOR], ['d1']);
      await connectDrive(context, alice.accountId);
      const page = await context.read('/clips');
      expect(hero(page).headline).toBe('Ready for your first clip');
      expect(page).not.toMatch(/No camera|no cameras|slim-bar/);
    });

    it('does not say that it has no cameras when it leads', async () => {
      const context = await two([DOOR], []);
      const page = await context.read('/clips');
      expect(hero(page)).toEqual({ ...WAITING, detail: 'For 1 of 2 Ring accounts.' });
      expect(page).not.toMatch(/No camera|no cameras/);
      vi.setSystemTime(NOW + MINUTE);
      expect(hero(await context.read('/clips')).detail).toContain('Ring account with Barn.');
    });

    it('leads with the account that Ring said shares none', async () => {
      const context = await two([], ['d1']);
      const { detail, ...rest } = hero(await context.read('/clips'));
      expect(rest).toEqual({ status: EMPTY.status, headline: EMPTY.headline, action: EMPTY.action });
      expect(detail).toContain(NONE);
    });
  });
});

describe('right after linking', () => {
  it('names the Ring account and says which cameras work', async () => {
    const context = await customer([DOOR, { id: 'd9', name: 'Hallway', encrypted: true }]);
    const text = await context.read('/ring/linked');
    expect(text).toContain('✓ Ring linked');
    expect(text).toContain(alice.email);
    expect(text).toContain('Works with unencrypted Ring cameras and doorbells.');
    await context.signOut();
    expect(await context.read('/ring/linked')).not.toContain('✓ Ring linked');
  });

  it('names the plan in Settings, the way to change it, and what a cancellation does', async () => {
    const context = await customer([DOOR]);
    const active = await context.read('/settings');
    expect(active).toContain('Automatic backup');
    expect(active).toContain('In the Ring app: My Apps → Everkeep.');
    expect(active).toContain('If you cancel, new clips save through the paid date.');
    expect(active).not.toContain('Reactivate it first');

    context.fake.setSubscriptions(alice.accountId, []);
    await context.maintain();
    for (const path of ['/settings', '/ring/linked']) {
      const ended = await context.read(path);
      expect(ended, path).toContain('Ring subscription cancelled too? Reactivate it first in the Ring app.');
      expect(ended, path).not.toContain('If you cancel');
    }
  });
});

describe('after a restart', () => {
  it('asks Ring before Settings shows a status from before', async () => {
    const before = await customer([DOOR, { ...GARAGE, offline: true }]);
    const restart = () => {
      const { app } = setup(before);
      return async () =>
        (await request(app).get('/settings').set('Cookie', before.cookie).expect(200)).text;
    };
    before.fake.setDevices(alice.accountId, [{ ...DOOR, offline: true }, GARAGE]);
    const read = restart();
    expect(await read()).toMatch(/Front Door<\/strong>.*?Offline.*Garage<\/strong>.*?In plan/s);
    const asked = before.fake.calls('GET', '/v1/devices').length;
    await read();
    expect(before.fake.calls('GET', '/v1/devices')).toHaveLength(asked);

    const again = restart();
    before.fake.failNext('GET /v1/devices', 400);
    const text = await again();
    expect(text).toContain('<strong>Garage</strong>');
    expect(text).not.toContain('>Offline<');
  });

  it.each(['/clips', '/activity'])('asks Ring once before %s says a camera is offline', async (path) => {
    const before = await customer([DOOR, { ...GARAGE, offline: true }]);
    const restart = () => {
      const { app } = setup(before);
      return async () =>
        (await request(app).get(path).set('Cookie', before.cookie).expect(200)).text;
    };
    const stillOffline = path === '/clips' ? 'Garage offline · since' : />since \d/;
    const asked = () => before.fake.calls('GET', '/v1/devices').length;
    expect(await before.read(path)).toMatch(stillOffline);

    const unsure = restart();
    before.fake.failNext('GET /v1/devices', 400);
    let calls = asked();
    for (let i = 0; i < 2; i++) {
      const text = await unsure();
      expect(text).toContain('Garage');
      expect(text).not.toMatch(stillOffline);
    }
    expect(asked()).toBe(calls + 1);

    before.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    const read = restart();
    calls = asked();
    for (let i = 0; i < 2; i++) expect(await read()).not.toMatch(stillOffline);
    expect(asked()).toBe(calls + 1);

    await before.signOut();
    const signedOut = restart();
    calls = asked();
    expect(await signedOut()).not.toMatch(stillOffline);
    expect(asked()).toBe(calls);
  });

  async function silentRing(firstCheckWaitMs = 40) {
    const before = await customer([DOOR, { ...GARAGE, offline: true }]);
    let answer = (_ok: boolean) => {};
    const silence = new Promise<boolean>((done) => {
      answer = done;
    });
    let asked = 0;
    const fetch: typeof before.fake.fetch = async (input, init) => {
      asked += 1;
      if (!(await silence)) throw new DOMException('timed out', 'TimeoutError');
      return before.fake.fetch(input, init);
    };
    const { app } = setup({ ...before, fake: { ...before.fake, fetch }, firstCheckWaitMs });
    const read = async (path: string) =>
      (await request(app).get(path).set('Cookie', before.cookie).expect(200)).text;
    return { read, answer: (ok: boolean) => answer(ok), asked: () => asked };
  }

  it('opens pages after a short wait when Ring is silent, and asks it once', async () => {
    const { read, answer, asked } = await silentRing();
    const [clips, activity, settings] = await Promise.all(
      ['/clips', '/activity', '/settings'].map(read),
    );
    expect(clips).toContain('Garage');
    expect(clips).not.toContain('Garage offline · since');
    expect(activity).not.toMatch(/>since \d/);
    expect(settings).toContain('<strong>Garage</strong>');
    expect(settings).not.toContain('>Offline<');
    expect(asked()).toBe(1);

    answer(true);
    await vi.waitFor(async () => expect(await read('/clips')).toContain('Garage offline · since'));
    const after = asked();
    expect(await read('/settings')).toMatch(/Garage<\/strong>.*?Offline/s);
    expect(asked()).toBe(after);
  });

  it('waits once for a silent Ring, not on every page', async () => {
    const { read, answer } = await silentRing(400);
    const timed = async () => {
      const started = performance.now();
      await read('/clips');
      return performance.now() - started;
    };
    expect(await timed()).toBeGreaterThan(350);
    expect(await timed()).toBeLessThan(300);
    answer(false);
  });

  it('keeps a newer answer when the first check fails after it', async () => {
    const before = await customer([DOOR, { ...GARAGE, offline: true }]);
    let fail = () => {};
    let asked = 0;
    const fetch: typeof before.fake.fetch = (input, init) => {
      asked += 1;
      if (asked > 1) return before.fake.fetch(input, init);
      return new Promise((_, reject) => {
        fail = () => reject(new DOMException('timed out', 'TimeoutError'));
      });
    };
    const { app } = setup({ ...before, fake: { ...before.fake, fetch }, firstCheckWaitMs: 40 });
    const read = async (path: string) =>
      (await request(app).get(path).set('Cookie', before.cookie).expect(200)).text;
    expect(await read('/clips')).not.toContain('Garage offline · since');
    expect(await read('/settings?checked=1')).toMatch(/Garage<\/strong>.*?Offline/s);
    fail();
    await new Promise((done) => setTimeout(done, 20));
    expect(await read('/clips')).toContain('Garage offline · since');
  });
});

describe('Ring settings that stop clips', () => {
  const OFF = 'Motion off';

  it('warns only about saved cameras whose motion detection Ring reports as off', async () => {
    const context = await customer(
      [
        { ...DOOR, name: 'Door <b>', motion: 'off' },
        GARAGE,
        { id: 'd3', name: 'Not Paid', motion: 'off' },
        { id: 'd4', name: 'Encrypted', motion: 'off', encrypted: true },
        { id: 'd5', name: 'Two Views', motion: 'off', components: [{ id: '0', name: 'Left' }] },
      ],
      ['d1', 'd2', 'd4', 'd5'],
    );
    const text = await context.read('/ring/linked');
    expect(text).toContain(`${OFF}: Door &#60;b&#62;`);
    const settings = await context.read('/settings');
    expect(settings.split('>Motion off<')).toHaveLength(2);

    // What is wrong, what it costs, and where to change it. Motion Zones are named once.
    expect(text).toContain('No motion clips. Ring app → Device Settings → Motion Settings and Motion Zones.');
    expect(text.split('Motion Zones')).toHaveLength(2);

    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    expect(await context.read('/ring/linked')).not.toContain(OFF);
    expect(await context.read('/settings')).not.toContain(OFF);
  });

  it('names several cameras, and stays silent when Ring did not answer or did not say', async () => {
    const context = await customer([
      { ...DOOR, motion: 'off' },
      { ...GARAGE, motion: 'off' },
    ]);
    expect(await context.read('/ring/linked')).toContain(`${OFF}: Front Door and Garage`);
    context.fake.failNext('GET /v1/devices', 400);
    expect(await context.read('/ring/linked')).not.toContain(OFF);
    context.fake.setDevices(alice.accountId, [{ ...DOOR, missing: ['configurations'] }, GARAGE]);
    expect(await context.read('/ring/linked')).not.toContain(OFF);
  });

  describe('before the first clip', () => {
    const WALK = 'Walk past a camera';
    async function ready(devices: FakeDevice[]) {
      const context = await customer(devices);
      await connectDrive(context, alice.accountId);
      return context;
    }

    it('does not send the customer past a camera that has motion off', async () => {
      const context = await ready([{ ...DOOR, name: 'Door <b>', motion: 'off' }]);
      const clips = await context.read('/clips');
      expect(clips).toContain('Motion off: Door &#60;b&#62;. Turn it on in the Ring app.');
      expect(clips).not.toContain(WALK);
      expect(clips.split(OFF)).toHaveLength(2); // said once
      expect(await context.read('/onboarding')).toContain('Turn motion on in the Ring app');

      context.fake.setDevices(alice.accountId, [DOOR]);
      await context.coverage.sync(alice.accountId);
      expect(await context.read('/clips')).toContain(WALK);
      expect(await context.read('/onboarding')).toContain(WALK);
    });

    it('says so when the only other camera is offline', async () => {
      const context = await ready([{ ...DOOR, motion: 'off' }, { ...GARAGE, offline: true }]);
      const clips = await context.read('/clips');
      expect(clips).toContain('Motion off: Front Door. Turn it on in the Ring app.');
      expect(clips).toContain('Garage offline');
      expect(clips).not.toContain(WALK);
    });

    it('names a camera that works, and the ones that do not', async () => {
      const context = await ready([{ ...DOOR, motion: 'off' }, GARAGE]);
      const clips = await context.read('/clips');
      expect(clips).toContain('Walk past Garage.');
      expect(clips).toContain(`${OFF}: Front Door</span>`);
      expect(await context.read('/onboarding')).toContain('Walk past Garage');
    });

    it('looks at every Ring account that saves', async () => {
      const context = await ready([{ ...DOOR, motion: 'off' }]);
      const second = { accountId: 'account-alice-2', email: alice.email };
      await link(context, second, 'code-2');
      context.fake.setDevices(second.accountId, [{ id: 'd9', name: 'Barn' }]);
      context.fake.setSubscriptions(second.accountId, [{ devices: ['d9'], expiresAt: NOW + 30 * DAY }]);
      await context.maintain();
      await connectDrive(context, second.accountId);
      const clips = await context.read('/clips');
      expect(clips).toContain('Walk past Barn.');
      expect(clips).toContain(`${OFF}: Front Door</span>`);
    });

    it('stays quiet once a clip is saved: motion can be off on purpose', async () => {
      const context = await ready([{ ...DOOR, motion: 'off' }, GARAGE]);
      await context.stores.clips.add({
        id: 'c1', accountId: alice.accountId, deviceId: 'd2', kind: 'motion', eventTime: NOW,
        createdAt: NOW, status: 'saved', attempts: 0,
        saved: { start: NOW, end: NOW + MINUTE, prerollOffset: 0, fileIds: ['f1'] },
      });
      expect(await context.read('/clips')).not.toContain(OFF);
    });
  });

  it('prioritizes Offline chip in Settings when a camera is both offline and motion-off', async () => {
    const context = await customer([{ ...DOOR, motion: 'off', offline: true }]);
    expect(await context.row('/settings', 'Front Door')).toContain('Offline');
  });

  it('keeps missing-clip troubleshooting tucked in Help rather than cluttering Cameras', async () => {
    const context = await customer([DOOR]);
    expect(await context.read('/ring/linked')).not.toContain('Is a clip missing?');
    const help = await context.read('/help');
    expect(help).toContain('Smart Alerts');
    expect(help).toContain('Motion Settings');
  });
});

describe('coming back to a used link', () => {
  const LINKED = '<h1>Already linked</h1>';
  const open = (
    context: ReturnType<typeof setup>,
    params: { nonce: string; time: string },
    cookie = '',
  ) => request(context.app).get('/ring/link').query(params).set('Cookie', cookie);
  const submit = (
    context: ReturnType<typeof setup>,
    params: { nonce: string; time: string },
    cookie = '',
  ) =>
    request(context.app)
      .post('/api/link')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .type('form')
      .send(params);

  it('says so on a reload, a second click and long after', async () => {
    const context = setup();
    const params = linkParams(alice);
    const cookie = cookieOf(await link(context, alice));
    const page = await open(context, params, cookie).expect(200);
    expect(page.text).toContain(LINKED);
    expect(page.text).toContain('href="/ring/linked"');
    // This customer has no plan and no Google Drive yet.
    expect(page.text).toContain('Your cameras page shows whether anything is left to set up.');
    expect(page.text).not.toContain('nothing more to do');
    expect((await submit(context, params, cookie).expect(200)).text).toContain(LINKED);
    vi.setSystemTime(NOW + DAY);
    expect((await open(context, params, cookie).expect(200)).text).toContain(LINKED);
    expect((await submit(context, params, cookie).expect(200)).text).toContain(LINKED);
  });

  it('tells nobody else, and never signs anyone in', async () => {
    const context = setup();
    const params = linkParams(alice);
    await link(context, alice);
    const bobCookie = cookieOf(await link(context, bob, 'code-2'));
    for (const cookie of ['', bobCookie]) {
      expect((await open(context, params, cookie).expect(200)).text).not.toContain(LINKED);
      const res = await submit(context, params, cookie).expect(404);
      expect(res.text).not.toContain(LINKED);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('still finishes a newer link, and one that Ring asks for after signing Everkeep out', async () => {
    const context = setup();
    const old = linkParams(alice);
    const cookie = cookieOf(await link(context, alice));
    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    expect((await open(context, old, cookie)).text).not.toContain(LINKED);

    vi.setSystemTime(NOW + MINUTE);
    const newer = linkParams(alice);
    expect((await open(context, newer, cookie).expect(200)).text).toContain('Finish linking');
    const again = await link(context, alice, 'code-2');
    expect(again.headers.location).toBe('/ring/linked');
    expect((await context.stores.connections.get(alice.accountId))?.status).toBe('active');

    // An active link does not hide a newer one either.
    vi.setSystemTime(NOW + 2 * MINUTE);
    const newest = linkParams(alice);
    expect((await open(context, newest, cookieOf(again)).expect(200)).text).toContain(
      'action="/api/link"',
    );
  });
});
