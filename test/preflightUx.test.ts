/** Ring's preflight checks on what customers see: camera status, empty states, guidance, linking. */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeDevice } from './helpers/fakeRing.js';
import { link, linkParams, ORIGIN, setup } from './helpers/setup.js';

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

describe('camera status', () => {
  it('labels every camera online or offline and explains offline once', async () => {
    const context = await customer([DOOR, { ...GARAGE, offline: true }]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Front Door'), path).toContain('Online');
      expect(await context.row(path, 'Garage'), path).toContain('Offline now');
      expect((await context.read(path)).split('An offline camera sends'), path).toHaveLength(2);
    }
    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.read(path), path).not.toContain('Offline now');
      expect(await context.read(path), path).not.toContain('An offline camera sends');
    }
  });

  it('labels cameras that are not in the plan or are encrypted too', async () => {
    const context = await customer(
      [{ ...DOOR, encrypted: true }, { ...GARAGE, offline: true }],
      ['d1'],
    );
    expect(await context.row('/settings', 'Front Door')).toMatch(/Not saving · Video encryption is on · Online/);
    expect(await context.row('/settings', 'Garage')).toMatch(/Not saving · Not in your plan · Offline now/);
  });

  it('claims nothing when Ring did not say, or signed Everkeep out', async () => {
    const context = await customer([
      { ...DOOR, missing: ['status'] },
      GARAGE,
      { id: 'd3', name: 'Shed', offline: true },
    ]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Front Door'), path).not.toMatch(/Online|Offline/);
      expect(await context.row(path, 'Garage'), path).toContain('Online');
    }
    await context.signOut();
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Garage'), path).not.toMatch(/Online|Offline/);
      expect(await context.row(path, 'Shed'), path).not.toMatch(/Online|Offline/);
      expect(await context.read(path), path).not.toContain('An offline camera sends');
    }
  });

  it('promises no saving after a reconnect, which an unpaid or encrypted camera would not get', async () => {
    const context = await customer(
      [
        { ...DOOR, offline: true },
        { ...GARAGE, offline: true, encrypted: true },
      ],
      ['d2'],
    );
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('Everkeep gets no new clips from it. Check its power and Wi-Fi.');
      expect(text, path).not.toContain('reconnects');
    }
  });

  it('says how to connect a camera when Ring shares none', async () => {
    const context = await customer([]);
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('Ring shared no cameras with Everkeep.');
      expect(text, path).toContain('Open the Ring app, find Everkeep in the Ring Appstore');
      expect(text, path).not.toMatch(/\bPC\b|\bNAS\b/);
      expect(text, path).toContain(`<a href="${path}?checked=1">Check again</a>`);
    }
    // The link asks Ring again, so a camera shared meanwhile appears.
    context.fake.setDevices(alice.accountId, [DOOR]);
    expect(await context.row('/settings?checked=1', 'Front Door')).toContain(
      'Not saving · Google Drive is not connected · Online',
    );
  });

  it('gives the Ring Appstore steps once when there is no plan either', async () => {
    const context = await customer([], []);
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('<p>Ring shared no cameras with Everkeep.</p>');
      expect(text, path).toContain('Ring does not share cameras with end-to-end encryption.');
      expect(text.split('Find Everkeep in the Ring Appstore'), path).toHaveLength(2);
      expect(text.split('Check my plan'), path).toHaveLength(2);
      expect(text, path).not.toContain('Check again');
    }
  });

  it('does not blame Ring for sharing no cameras when it was not asked or did not answer', async () => {
    const context = await customer([]);
    context.fake.failNext('GET /v1/devices', 400);
    expect(await context.read('/settings?checked=1')).not.toContain('Ring shared no cameras');
    await context.signOut();
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).not.toContain('Ring shared no cameras');
      expect(text, path).toContain('can be checked after Ring is linked again');
    }
  });
});

