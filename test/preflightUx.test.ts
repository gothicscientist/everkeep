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
  context.fake.setSubscriptions(alice.accountId, [{ devices: paid, expiresAt: NOW + 30 * DAY }]);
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
  return { ...context, cookie, read, row };
}

describe('camera status', () => {
  it('labels every camera online or offline and explains offline once', async () => {
    const context = await customer([DOOR, { ...GARAGE, offline: true }]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.row(path, 'Front Door'), path).toContain('Online');
      expect(await context.row(path, 'Garage'), path).toContain('Offline now');
      expect((await context.read(path)).split('nothing to save until it reconnects'), path).toHaveLength(2);
    }
    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await context.read(path), path).not.toContain('Offline now');
      expect(await context.read(path), path).not.toContain('until it reconnects');
    }
  });

  it('labels cameras that are not in the plan or are encrypted too', async () => {
    const context = await customer(
      [{ ...DOOR, encrypted: true }, { ...GARAGE, offline: true }],
      ['d1'],
    );
    expect(await context.row('/settings', 'Front Door')).toMatch(/Encrypted .* Online/);
    expect(await context.row('/settings', 'Garage')).toMatch(/Not in your plan .* Offline now/);
  });

  it('claims nothing when Ring did not say, or signed Everkeep out', async () => {
    const context = await customer([{ ...DOOR, missing: ['status'] }, GARAGE]);
    expect(await context.row('/ring/linked', 'Front Door')).not.toMatch(/Online|Offline/);
    expect(await context.row('/settings', 'Front Door')).not.toMatch(/Online|Offline/);
    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    expect(await context.row('/settings', 'Garage')).not.toMatch(/Online|Offline/);
  });

  it('says how to connect a camera when Ring shares none', async () => {
    const context = await customer([]);
    for (const path of ['/ring/linked', '/settings']) {
      const text = await context.read(path);
      expect(text, path).toContain('Ring shared no cameras with Everkeep.');
      expect(text, path).toContain('Open the Ring app, find Everkeep in the Ring Appstore');
      expect(text, path).not.toMatch(/\bPC\b|\bNAS\b/);
    }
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
