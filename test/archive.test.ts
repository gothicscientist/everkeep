import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipRecord } from '../src/store/types.js';
import { timeRanges } from '../src/time.js';
import type { FakeDevice } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const bob = { accountId: 'ava1.ring.account.bob', email: 'bob@example.com' };
/** 3:00 PM in New York, the default time zone. */
const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const DOOR = { id: 'd1', name: 'Front Door' };
const GARAGE = { id: 'd2', name: 'Garage' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

type Context = Awaited<ReturnType<typeof customer>>;

/** Linked a year ago, so that old clips can be theirs. Only the door is in the plan. */
async function customer(devices: FakeDevice[] = [DOOR, GARAGE]) {
  const context = setup({ companion: true });
  const response = await link(context, alice);
  const { connections } = context.stores;
  const connection = (await connections.get(alice.accountId))!;
  const linkedAt = NOW - 365 * DAY;
  await connections.replace({ ...connection, linkedAt, confirmedAt: linkedAt }, connection.version);
  context.fake.setDevices(alice.accountId, devices);
  context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 40 * DAY }]);
  await context.maintain();
  return { ...context, cookie: response.headers['set-cookie']![0]!.split(';')[0]! };
}

const get = (context: Context, path: string) =>
  request(context.app).get(path).set('Cookie', context.cookie);