describe('when Ring does not answer', () => {
  const DEVICES = 'GET /v1/devices';
  const SUBSCRIPTIONS = 'GET /v1/accounts/me/subscriptions';
  const STALE = 'Ring did not answer the last time we asked';

  it('never says Ring shared no cameras when the camera list was never read', async () => {
    const context = setup();
    const cookie = cookieOf(await link(context, alice));
    const read = async (path: string) =>
      (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
    context.fake.setDevices(alice.accountId, [DOOR]);
    context.fake.setSubscriptions(alice.accountId, [
      { devices: ['d1'], expiresAt: NOW + 30 * DAY },
    ]);
    // The plan is known, so Settings would not need to ask Ring for that.
    await context.billing.reconcile(alice.accountId);
    expect(await context.stores.cameras.list([alice.accountId])).toEqual([]);

    for (const path of ['/settings', '/settings?checked=1', '/ring/linked']) {
      context.fake.failNext(DEVICES, 400);
      const text = await read(path);
      expect(text, path).not.toContain('Ring shared no cameras');
      expect(text, path).toContain('We could not read your cameras from Ring.');
    }
    // Ring answers again: a plain visit to Settings finds the camera.
    const text = await read('/settings');
    expect(text).toContain('<strong>Front Door</strong>');
    expect(text).not.toContain('Ring shared no cameras');
  });

  it('asks Ring before Settings says that none are shared any more', async () => {
    const context = await customer([DOOR]);
    context.fake.setDevices(alice.accountId, []);
    await context.maintain();
    context.fake.failNext(DEVICES, 400);
    expect(await context.read('/settings')).not.toContain('Ring shared no cameras');
    expect(await context.read('/settings')).toContain('Ring shared no cameras');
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
        expect(text, label).not.toMatch(/Online|Offline now|An offline camera sends/);
        expect(text, label).not.toContain('Motion detection is off');
        expect(text, label).toMatch(/Ring is not answering\. This is from|Ring did not answer the last/);
      }
    }
  });

  it('remembers a failed check on a page that does not ask, until Ring answers', async () => {
    const context = await customer([DOOR, { ...GARAGE, offline: true }]);
    expect(await context.read('/settings')).not.toContain(STALE);
    // The scheduled check fails too, with no customer looking.
    for (const check of [() => context.read('/ring/linked'), () => context.maintain()]) {
      context.fake.failNext(DEVICES, 400);
      await check();
      const text = await context.read('/settings');
      expect(text).toContain(STALE);
      expect(text).not.toMatch(/Online|Offline now|An offline camera sends/);

      await context.maintain();
      expect(await context.row('/settings', 'Front Door')).toContain('Online');
      expect(await context.row('/settings', 'Garage')).toContain('Offline now');
      expect(await context.read('/settings')).not.toContain(STALE);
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
    expect(await read()).toMatch(/Front Door<\/strong>.*?Offline now.*Garage<\/strong>.*?Online/s);
    const asked = before.fake.calls('GET', '/v1/devices').length;
    await read();
    expect(before.fake.calls('GET', '/v1/devices')).toHaveLength(asked);

    const again = restart();
    before.fake.failNext('GET /v1/devices', 400);
    const text = await again();
    expect(text).toContain('<strong>Garage</strong>');
    expect(text).not.toMatch(/Online|Offline now/);
  });

  it.each(['/clips', '/activity'])('asks Ring once before %s says a camera is offline', async (path) => {
    const before = await customer([DOOR, { ...GARAGE, offline: true }]);
    const restart = () => {
      const { app } = setup(before);
      return async () =>
        (await request(app).get(path).set('Cookie', before.cookie).expect(200)).text;
    };
    const stillOffline = path === '/clips' ? 'Garage is offline since' : />since \d/;
    const asked = () => before.fake.calls('GET', '/v1/devices').length;
    expect(await before.read(path)).toMatch(stillOffline);

    // Ring does not answer: what it said before is told as the past, and polls do not ask again.
    const unsure = restart();
    before.fake.failNext('GET /v1/devices', 400);
    let calls = asked();
    for (let i = 0; i < 2; i++) {
      const text = await unsure();
      expect(text).toContain('Garage');
      expect(text).not.toMatch(stillOffline);
    }
    expect(asked()).toBe(calls + 1);

    // Back online while Everkeep was restarting, and Ring's message about it was missed.
    before.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    const read = restart();
    calls = asked();
    for (let i = 0; i < 2; i++) expect(await read()).not.toMatch(stillOffline);
    expect(asked()).toBe(calls + 1);

    // Signed out: Ring would refuse, so it is not asked.
    await before.signOut();
    const signedOut = restart();
    calls = asked();
    expect(await signedOut()).not.toMatch(stillOffline);
    expect(asked()).toBe(calls);
  });

  /** A restart while Ring takes requests and says nothing, until `answer` is called. */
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
    expect(clips).not.toContain('Garage is offline since');
    expect(activity).not.toMatch(/>since \d/);
    expect(settings).toContain('Ring did not answer the last time we asked');
    expect(settings).toContain('<strong>Garage</strong>');
    expect(settings).not.toMatch(/Online|Offline now/);
    // Opened again while the check goes on: still unsure, and no second question.
    expect(await read('/settings')).toContain('Ring did not answer the last time we asked');
    expect(asked()).toBe(1);

    answer(true);
    await vi.waitFor(async () => expect(await read('/clips')).toContain('Garage is offline since'));
    const after = asked();
    expect(await read('/settings')).toMatch(/Garage<\/strong>.*?Offline now/s);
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
    expect(await read('/clips')).not.toContain('Garage is offline since');
    // The customer asks for a check, and this time Ring answers.
    expect(await read('/settings?checked=1')).toMatch(/Garage<\/strong>.*?Offline now/s);
    fail();
    await new Promise((done) => setTimeout(done, 20));
    expect(await read('/clips')).toContain('Garage is offline since');
  });
});

describe('Ring settings that stop clips', () => {
  const OFF = 'Motion detection is off';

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
    expect(text).toContain(`${OFF}: Door &#60;b&#62;</strong>`);
    expect(text).toContain('Motion Settings');
    const settings = await context.read('/settings');
    expect(settings.split(OFF)).toHaveLength(2);

    // Turned on again in the Ring app: the next look at the page clears it.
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

  it('says in Settings that motion is off for a camera that is offline too', async () => {
    const context = await customer([{ ...DOOR, motion: 'off', offline: true }]);
    expect(await context.row('/settings', 'Front Door')).toMatch(
      /Google Drive is not connected · Motion detection is off in Ring · Offline now/,
    );
  });

  it('blames Ring settings for a missing clip only with a plan and Ring signed in', async () => {
    const unpaid = await customer([DOOR], []);
    expect(await unpaid.read('/ring/linked')).not.toContain('Is a clip missing?');
    const context = await customer([DOOR]);
    expect(await context.read('/ring/linked')).toContain('Is a clip missing?');
    await context.signOut();
    expect(await context.read('/ring/linked')).not.toContain('Is a clip missing?');
  });

  it('explains Smart Alerts and Motion Zones where a customer looks for a missing clip', async () => {
    const context = await customer([DOOR]);
    for (const path of ['/ring/linked', '/help']) {
      const text = await context.read(path);
      expect(text, path).toContain('Smart Alerts');
      expect(text, path).toContain('Motion Zones');
      expect(text, path).toContain('In the Ring app');
    }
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
