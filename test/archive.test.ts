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

/** What the customer reads in the list, without the search form or overflow menu. */
async function shown(context: Context, params: Record<string, string> = {}) {
  const { text } = await get(context, '/clips').query(params).expect(200);
  return [...text.matchAll(/<li class="clip-row"[^>]*>(.*?)<\/li>/g)].map((match) =>
    match[1]!
      .replace(/<details class="clip-more"[^>]*>.*?<\/details>/g, '')
      .replace(/<span class="(tick|sr-only)[^>]*>[^<]*<\/span>/g, '')
      .replace(/<\/p>/g, ' | ')
      .replace(/<[^>]+>/g, '')
      .replaceAll('&nbsp;', ' ')
      .replace(/( \| )+$/, ''),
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
      'Motion · Front Door | 2:00 PM',
      'Offline · Garage | from 1:40 PM to 1:55 PM',
      'Motion · Front Door | 1:30 PM · Not saved: the copy failed',
    ]);
  });

  it('finds one that Ring never announced, and says that the times are not exact', async () => {
    const context = await customer();
    context.fake.setDevices(alice.accountId, [DOOR, { ...GARAGE, offline: true }]);
    later(30 * MINUTE);
    await context.maintain();
    later(30 * MINUTE);
    await context.maintain(); // still offline: nothing new
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:30 PM or earlier']);

    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]);
    later(30 * MINUTE);
    await context.maintain();
    expect(await shown(context)).toEqual([
      'Offline · Garage | from 3:30 PM or earlier to 4:30 PM or earlier',
    ]);
  });

  it('corrects the start when the event arrives after the check', async () => {
    const context = await customer();
    context.fake.setDevices(alice.accountId, [DOOR, { ...GARAGE, offline: true }]);
    later(30 * MINUTE);
    await context.maintain();
    await status(context, 'device_offline', NOW + 10 * MINUTE);
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:10 PM']);
  });

  it('believes an event over a check made moments later', async () => {
    const context = await customer(); // Ring's list still says that it is online
    later(10 * MINUTE);
    await status(context, 'device_offline', Date.now());
    later(MINUTE);
    await context.maintain();
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:10 PM']);
    later(10 * MINUTE);
    await context.maintain();
    expect(await shown(context)).toEqual(['Offline · Garage | from 3:10 PM to 3:21 PM or earlier']);
  });

  it('ends when the camera is removed in Ring, and keeps its name', async () => {
    const context = await customer();
    await status(context, 'device_offline', FROM);
    context.fake.setDevices(alice.accountId, [DOOR]);
    await context.maintain();
    expect(await shown(context)).toEqual(['Offline · Garage | from 1:40 PM to 3:00 PM or earlier']);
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
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:01 PM']);
    expect((await get(context, '/ring/linked')).text).not.toContain('Window');
  });

  it('believes a late event over a check that ran moments after the event happened', async () => {
    const context = await customer(); // Ring's list still says that it is online
    later(10 * MINUTE);
    const happened = Date.now();
    later(MINUTE);
    await context.maintain(); // Lagging check sees online 1 minute after the event.
    await status(context, 'device_offline', happened);
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:10 PM']);
  });

  it('uses a check that ran long before a late event arrived', async () => {
    const context = await customer(); // Ring's list says that it is online
    later(30 * MINUTE);
    await context.maintain();
    later(MINUTE);
    await status(context, 'device_offline', NOW + 10 * MINUTE);
    expect(await shown(context)).toEqual(['Offline · Garage | from 3:10 PM to 3:30 PM or earlier']);
  });

  it('does not end a late gap with a check made a minute after it began', async () => {
    const context = await customer([DOOR]);
    later(30 * MINUTE);
    context.fake.setDevices(alice.accountId, [DOOR, GARAGE]); // first seen online at 3:30
    await context.maintain();
    later(MINUTE);
    await status(context, 'device_offline', NOW + 29 * MINUTE);
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:29 PM']);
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
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:07 PM']);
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
    expect(await shown(context)).toEqual(['Offline · Front Door | since 3:07 PM']);
    expect((await context.stores.cameras.list([alice.accountId])).map((c) => c.deviceId)).toEqual([
      'd1',
    ]);
  });

  it('does not let a wrong clock put a gap in the future', async () => {
    const context = await customer();
    await status(context, 'device_offline', NOW + 90 * MINUTE);
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:00 PM']);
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
    expect(await shown(context)).toEqual(['Offline · Garage | since 3:00 PM']);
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
      (await shown(context, params)).map((line) => /\d{1,2}:\d\d [AP]M/.exec(line)![0]);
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
    expect(text).toMatch(/<div class="num">3<\/div><p class="what">clips saved/);
    expect(text).toContain('>2 past 180d</a>');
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
    expect(seen.filter((line) => line.includes('Offline'))).toHaveLength(1);
  });

  it('leaves out cameras outside the plan unless asked', async () => {
    const context = await customer();
    await addClip(context, { deviceId: 'd2', status: 'not_saved', reason: 'not_subscribed' });
    expect(await shown(context)).toEqual([]);
    expect(await shown(context, { show: 'not_saved' })).toEqual([
      'Motion · Garage | 2:00 PM · Not saved: camera not in your plan',
    ]);
  });

  it('never shows the clips, gaps or cameras of someone else', async () => {
    const context = await customer();
    await addClip(context);
    await status(context, 'device_offline', NOW - MINUTE);
    const response = await link(context, bob, 'code-bob');
    const theirs = { ...context, cookie: response.headers['set-cookie']![0]!.split(';')[0]! };
    const { text } = await get(theirs, '/clips').expect(200);
    expect(text).toContain('data-kept="0"');
    expect(text).not.toContain('clip-list');
    expect(text).not.toContain('Garage');
    await get(theirs, '/clips?camera=d2').expect(400);
    await request(context.app).get('/clips').expect(401);
  });

  it('shows what a search is limited to, and takes one part away with one tap', async () => {
    const context = await customer();
    await addClip(context, { ...inDrive, subType: 'human' });
    const { text } = await get(
      context,
      '/clips?camera=d1&type=human&from=2026-12-24&fromTime=14%3A05&after=9999999999999_z',
    ).expect(200);
    const chips = [...text.matchAll(/class="clip-chip" href="([^"]+)">(.*?)<\/a>/g)].map((match) => [
      match[2]!.replace(/<[^>]+>/g, ''),
      match[1]!.replaceAll('&#38;', '&'),
    ]);
    // Every link starts at the first page again.
    expect(chips).toEqual([
      ['Remove filter: Front Door×', '/clips?type=human&from=2026-12-24&fromTime=14%3A05'],
      ['Remove filter: Person×', '/clips?camera=d1&from=2026-12-24&fromTime=14%3A05'],
      ['Remove filter: From Dec 24, 2026, 2:05 PM×', '/clips?camera=d1&type=human'],
    ]);
    expect(text).toContain('href="/clips">Clear all</a>');
    expect(text).toContain('<span>Edit filters</span>');
    expect(text).not.toContain('data-coverage-key');

    const plain = (await get(context, '/clips')).text;
    expect(plain).not.toContain('clip-chip');
    expect(plain).not.toMatch(/\d results?</);
    expect((await get(context, '/clips?type=human')).text).toContain('>1 result</p>');
  });

  it('says when nothing matches, and never calls that an empty archive', async () => {
    const context = await customer();
    // The top of the page says what comes first. An empty card would only repeat it.
    const empty = (await get(context, '/clips')).text;
    expect(empty).toContain('class="headline"');
    expect(empty).not.toContain('clip-empty');
    await addClip(context, inDrive);
    const none = (await get(context, '/clips?type=ding')).text;
    expect(none).toContain('No clips match this search.');
    expect(none).toContain('<a class="btn soft" href="/clips"><span>Clear search</span></a>');
    expect((await get(context, '/clips?show=offline')).text).toContain(
      'No offline times match this search.',
    );
    expect((await get(context, '/clips?after=1_a')).text).toContain('No earlier clips.');
  });

  it('says today and yesterday, also when the clocks changed in between', async () => {
    vi.setSystemTime(Date.parse('2026-11-02T04:30:00Z')); // 11:30 PM on the 25-hour November 1
    const context = await customer();
    await addClip(context, { eventTime: Date.parse('2026-11-01T04:30:00Z') }); // 12:30 AM that day
    await addClip(context, { eventTime: Date.parse('2026-11-01T03:30:00Z') });
    await addClip(context, { eventTime: Date.parse('2026-10-30T16:00:00Z') });
    const { text } = await get(context, '/clips').expect(200);
    expect([...text.matchAll(/<h2>(.*?)<\/h2>/g)].map((match) => match[1]!.replace(/<[^>]+>/g, ''))).toEqual(
      ['Today Nov 1, 2026', 'Yesterday Oct 31, 2026', 'Oct 30, 2026'],
    );
  });

  it('shows how long a clip is only when there is a video', async () => {
    const context = await customer();
    const video = (seconds: number) => ({
      start: NOW - 60 * MINUTE,
      end: NOW - 60 * MINUTE + seconds * 1000,
      prerollOffset: null,
    });
    await addClip(context, { status: 'saved', saved: { ...video(95), fileIds: ['a', 'b'] }, partial: true });
    await addClip(context, { eventTime: NOW - 61 * MINUTE, recording: { ...video(42), version: '1' } });
    await addClip(context, {
      eventTime: NOW - 62 * MINUTE,
      recording: { ...video(42), version: '1' },
      status: 'not_saved',
      reason: 'failed',
    });
    expect(await shown(context)).toEqual([
      'Motion · Front Door | 2:00 PM · 1m 35s · Partial',
      'Motion · Front Door | 1:59 PM · 42s · Copying',
      'Motion · Front Door | 1:58 PM · Not saved: the copy failed',
    ]);
    const page = (await get(context, '/clips')).text;
    expect(page).toContain('Open part 1');
    expect(page).toContain('Open part 2');
  });

  it('adds a saved clip to an incident from the list, and then links to it', async () => {
    const context = await customer();
    await addClip(context, inDrive);
    await addClip(context, { eventTime: NOW - 61 * MINUTE }); // still copying
    expect((await get(context, '/clips')).text).not.toContain('Add to incident');

    const { incidents } = context.stores;
    for (let index = 1; index <= 4; index++) {
      await incidents.create({
        id: `case-${index}`,
        accountId: alice.accountId,
        title: `<i>Case ${index}`,
        note: '',
        createdAt: NOW + index,
        updatedAt: NOW + index,
      });
    }
    const before = (await get(context, '/clips')).text;
    expect(before.match(/Add to incident/g)).toHaveLength(1);
    expect(before).not.toContain('<i>Case');
    // The three newest, and a way to the rest.
    const offered = [...before.matchAll(/formaction="([^"]+)"/g)].map((match) => match[1]!);
    expect(offered.toSorted()).toEqual([2, 3, 4].map((id) => `/api/incidents/case-${id}/clips`));
    expect(before).toContain('<a href="/incidents">All incidents</a>');

    const clipId = /name="clipId" value="([^"]+)"/.exec(before)![1]!;
    await request(context.app)
      .post('/api/incidents/case-4/clips')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ clipId })
      .expect(303);
    const after = (await get(context, '/clips')).text;
    expect(after).toContain('<a href="/incidents/case-4">In &#60;i&#62;Case 4</a>');
    expect(after).not.toContain('formaction="/api/incidents/case-4/clips"');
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
    expect(text).toContain('1 of 2 in plan');
    expect(text).toContain('Not in plan');
    // The clip from 8 days ago does not count.
    expect(text).toContain('<strong>Garage</strong><div class="cam-online"><span>Online</span></div><div class="sub">1 clip not saved in 7 days</div>');
    expect(text.match(/not saved in 7 days/g)).toHaveLength(1);
    expect(text).toContain('Add cameras in Ring My Apps');
    expect(text).toContain('<li>Go to My Apps, then Everkeep</li>');
    expect(text).toContain('$2.99/camera/mo · Billed by Ring');
    expect(text).not.toContain('Pause TAKE');
  });

  it('explains encryption only when a camera has it, and never sells that camera', async () => {
    const context = await customer([DOOR, YARD]);
    await addClip(context, { deviceId: 'd3', status: 'not_saved', reason: 'not_subscribed' });
    const text = await linked(context);
    expect(text).toContain('Pause TAKE');
    expect(text).not.toContain('not saved in 7 days');
    expect(text).not.toContain('Add cameras in Ring My Apps');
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
    expect(text).toContain('0 of 2 in plan');
    expect(text).toContain('Not a camera');
    expect(text).not.toContain('Add cameras in Ring My Apps');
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
    expect(text).toContain('1 of 2 in plan');
    expect(text).toContain('Not in plan');
  });

  it('counts a paid camera as in the plan although it is encrypted', async () => {
    const context = await customer();
    context.fake.setDevices(alice.accountId, [
      { id: 'd1', name: 'Front Door', encrypted: true },
      { id: 'd2', name: 'Driveway' },
    ]);
    const text = await linked(context);
    expect(text).toContain('Encrypted');
    expect(text).toContain('1 of 2 in plan');
  });

  it('shows what it knew when Ring does not answer', async () => {
    const context = await customer();
    later(60 * MINUTE);
    context.fake.failNext('GET /v1/devices', 400);
    const text = await linked(context);
    expect(text).toContain('Last checked Dec 25, 2026, 3:00 PM.');
    expect(text).toContain('1 of 2 in plan');
  });
});