/** What the customer reads in the list, without the search form. */
async function shown(context: Context, params: Record<string, string> = {}) {
  const { text } = await get(context, '/clips').query(params).expect(200);
  return [...text.matchAll(/<li class="clip-row"[^>]*>(.*?)<\/li>/g)].map((match) =>
    match[1]!.replace(/<span class="tick[^>]*>.<\/span>/g, '').replace(/<[^>]+>/g, ''),
  );
}

let serial = 0;
async function addClip(context: Context, clip: Partial<ClipRecord> = {}) {
  serial += 1;
  await context.stores.clips.add({
    id: `clip-${String(serial).padStart(4, '0')}`,
    accountId: alice.accountId,
    deviceId: 'd1',
    kind: 'motion',
    eventTime: NOW - 60 * MINUTE,
    createdAt: NOW,
    status: 'waiting',
    attempts: 0,
    ...clip,
  });
}

const inDrive = {
  status: 'saved',
  saved: { fileIds: ['file-1'], version: 'v1', savedAt: NOW, bytes: 1 },
} as unknown as Partial<ClipRecord>;

async function status(
  context: Context,
  type: 'device_offline' | 'device_online',
  at: number,
  id = 'd2',
) {
  const body = ringPayload({
    accountId: alice.accountId,
    type,
    attributes: { source: id, source_type: 'devices', timestamp: at },
  });
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
}

describe('offline gaps', () => {
  const FROM = NOW - 80 * MINUTE; // 1:40 PM
  const TO = NOW - 65 * MINUTE; // 1:55 PM

  it('shows them between the clips, whatever order Ring sends', async () => {
    const context = await customer();
    await addClip(context, { eventTime: NOW - 90 * MINUTE, status: 'not_saved', reason: 'failed' });
    await addClip(context, inDrive);
    await status(context, 'device_online', TO);
    await status(context, 'device_offline', FROM);
    await status(context, 'device_offline', FROM); // delivered twice
    await status(context, 'device_offline', FROM + MINUTE); // said twice

    expect(await shown(context)).toEqual([
      '2:00 PM Motion, Front Door. Saved on Google Drive. Open in Google Drive',
      'Garage offline from 1:40 PM to 1:55 PM',
      '1:30 PM Motion, Front Door. Not saved: the copy failed.',
    ]);
  });

  it('finds one that Ring never announced, and says that the times are not exact', async () => {
    const context = await customer();
    context.fake.setDevices(alice.accountId, [DOOR, { ...GARAGE, offline: true }]);
    later(30 * MINUTE);
    await context.maintain();
    later(30 * MINUTE);
    await context.maintain(); // still offline: nothing new
    expect(await shown(context)).toEqual(['Garage offline since 3:30 PM or earlier']);

    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    later(30 * MINUTE);
    await context.maintain();
    expect(await shown(context)).toEqual([
      'Garage offline from 3:30 PM or earlier to 4:30 PM or earlier',
    ]);
  });

  it('corrects the start when the event arrives after the check', async () => {
    const context = await customer();
    context.fake.setDevices(alice.accountId, [DOOR, { ...GARAGE, offline: true }]);
    later(30 * MINUTE);
    await context.maintain();
    await status(context, 'device_offline', NOW + 10 * MINUTE);
    expect(await shown(context)).toEqual(['Garage offline since 3:10 PM']);
  });

  it('believes an event over a check made moments later', async () => {
    const context = await customer(); // Ring's list still says that it is online
    later(10 * MINUTE);
    await status(context, 'device_offline', Date.now());
    later(MINUTE);
    await context.maintain();
    expect(await shown(context)).toEqual(['Garage offline since 3:10 PM']);
    later(10 * MINUTE);
    await context.maintain();
    expect(await shown(context)).toEqual(['Garage offline from 3:10 PM to 3:21 PM or earlier']);
  });

  it('ends when the camera is removed in Ring, and keeps its name', async () => {
    const context = await customer();
    await status(context, 'device_offline', FROM);
    context.fake.setDevices(alice.accountId, [DOOR]);
    await context.maintain();
    expect(await shown(context)).toEqual(['Garage offline from 1:40 PM to 3:00 PM or earlier']);
    expect((await get(context, '/ring/linked')).text).not.toContain('Garage');
  });

  it('ignores sensors, and learns about a new camera from its first event', async () => {
    const context = await customer([DOOR]);
    context.fake.setDevices(alice.accountId, [
      DOOR,
      GARAGE,
      { id: 's1', name: 'Window', sensor: true },
    ]);
    later(MINUTE);
    await status(context, 'device_offline', Date.now(), 's1');
    await status(context, 'device_offline', Date.now());
    expect(await shown(context)).toEqual(['Garage offline since 3:01 PM']);
    expect((await get(context, '/ring/linked')).text).not.toContain('Window');
  });

  it('believes a late event over a check that ran moments after the event happened', async () => {
    const context = await customer(); // Ring's list still says that it is online
    later(10 * MINUTE);
    const happened = Date.now();
    later(MINUTE);
    await context.maintain(); // Lagging check sees online 1 minute after the event.
    await status(context, 'device_offline', happened);
    expect(await shown(context)).toEqual(['Garage offline since 3:10 PM']);
  });

  it('uses a check that ran long before a late event arrived', async () => {
    const context = await customer(); // Ring's list says that it is online
    later(30 * MINUTE);
    await context.maintain();
    later(MINUTE);
    await status(context, 'device_offline', NOW + 10 * MINUTE);
    expect(await shown(context)).toEqual(['Garage offline from 3:10 PM to 3:30 PM or earlier']);
  });

  it('does not end a late gap with a check made a minute after it began', async () => {
    const context = await customer([DOOR]);
    later(30 * MINUTE);
    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]); // first seen online at 3:30
    await context.maintain();
    later(MINUTE);
    await status(context, 'device_offline', NOW + 29 * MINUTE);
    expect(await shown(context)).toEqual(['Garage offline since 3:29 PM']);
  });

  it('keeps an event from after Ring confirmed the link but before we stored it', async () => {
    const context = await customer();
    later(5 * MINUTE);
    const removed = Date.now();
    later(MINUTE);
    const confirmedAt = Date.now();
    later(2 * MINUTE);
    const relinked = await link(context, alice, 'code-2');
    context.cookie = relinked.headers['set-cookie']![0]!.split(';')[0]!;
    const { connections } = context.stores;
    const connection = (await connections.get(alice.accountId))!;
    await connections.replace({ ...connection, confirmedAt }, connection.version);
    later(MINUTE);
    await context.maintain();
    await status(context, 'device_offline', confirmedAt + MINUTE);
    const body = ringPayload({
      accountId: alice.accountId,
      type: 'app_integration_removed',
      attributes: { timestamp: removed },
    });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    expect(await shown(context)).toEqual(['Garage offline since 3:07 PM']);
  });

  it('keeps nothing from before the current link', async () => {
    const context = await customer();
    await status(context, 'device_offline', FROM);
    later(5 * MINUTE);
    const removed = Date.now();
    later(MINUTE);
    const relinked = await link(context, alice, 'code-2');
    context.cookie = relinked.headers['set-cookie']![0]!.split(';')[0]!;
    later(MINUTE);
    // Garage was removed at Ring before relink; Front Door stays and goes offline under link 2.
    context.fake.setDevices(alice.accountId, [DOOR]);
    await context.maintain();
    await status(context, 'device_offline', Date.now(), 'd1');
    const body = ringPayload({
      accountId: alice.accountId,
      type: 'app_integration_removed',
      attributes: { timestamp: removed },
    });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    await status(context, 'device_offline', removed - MINUTE); // late, from the old link
    await context.maintain();
    expect(await shown(context)).toEqual(['Front Door offline since 3:07 PM']);
    expect((await context.stores.cameras.list([alice.accountId])).map((c) => c.deviceId)).toEqual([
      'd1',
    ]);
  });

  it('does not let a wrong clock put a gap in the future', async () => {
    const context = await customer();
    await status(context, 'device_offline', NOW + 90 * MINUTE);
    expect(await shown(context)).toEqual(['Garage offline since 3:00 PM']);
  });
});

describe('slow answers from Ring about the cameras', () => {
  const garage = { accountId: alice.accountId, deviceId: 'd2', name: 'Garage', isCamera: true };
  const names = async ({ stores }: Context) =>
    (await stores.cameras.list([alice.accountId])).map(({ name, removedAt }) =>
      removedAt ? `${name} (removed)` : name,
    );

  it('keeps the newer answer', async () => {
    const context = await customer();
    await context.stores.cameras.put({ ...garage, name: 'Old name', checkedAt: NOW - 1 });
    expect(await names(context)).toEqual(['Front Door', 'Garage']);
  });

  it('keeps no answer from before the current link', async () => {
    const context = await customer([DOOR]);
    await context.stores.cameras.put({ ...garage, checkedAt: NOW - 366 * DAY });
    expect(await names(context)).toEqual(['Front Door']);
  });

  it('does not remove a camera that was added while we asked', async () => {
    const context = await customer([DOOR]);
    const { cameras } = context.stores;
    const put = cameras.put.bind(cameras);
    later(MINUTE);
    vi.spyOn(cameras, 'put').mockImplementationOnce(async (record) => {
      await put(record);
      await put({ ...garage, checkedAt: record.checkedAt + 1 });
      const at = record.checkedAt - 1;
      await cameras.observe({ ...garage, at, state: 'offline', source: 'event' });
    });
    await context.maintain();
    expect(await names(context)).toEqual(['Front Door', 'Garage']);
    expect(await shown(context)).toEqual(['Garage offline since 3:00 PM']);
  });
});

describe('searching the archive', () => {
  it('filters by camera, event and where the clip is', async () => {
    const context = await customer();
    await addClip(context, { ...inDrive, subType: 'human', eventTime: NOW - MINUTE });
    await addClip(context, { kind: 'ding', eventTime: NOW - 2 * MINUTE });
    await addClip(context, { deviceId: 'd2', subType: 'vehicle', eventTime: NOW - 3 * MINUTE });
    await addClip(context, {
      deviceId: 'd2',
      status: 'not_saved',
      reason: 'encrypted',
      eventTime: NOW - 4 * MINUTE,
    });
    await addClip(context, { status: 'saved', eventTime: NOW - 5 * MINUTE });
    await context.stores.companions.putCopy({
      clipId: `clip-${String(serial).padStart(4, '0')}`,
      companionId: 'pc',
      accountId: alice.accountId,
      version: 'v1',
      status: 'saved',
      at: NOW,
    } as Parameters<typeof context.stores.companions.putCopy>[0]);
    await status(context, 'device_offline', NOW - 6 * MINUTE);

    const times = async (params: Record<string, string>) =>
      (await shown(context, params)).map((line) => /\d:\d\d/.exec(line)![0]);
    expect(await times({})).toEqual(['2:59', '2:58', '2:57', '2:56', '2:55', '2:54']);
    expect(await times({ camera: 'd2' })).toEqual(['2:57', '2:56', '2:54']);
    expect(await times({ type: 'human' })).toEqual(['2:59']);
    expect(await times({ type: 'ding' })).toEqual(['2:58']);
    expect(await times({ type: 'motion' })).toEqual(['2:59', '2:57', '2:56', '2:55']);
    expect(await times({ show: 'kept' })).toEqual(['2:59', '2:55']);
    expect(await times({ show: 'drive' })).toEqual(['2:59']);
    expect(await times({ show: 'pc' })).toEqual(['2:55']);
    expect(await times({ show: 'copying' })).toEqual(['2:58', '2:57']);
    expect(await times({ show: 'not_saved' })).toEqual(['2:56']);
    expect(await times({ show: 'offline' })).toEqual(['2:54']);
    expect(await times({ camera: 'd1', type: 'vehicle' })).toEqual([]);
  });

  it('reads dates and times in the time zone of the customer', async () => {
    const context = await customer();
    const userId = (await context.stores.connections.get(alice.accountId))!.userId;
    await context.stores.users.setTimeZone(userId, 'America/Los_Angeles');
    // 11:30 PM on December 23 and 12:30 AM on December 24, there.
    await addClip(context, { eventTime: Date.parse('2026-12-24T07:30:00Z') });
    await addClip(context, { eventTime: Date.parse('2026-12-24T08:30:00Z') });
    const lines = async (params: Record<string, string>) =>
      (await shown(context, params)).map((line) => line.split(' Motion')[0]);
    expect(await lines({ from: '2026-12-24', to: '2026-12-24' })).toEqual(['12:30 AM']);
    expect(await lines({ to: '2026-12-23' })).toEqual(['11:30 PM']);
    expect(
      await lines({ from: '2026-12-23', fromTime: '23:31', to: '2026-12-24', toTime: '00:30' }),
    ).toEqual(['12:30 AM']);
    expect((await get(context, '/clips')).text).toContain('<h2>Dec 23, 2026</h2>');
  });

  it('includes a gap that began before the time asked for', async () => {
    const context = await customer();
    await status(context, 'device_offline', NOW - 3 * DAY);
    await status(context, 'device_online', NOW - DAY);
    expect(await shown(context, { from: '2026-12-23', to: '2026-12-23' })).toHaveLength(1);
    expect(await shown(context, { from: '2026-12-25' })).toEqual([]);
    expect(await shown(context, { to: '2026-12-21' })).toEqual([]);
  });

  it('shows only kept clips under "past 180 days", even with another filter', async () => {
    const context = await customer();
    await addClip(context, { ...inDrive, eventTime: NOW - 180 * DAY - 1 });
    await addClip(context, { ...inDrive, eventTime: NOW - 180 * DAY });
    await addClip(context, { status: 'not_saved', reason: 'failed', eventTime: NOW - 200 * DAY });
    await addClip(context, { status: 'waiting', eventTime: NOW - 201 * DAY });
    await addClip(context, { status: 'saved', eventTime: NOW - 202 * DAY });
    await context.stores.companions.putCopy({
      clipId: `clip-${String(serial).padStart(4, '0')}`,
      companionId: 'pc',
      accountId: alice.accountId,
      version: 'v1',
      status: 'saved',
      at: NOW,
    } as Parameters<typeof context.stores.companions.putCopy>[0]);
    await status(context, 'device_offline', NOW - 205 * DAY);
    const { text } = await get(context, '/clips?view=older');
    expect(text).toMatch(/<div class="num">3<\/div>\s*<p class="what">clips kept\./);
    expect(text).toContain('>2 past 180 days</a>');
    expect(await shown(context, { view: 'older' })).toHaveLength(2);
    expect(await shown(context, { view: 'older', show: 'drive' })).toHaveLength(1);
    expect(await shown(context, { view: 'older', show: 'pc' })).toHaveLength(1);
    expect(await shown(context, { view: 'older', show: 'not_saved' })).toEqual([]);
    expect(await shown(context, { view: 'older', show: 'copying' })).toEqual([]);
    expect(await shown(context, { view: 'older', show: 'offline' })).toEqual([]);
  });

  it('pages through everything once, also when times are equal', async () => {
    const context = await customer();
    for (let index = 0; index < 120; index++) {
      await addClip(context, { eventTime: NOW - Math.floor(index / 7) * MINUTE });
    }
    await status(context, 'device_offline', NOW - 3 * MINUTE);
    const seen: string[] = [];
    let path: string | undefined = '/clips?from=2026-12-24&to=2026-12-25';
    let pages = 0;
    while (path) {
      const { text }: request.Response = await get(context, path).expect(200);
      seen.push(...[...text.matchAll(/<li class="clip-row"[^>]*>(.*?)<\/li>/g)].map((match) => match[1]!));
      path = /href="([^"]+)">Earlier/.exec(text)?.[1]?.replaceAll('&#38;', '&');
      pages += 1;
    }
    expect(pages).toBe(3);
    expect(seen).toHaveLength(121);
    expect(seen.filter((line) => line.includes('offline'))).toHaveLength(1);
  });

  it('leaves out cameras outside the plan unless asked', async () => {
    const context = await customer();
    await addClip(context, { deviceId: 'd2', status: 'not_saved', reason: 'not_subscribed' });
    expect(await shown(context)).toEqual([]);
    expect(await shown(context, { show: 'not_saved' })).toEqual([
      '2:00 PM Motion, Garage. Not saved: camera not in your plan.',
    ]);
  });

  it('never shows the clips, gaps or cameras of someone else', async () => {
    const context = await customer();
    await addClip(context);
    await status(context, 'device_offline', NOW - MINUTE);
    const response = await link(context, bob, 'code-bob');
    const theirs = { ...context, cookie: response.headers['set-cookie']![0]!.split(';')[0]! };
    const { text } = await get(theirs, '/clips').expect(200);
    expect(text).toContain('No clips yet');
    expect(text).not.toContain('Garage');
    await get(theirs, '/clips?camera=d2').expect(400);
    await request(context.app).get('/clips').expect(401);
  });

  it('refuses a search it does not understand, and escapes names', async () => {
    const context = await customer([{ id: 'd1', name: '<b>Door</b>' }]);
    for (const query of [
      'camera=x',
      'type=constructor',
      'show=all',
      'from=2026-02-30',
      'from=soon',
      'toTime=10:00',
      'view=new',
      'after=1',
    ]) {
      await get(context, `/clips?${query}`).expect(400);
    }
    await addClip(context);
    const { text } = await get(context, '/clips').expect(200);
    expect(text).toContain('&#60;b&#62;Door&#60;/b&#62;');
    expect(text).not.toContain('<b>Door');
    expect(text).not.toContain(alice.accountId);
  });

  it('handles the days when clocks change', async () => {
    const zone = 'America/New_York';
    const span = (date: string) => {
      const [only] = timeRanges({ from: date, to: date }, zone)!;
      return (only!.before - only!.from) / 3_600_000;
    };
    expect(span('2026-12-25')).toBe(24);
    expect(span('2026-03-08')).toBe(23);
    expect(span('2026-11-01')).toBe(25);
    // 2:30 AM does not exist on spring-forward day.
    expect(timeRanges({ from: '2026-03-08', fromTime: '02:30' }, zone)).toBeUndefined();
    // 1:30 AM happens twice on fall-back night: return the two exact minutes, not the hour between.
    expect(
      timeRanges({ from: '2026-11-01', fromTime: '01:30', to: '2026-11-01', toTime: '01:30' }, zone)!.map(
        ({ from, before }) => [new Date(from).toISOString(), new Date(before).toISOString()],
      ),
    ).toEqual([
      ['2026-11-01T05:30:00.000Z', '2026-11-01T05:31:00.000Z'],
      ['2026-11-01T06:30:00.000Z', '2026-11-01T06:31:00.000Z'],
    ]);

    const context = await customer();
    await get(context, '/clips?from=2026-03-08&fromTime=02:30').expect(400);
    await addClip(context, { ...inDrive, eventTime: Date.parse('2026-11-01T05:30:10Z') }); // 1:30 EDT
    await addClip(context, { ...inDrive, eventTime: Date.parse('2026-11-01T05:45:00Z') }); // 1:45 EDT
    await addClip(context, { ...inDrive, eventTime: Date.parse('2026-11-01T06:15:00Z') }); // 1:15 EST
    await addClip(context, { ...inDrive, eventTime: Date.parse('2026-11-01T06:30:20Z') }); // 1:30 EST
    expect(
      await shown(context, {
        from: '2026-11-01',
        fromTime: '01:30',
        to: '2026-11-01',
        toTime: '01:30',
      }),
    ).toHaveLength(2);
  });
});

describe('camera coverage', () => {
  const YARD = { id: 'd3', name: 'Yard', encrypted: true };
  const linked = async (context: Context) => (await get(context, '/ring/linked').expect(200)).text;
  const check = (context: Context, deviceId: string, origin = ORIGIN) =>
    request(context.app)
      .post('/api/cameras/check')
      .set('Cookie', context.cookie)
      .set('Origin', origin)
      .type('form')
      .send({ accountId: alice.accountId, deviceId });

  it('counts covered cameras and shows what an uncovered one missed', async () => {
    const context = await customer();
    await addClip(context, { deviceId: 'd2', status: 'not_saved', reason: 'not_subscribed' });
    await addClip(context, {
      deviceId: 'd2',
      status: 'not_saved',
      reason: 'not_subscribed',
      eventTime: NOW - 8 * DAY,
    });
    const text = await linked(context);
    expect(text).toContain('1 of 2 cameras covered.');
    expect(text).toContain('1 event was not saved in the past 7 days.');
    expect(text).toContain('To add a camera, open Ring My Apps');
    expect(text).not.toContain('Pause TAKE');
  });

  it('explains encryption only when a camera has it, and never sells that camera', async () => {
    const context = await customer([DOOR, YARD]);
    const text = await linked(context);
    expect(text).toContain('Pause TAKE');
    expect(text).not.toContain('To add a camera');
  });

  it('checks a camera again right after the customer changed it', async () => {
    const context = await customer([{ ...DOOR, encrypted: true }, YARD]);
    expect((await check(context, 'd1').expect(200)).text).toContain(
      'Front Door is still encrypted',
    );

    context.fake.setDevices(alice.accountId, [DOOR, { ...YARD, encrypted: false }]);
    expect((await check(context, 'd1').expect(200)).text).toContain('New clips will be saved.');
    expect((await check(context, 'd3').expect(200)).text).toContain(
      'not in your Everkeep plan yet',
    );
    const [door] = await context.stores.cameras.list([alice.accountId]);
    expect(door?.encrypted).toBe(false);
  });

  it('checks only the cameras of this customer, from our own page', async () => {
    const context = await customer();
    await check(context, 'd1', 'https://evil.test').expect(403);
    await check(context, 'nope').expect(400);
    await request(context.app).post('/api/cameras/check').set('Origin', ORIGIN).expect(403);
    context.fake.failNext('GET /v1/devices/d1/configurations', 400);
    await check(context, 'd1').expect(502);
  });

  it('never upsells unknown-encryption or unknown-type devices, and counts confirmed coverage only', async () => {
    const context = await customer([
      { ...DOOR, missing: ['configurations'] },
      { ...GARAGE, missing: ['configurations'] },
      { id: 'u1', name: 'Maybe Sensor', missing: ['capabilities'] },
    ]);
    const text = await linked(context);
    expect(text).toContain('0 of 2 cameras covered.');
    expect(text).toContain('Ring did not say whether this is a camera.');
    expect(text).not.toContain('To add a camera');
    expect((await check(context, 'd2').expect(200)).text).toContain(
      'Ring did not say whether Garage is encrypted',
    );
    expect((await check(context, 'u1').expect(200)).text).toContain(
      'Ring did not say whether it is a camera.',
    );
  });

  it('records unpaid missed events before a destination is connected, and counts dual-lens once', async () => {
    const context = await customer([
      DOOR,
      {
        ...GARAGE,
        components: [
          { id: 'main', name: 'Main' },
          { id: 'package', name: 'Package' },
        ],
      },
    ]);
    const dual = ringPayload({
      accountId: alice.accountId,
      type: 'motion_detected',
      attributes: {
        source: 'd2',
        sub_type: 'human',
        timestamp: NOW - 5 * MINUTE,
        component_ids: ['main', 'package'],
      },
    });
    const paid = ringPayload({
      accountId: alice.accountId,
      type: 'motion_detected',
      attributes: { source: 'd1', sub_type: 'human', timestamp: NOW - 4 * MINUTE },
    });
    await deliver(context.app, dual).expect(200);
    await deliver(context.app, paid).expect(200);
    await context.queue.idle();
    await context.backup.runDue();

    const clips = await context.stores.clips.listByAccount(alice.accountId);
    expect(clips.filter((c) => c.deviceId === 'd2').map((c) => c.reason)).toEqual([
      'not_subscribed',
      'not_subscribed',
    ]);
    expect(clips.filter((c) => c.deviceId === 'd1').map((c) => c.reason)).toEqual([
      'no_destination',
    ]);
    const text = await linked(context);
    expect(text).toContain('1 event was not saved in the past 7 days.');
  });

  it('shows what it knew when Ring does not answer', async () => {
    const context = await customer();
    later(60 * MINUTE);
    context.fake.failNext('GET /v1/devices', 400);
    const text = await linked(context);
    expect(text).toContain('Ring is not answering. This is from Dec 25, 2026, 3:00 PM.');
    expect(text).toContain('1 of 2 cameras covered.');
  });
});
