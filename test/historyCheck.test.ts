import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHistoryCheck } from '../src/backup/historyCheck.js';
import { silentLogger } from '../src/log.js';
import { RingApiError } from '../src/ring/http.js';
import type { ClipRecord } from '../src/store/types.js';
import { createFakeRing, type FakeEvent } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const account = { accountId: 'ava1.ring.account.history', email: 'customer@example.com' };
const LINKED = Date.parse('2026-12-01T12:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const HISTORY = '/v1/history/devices/d1/events';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(LINKED);
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const event = (id: string, start: number, more: Partial<FakeEvent> = {}): FakeEvent => ({
  id,
  type: 'motion',
  start,
  end: start + 20 * SECOND,
  preroll: 0,
  ...more,
});

const plan = [{ devices: ['d1'], expiresAt: LINKED + 400 * DAY }];

async function linked({
  drive = true,
  paid = true,
  companion = false,
  fake = createFakeRing(),
}: {
  drive?: boolean;
  paid?: boolean;
  companion?: boolean;
  fake?: ReturnType<typeof createFakeRing>;
} = {}) {
  const context = setup({ fake, companion });
  const response = await link(context, account);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door' }]);
  context.fake.setSubscriptions(account.accountId, paid ? plan : []);
  const all = { ...context, cookie };
  if (drive) await connectDrive(all);
  return all;
}

type Context = Awaited<ReturnType<typeof linked>>;

async function connectDrive(context: Context) {
  const started = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: account.accountId, timeZone: 'America/Chicago' })
    .expect(303);
  const state = new URL(started.headers.location!).searchParams.get('state')!;
  context.google.addCode('google-code');
  await request(context.app)
    .get('/api/drive/callback')
    .query({ state, code: 'google-code' })
    .set('Cookie', context.cookie)
    .expect(303);
}

const disconnectDrive = (context: Context) =>
  request(context.app)
    .post('/api/drive/disconnect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: account.accountId })
    .expect(200);

async function motion(context: Context, timestamp: number) {
  const body = ringPayload({
    accountId: account.accountId,
    type: 'motion_detected',
    attributes: { source: 'd1', timestamp, sub_type: 'human' },
  });
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
}

const records = (context: Context) => context.stores.clips.listByAccount(account.accountId);
const ids = async (context: Context) => (await records(context)).map((clip) => clip.eventId);
const reads = (context: Context) => context.fake.calls('GET', HISTORY).length;
const position = (context: Context) => context.stores.historyPositions.get(account.accountId, 'd1');

/** The same check with small limits. */
const limited = (context: Context, limits: { maxPages?: number; maxWaiting?: number }) =>
  createHistoryCheck({
    ...context,
    destination: { ready: async () => true } as never,
    isCurrent: () => true,
    logger: silentLogger,
    ...limits,
  });

/** A clip as the worker leaves it when it gives up. */
const gap = (eventTime: number, more: Partial<ClipRecord> = {}): ClipRecord => ({
  id: `gap-${eventTime}`,
  accountId: account.accountId,
  deviceId: 'd1',
  deviceName: 'Front Door',
  kind: 'motion',
  eventTime,
  createdAt: eventTime,
  status: 'not_saved',
  reason: 'no_destination',
  attempts: 0,
  ...more,
});

describe('check for missed clips', () => {
  it('saves motion and doorbell clips whose webhook never came, once', async () => {
    const context = await linked();
    context.fake.setEvents('d1', [
      event('ding', LINKED + 3 * HOUR, { type: 'ding' }),
      event('motion', LINKED + 2 * HOUR),
      event('before-linking', LINKED - HOUR),
    ]);
    later(6 * HOUR);
    await context.maintain();
    expect(await records(context)).toMatchObject([
      { eventId: 'ding', kind: 'ding', status: 'waiting' },
      { eventId: 'motion', kind: 'motion', status: 'waiting' },
    ]);
    const before = reads(context);
    await context.backup.runDue();
    await context.backup.runDue();
    expect(reads(context)).toBe(before); // the event is known already
    expect(context.google.videos()).toHaveLength(2);

    later(6 * HOUR);
    await context.maintain();
    await context.backup.runDue();
    expect(reads(context)).toBe(before + 1);
    expect(context.google.videos()).toHaveLength(2);
    expect((await records(context)).map((clip) => clip.status)).toEqual(['saved', 'saved']);
  });

  it('leaves alone what a webhook announced, before and after', async () => {
    const context = await linked();
    const first = event('first', LINKED + HOUR);
    const second = event('second', LINKED + 2 * HOUR);
    context.fake.setEvents('d1', [second, first]);
    vi.setSystemTime(first.end);
    await motion(context, first.start + 5 * SECOND); // queued, not looked up yet
    later(3 * HOUR);
    await context.maintain();
    expect(await ids(context)).toEqual(['second', undefined]);

    await motion(context, second.start + 5 * SECOND); // Ring repeats a webhook late
    await context.backup.runDue();
    await context.backup.runDue();
    expect(await ids(context)).toEqual(['second', 'first']);
    expect(context.google.videos()).toHaveLength(2);
  });

  it('waits until a recording is over, and comes back for it', async () => {
    const context = await linked();
    const running = event('long', LINKED + HOUR, { end: LINKED + 8 * HOUR });
    later(6 * HOUR);
    context.fake.setEvents('d1', [event('fresh', Date.now() - MINUTE), running]);
    await context.maintain();
    expect(await records(context)).toEqual([]);
    expect(await position(context)).toMatchObject({ checkedTo: running.start });

    later(6 * HOUR);
    await context.maintain();
    expect(await ids(context)).toEqual(['fresh', 'long']);
  });

  it('does not reach back to a time without a plan', async () => {
    const context = await linked({ paid: false });
    context.fake.setEvents('d1', [event('unpaid', LINKED + HOUR)]);
    later(6 * HOUR);
    await context.maintain();
    expect(reads(context)).toBe(0);

    context.fake.setSubscriptions(account.accountId, plan);
    later(6 * HOUR);
    context.fake.setEvents('d1', [
      event('paid', Date.now() - HOUR),
      event('unpaid', LINKED + HOUR),
    ]);
    await context.maintain();
    expect(await ids(context)).toEqual(['paid']);
  });

  it('decides nothing while Ring does not say what is paid', async () => {
    const context = await linked();
    context.fake.setEvents('d1', [event('missed', LINKED + HOUR)]);
    later(6 * HOUR);
    context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    await context.maintain();
    expect(reads(context)).toBe(0);
    expect(await position(context)).toBeUndefined();

    await context.maintain();
    expect(await ids(context)).toEqual(['missed']);
  });

  it.each(['removed', 'encrypted'])('does not recover old Drive gaps across a camera that was %s', async (state) => {
    const context = await linked({ drive: false });
    await context.maintain();
    const at = LINKED + HOUR;
    await context.stores.clips.add(gap(at));
    context.fake.setEvents('d1', [event('old', at)]);
    later(DAY);
    const door = { id: 'd1', name: 'Front Door' };
    context.fake.setDevices(account.accountId, state === 'removed' ? [] : [{ ...door, encrypted: true }]);
    await context.maintain();
    later(DAY);
    context.fake.setDevices(account.accountId, [door]);
    context.fake.setSubscriptions(account.accountId, []);
    await context.maintain();
    later(DAY);
    context.fake.setSubscriptions(account.accountId, plan);
    await connectDrive(context);
    await context.checkConnected();
    expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_destination' }]);
  });

  it('skips encrypted cameras', async () => {
    const context = await linked();
    context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door', encrypted: true }]);
    context.fake.setEvents('d1', [event('hidden', LINKED + HOUR)]);
    later(6 * HOUR);
    await context.maintain();
    expect(reads(context)).toBe(0);
    expect(await records(context)).toEqual([]);
  });

  it('catches up once Google Drive is connected again', async () => {
    const context = await linked();
    later(6 * HOUR);
    await context.maintain();
    await request(context.app)
      .post('/api/drive/disconnect')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: account.accountId })
      .expect(200);

    const known = event('known', LINKED + DAY);
    const lost = event('lost', LINKED + 2 * DAY);
    context.fake.setEvents('d1', [lost, known]);
    vi.setSystemTime(known.end);
    await motion(context, known.start + 5 * SECOND);
    await context.backup.runDue();
    later(25 * HOUR);
    await context.backup.runDue();
    expect(await records(context)).toMatchObject([
      { status: 'not_saved', reason: 'no_destination' },
    ]);

    vi.setSystemTime(LINKED + 10 * DAY);
    const before = reads(context);
    await context.maintain();
    expect(reads(context)).toBe(before); // nowhere to save, so nothing to ask

    await connectDrive(context);
    await context.maintain();
    await context.backup.runDue();
    await context.backup.runDue();
    expect((await records(context)).map(({ eventId, status }) => [eventId, status])).toEqual([
      ['lost', 'saved'],
      ['known', 'saved'],
    ]);
    expect(context.google.videos()).toHaveLength(2);
  });

  describe('a clip that missed out twice', () => {
    const [clipAt, lookedAt] = [LINKED + DAY, LINKED + 10 * DAY];

    it('is tried as soon as Google Drive is connected again', async () => {
      const context = await linked();
      context.fake.setEvents('d1', [event('known', clipAt)]);
      await context.stores.clips.add(gap(clipAt, { eventId: 'known' }));
      vi.setSystemTime(lookedAt);
      await context.maintain();
      expect(await records(context)).toMatchObject([{ status: 'waiting' }]);
      await disconnectDrive(context);
      await context.backup.runDue();
      later(25 * HOUR);
      await context.backup.runDue();
      expect(await records(context)).toMatchObject([
        { status: 'not_saved', reason: 'no_destination', lookedAgainAt: lookedAt },
      ]);

      later(HOUR);
      await connectDrive(context);
      await context.checkConnected();
      await context.backup.runDue();
      expect(await records(context)).toMatchObject([{ status: 'saved' }]);
    });

    it('is not asked about again while nothing changed', async () => {
      const context = await linked();
      context.fake.setEvents('d1', [event('known', clipAt)]);
      vi.setSystemTime(lookedAt);
      await context.maintain();
      const [clip] = await records(context);
      await context.stores.clips.update({
        ...clip!,
        status: 'not_saved',
        reason: 'no_destination',
        nextAttemptAt: undefined,
        lookedAgainAt: lookedAt,
      });
      later(2 * DAY);
      await context.maintain();
      expect(await records(context)).toMatchObject([{ status: 'not_saved' }]);
      later(6 * DAY);
      await context.maintain();
      expect(await records(context)).toMatchObject([{ status: 'waiting' }]);
    });

    it('is tried as soon as a full Google Drive has room again', async () => {
      const context = await linked();
      const old = event('old', clipAt);
      const between = event('between', lookedAt - DAY);
      const recent = event('recent', lookedAt + 30 * HOUR);
      context.fake.setEvents('d1', [between, old]);
      vi.setSystemTime(lookedAt);
      await context.maintain();
      await context.backup.runDue();
      const clip = (await records(context)).find(({ eventId }) => eventId === 'old')!;
      await context.stores.clips.update({
        ...clip,
        status: 'not_saved',
        reason: 'storage_full',
        saved: undefined,
        nextAttemptAt: undefined,
        lookedAgainAt: lookedAt,
      });
      const status = async () => (await context.stores.clips.get(clip.id))!.status;

      later(30 * HOUR);
      await context.maintain();
      expect(await status()).toBe('not_saved'); // Drive took nothing since

      context.fake.setEvents('d1', [recent, between, old]);
      later(2 * HOUR);
      await context.maintain();
      await context.backup.runDue();
      await context.maintain();
      await context.backup.runDue();
      expect(await status()).toBe('saved');
    });

    it('waits when Ring did not list it, also after Google Drive is connected again', async () => {
      const context = await linked();
      context.fake.setEvents('d1', []);
      await context.stores.clips.add(gap(clipAt));
      vi.setSystemTime(lookedAt);
      await context.maintain();
      later(2 * DAY);
      await disconnectDrive(context);
      await connectDrive(context);
      await context.checkConnected();
      expect(await records(context)).toMatchObject([{ lookedAgainAt: lookedAt, unlisted: true }]);

      context.fake.setEvents('d1', [event('known', clipAt)]);
      later(6 * DAY);
      await context.maintain();
      const [clip] = await records(context);
      expect(clip).toMatchObject({ status: 'waiting' });
      expect(clip!.unlisted).toBeUndefined();
    });
  });

  describe('a clip that Ring listed but was not ready to hand over', () => {
    const DOWNLOAD = '/v1/devices/d1/media/video/download';
    const START = LINKED + DAY;
    const refuse = (context: Context, status = 425) =>
      context.fake.failNext(`POST ${DOWNLOAD}`, ...Array<number>(500).fill(status));
    const recover = (context: Context) => context.fake.failNext(`POST ${DOWNLOAD}`);
    const downloads = (context: Context) => context.fake.calls('POST', DOWNLOAD).length;

    /** Looks often enough for every try the worker still wants to make. */
    async function work(context: Context) {
      for (let i = 0; i < 12; i++) {
        await context.backup.runDue();
        later(31 * SECOND);
      }
    }

    /** The server's own six-hourly check, and the saving after it. */
    async function pass(context: Context, times = 1) {
      for (let i = 0; i < times; i++) {
        later(6 * HOUR);
        await context.maintain();
        await work(context);
      }
    }

    /** Announced by Ring and tried until the worker gave up. */
    async function givenUp(options: Parameters<typeof linked>[0] = {}, status = 425, seconds = 20) {
      const context = await linked(options);
      const listed = event('known', START, { end: START + seconds * SECOND });
      context.fake.setEvents('d1', [listed]);
      vi.setSystemTime(listed.end);
      await motion(context, START + 5 * SECOND);
      refuse(context, status);
      await work(context);
      expect(await records(context)).toMatchObject([
        { status: 'not_saved', reason: 'no_recording', eventId: 'known' },
      ]);
      return context;
    }

    it('is saved once when Ring has it, however often the history is checked', async () => {
      const context = await givenUp();
      recover(context);
      await pass(context);
      expect(await records(context)).toMatchObject([{ status: 'saved', eventId: 'known' }]);
      const asked = downloads(context);
      await motion(context, START + 6 * SECOND); // a second webhook for the same recording
      await pass(context, 8);
      expect(await records(context)).toMatchObject([{ status: 'saved', eventId: 'known' }]);
      expect(context.google.videos()).toHaveLength(1);
      expect(downloads(context)).toBe(asked);
    });

    it('is found when the check was already past it before the worker gave up', async () => {
      const context = await givenUp();
      recover(context);
      later(2 * DAY);
      const checkedTo = Date.now();
      await context.stores.historyPositions.put({
        accountId: account.accountId,
        deviceId: 'd1',
        checkedTo,
      });
      // Newer recordings fill the first page, so the check has to look for this one.
      context.fake.setEvents('d1', [event('newer', checkedTo - 7 * HOUR), event('known', START)]);
      context.fake.setEventsPerPage(1);
      await pass(context);
      expect((await records(context)).map(({ eventId, status }) => [eventId, status])).toEqual([
        ['newer', 'saved'],
        ['known', 'saved'],
      ]);
      expect(context.google.videos()).toHaveLength(2);
      const before = reads(context);
      await pass(context);
      expect(reads(context)).toBe(before + 1); // and not again once it is saved
    });

    it('is saved a week later when Ring was still not ready the first time', async () => {
      const context = await givenUp();
      await pass(context);
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_recording' }]);
      recover(context);
      await pass(context, 4 * 8);
      expect(await records(context)).toMatchObject([{ status: 'saved' }]);
      expect(context.google.videos()).toHaveLength(1);
    });

    it('is left alone after two more rounds when the video is really gone', async () => {
      const context = await givenUp({}, 416);
      // A late try also asks for the clip without sound. That is one more question, not another try.
      const tries = () =>
        context.fake.calls('POST', DOWNLOAD).filter(({ body }) => body.includes('audio_enabled')).length;
      const first = tries();
      expect(first).toBeLessThanOrEqual(7);
      await pass(context, 4 * 9);
      expect(tries()).toBeGreaterThan(first);
      expect(tries()).toBeLessThanOrEqual(3 * 7);
      const asked = downloads(context);
      expect(asked).toBeLessThanOrEqual(2 * tries());

      recover(context);
      await pass(context, 4 * 30);
      expect(downloads(context)).toBe(asked);
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_recording' }]);
      const which = {
        from: 0,
        lookedBefore: { any: Date.now(), no_destination: 0, storage_full: 0 },
        fullBefore: 0,
        notReadyFor: 7 * DAY,
      };
      // Nor does it make every check read back to it.
      expect(await context.stores.clips.firstGap(account.accountId, 'd1', which)).toBeUndefined();
    });

    it('keeps the parts of a long recording that were saved before', async () => {
      const context = await linked();
      const listed = event('long', START, { end: START + 20 * MINUTE });
      context.fake.setEvents('d1', [listed]);
      vi.setSystemTime(listed.end);
      await motion(context, START + 5 * SECOND);
      // The first part arrives, the second does not. The parts are asked for one by one.
      const { downloadClip } = context.client;
      context.client.downloadClip = (auth, deviceId, clip) =>
        clip.start === START
          ? downloadClip(auth, deviceId, clip)
          : Promise.reject(new RingApiError('media download', 425));
      await work(context);
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_recording' }]);
      expect(context.google.videos()).toHaveLength(1);

      context.client.downloadClip = downloadClip;
      await pass(context, 3);
      expect(await records(context)).toMatchObject([{ status: 'saved' }]);
      expect(context.google.videos()).toHaveLength(2);
    });

    it('stays lost when it happened before a break in the plan, or the plan is over', async () => {
      const context = await givenUp();
      recover(context);
      const before = downloads(context);
      context.fake.setSubscriptions(account.accountId, []);
      await pass(context);
      context.fake.setSubscriptions(account.accountId, plan);
      await pass(context, 2);
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_recording' }]);
      expect(downloads(context)).toBe(before);
    });

    it('is not brought back after the customer removed the account', async () => {
      const context = await givenUp();
      recover(context);
      const before = downloads(context);
      await context.connections.remove(account.accountId);
      await pass(context, 2);
      expect(await records(context)).toEqual([]);
      expect(downloads(context)).toBe(before);
      expect(context.google.videos()).toEqual([]);
    });

    it('does not touch the same recording id of another customer', async () => {
      const context = await givenUp();
      const other = { accountId: 'ava1.ring.account.other', email: 'other@example.com' };
      await link(context, other, 'code-2');
      const theirs = gap(START + 3 * DAY, {
        id: 'theirs',
        accountId: other.accountId,
        reason: 'no_recording',
        eventId: 'known',
      });
      await context.stores.clips.add(theirs);
      recover(context);
      await pass(context, 2);
      expect(await records(context)).toMatchObject([{ status: 'saved' }]);
      expect(await context.stores.clips.get('theirs')).toEqual(theirs);
      expect(context.google.videos()).toHaveLength(1);
    });

    it('is left to the computer when there is no Google Drive', async () => {
      const context = await givenUp({ companion: true });
      recover(context);
      await disconnectDrive(context);
      await context.stores.companions.add({
        id: 'nas',
        accountId: account.accountId,
        name: 'NAS',
        tokenHash: 'hash',
        pairedAt: Date.now(),
      });
      // The computer still gets it offered, so "waiting" would only hide that it is missing.
      const nas = (await context.stores.companions.listByAccount(account.accountId))[0]!;
      expect(await context.stores.companions.pending(nas, 0, 10)).toHaveLength(1);
      await pass(context, 2);
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_recording' }]);
    });
  });

  it('starts soon after a computer is connected', async () => {
    const clipTime = LINKED + DAY;
    const context = await linked({ drive: false, companion: true });
    await context.maintain();
    context.fake.setEvents('d1', [event('known', clipTime)]);
    await context.stores.clips.add(gap(clipTime, { eventId: 'known', lookedAgainAt: LINKED }));
    vi.setSystemTime(LINKED + 3 * DAY);
    await context.checkConnected();
    expect(reads(context)).toBe(0);

    const started = await request(context.app)
      .post('/api/companion/pair/start')
      .send({ name: 'NAS' })
      .expect(201);
    await request(context.app)
      .post('/api/companion/approve')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({
        accountId: account.accountId,
        timeZone: 'America/Chicago',
        code: started.body.code,
      })
      .expect(200);
    await context.checkConnected();
    expect(reads(context)).toBe(0); // the computer has not picked up its token yet

    await request(context.app)
      .post('/api/companion/pair/poll')
      .send({ secret: started.body.secret })
      .expect(200);
    await context.checkConnected();
    expect(reads(context)).toBe(1);
    expect(await records(context)).toMatchObject([{ status: 'waiting' }]);
  });

  describe('soon after Google Drive is connected', () => {
    /** Two clips of the first days: one given up, and one whose webhook got lost. */
    async function missed(context: Context) {
      const known = event('known', LINKED + DAY);
      context.fake.setEvents('d1', [event('lost', LINKED + 2 * DAY), known]);
      vi.setSystemTime(known.end);
      await motion(context, known.start + 5 * SECOND);
      await context.backup.runDue();
      later(25 * HOUR);
      await context.backup.runDue();
      expect(await records(context)).toMatchObject([
        { status: 'not_saved', reason: 'no_destination' },
      ]);
      vi.setSystemTime(LINKED + 3 * DAY);
    }

    async function expectCaughtUp(context: Context) {
      await context.backup.runDue();
      await context.backup.runDue();
      expect((await records(context)).map(({ eventId, status }) => [eventId, status])).toEqual([
        ['lost', 'saved'],
        ['known', 'saved'],
      ]);
      expect(context.google.videos()).toHaveLength(2);
    }

    it('saves what was missed when it is connected again, and asks Ring once', async () => {
      const context = await linked();
      await context.maintain();
      await context.checkConnected();
      await request(context.app)
        .post('/api/drive/disconnect')
        .set('Cookie', context.cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ accountId: account.accountId })
        .expect(200);
      await missed(context);
      const before = reads(context);
      await context.checkConnected();
      expect(reads(context)).toBe(before); // nobody connected anything

      await connectDrive(context);
      await context.checkConnected();
      expect(reads(context)).toBe(before + 1);
      await context.checkConnected();
      expect(reads(context)).toBe(before + 1);
      await expectCaughtUp(context);
    });

    it('saves what was missed when it is connected days after linking', async () => {
      const context = await linked({ drive: false });
      await context.maintain();
      await missed(context);
      await connectDrive(context);
      await context.checkConnected();
      await expectCaughtUp(context);
    });

    it('does not ask about other customers', async () => {
      const context = await linked({ drive: false });
      const other = { accountId: 'ava1.ring.account.other', email: 'other@example.com' };
      await link(context, other);
      context.fake.setDevices(other.accountId, [{ id: 'd2', name: 'Garage' }]);
      await context.maintain();
      const lists = () => context.fake.calls('GET', '/v1/devices').length;
      const before = lists();
      await connectDrive(context);
      await context.checkConnected();
      expect(lists()).toBe(before + 1);
    });

    it('never reads event history twice at the same time', async () => {
      const fake = createFakeRing();
      let open = 0;
      let most = 0;
      const context = await linked({
        drive: false,
        fake: {
          ...fake,
          fetch: async (input, init) => {
            if (!String(input instanceof Request ? input.url : input).includes('/history/')) {
              return fake.fetch(input, init);
            }
            most = Math.max(most, (open += 1));
            await new Promise((resolve) => setTimeout(resolve, 20));
            return fake.fetch(input, init).finally(() => (open -= 1));
          },
        },
      });
      later(HOUR);
      await connectDrive(context);
      await Promise.all([context.maintain(), context.checkConnected(), context.checkNew()]);
      expect(reads(context)).toBe(2);
      expect(most).toBe(1);
    });
  });

  it('retries an old failure once, even when everything since was checked', async () => {
    const context = await linked();
    const old = event('old', LINKED + DAY);
    context.fake.setEvents('d1', [old]);
    vi.setSystemTime(LINKED + 10 * DAY);
    await context.maintain();
    const [clip] = await records(context);
    const failed = { ...clip!, status: 'not_saved', reason: 'failed', nextAttemptAt: undefined } as const;
    await context.stores.clips.update(failed);
    await context.maintain();
    expect(await records(context)).toMatchObject([{ status: 'waiting' }]);
    expect((await records(context))[0]!.lookedAgainAt).toBe(Date.now());

    await context.stores.clips.update({ ...failed, lookedAgainAt: Date.now() });
    later(30 * DAY);
    await context.maintain();
    expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'failed' }]);
  });

  it('retries what did not fit only after Google Drive took something newer', async () => {
    const context = await linked();
    const old = event('old', LINKED + DAY);
    const recent = event('recent', LINKED + 3 * DAY);
    context.fake.setEvents('d1', [old]);
    await context.stores.clips.add(gap(old.start, { reason: 'storage_full', eventId: 'old' }));
    vi.setSystemTime(LINKED + 2 * DAY);
    await context.maintain();
    expect(await records(context)).toMatchObject([{ status: 'not_saved' }]);

    context.fake.setEvents('d1', [recent, old]);
    vi.setSystemTime(LINKED + 4 * DAY);
    await context.maintain();
    await context.backup.runDue();
    await context.maintain();
    await context.backup.runDue();
    expect((await records(context)).map((clip) => clip.status)).toEqual(['saved', 'saved']);
  });

  it('does not read back to the same gap each time when Ring no longer lists it', async () => {
    const context = await linked();
    context.fake.setEvents('d1', []);
    await context.stores.clips.add(gap(LINKED + DAY));
    vi.setSystemTime(LINKED + 10 * DAY);
    await context.maintain();
    const [clip] = await records(context);
    expect(clip).toMatchObject({ status: 'not_saved', lookedAgainAt: Date.now() });
    const any = Date.now() - 7 * DAY;
    // Somewhere to save again does not make Ring list it.
    const lookedBefore = { any, no_destination: Date.now() + 1, storage_full: Date.now() + 1 };
    const which = { from: 0, lookedBefore, fullBefore: 0 };
    expect(
      await context.stores.clips.firstGap(account.accountId, 'd1', which),
    ).toBeUndefined();
  });

  it('never retries what was not paid for or cannot be read', async () => {
    const context = await linked();
    const reasons = ['not_subscribed', 'encrypted', 'not_authorized', 'unreadable'] as const;
    const list = reasons.map((reason, index) => event(reason, LINKED + (index + 1) * HOUR));
    context.fake.setEvents('d1', [...list].reverse());
    for (const [index, reason] of reasons.entries()) {
      await context.stores.clips.add(gap(list[index]!.start, { reason }));
    }
    later(6 * HOUR);
    await context.maintain();
    expect(new Set((await records(context)).map((clip) => clip.status))).toEqual(
      new Set(['not_saved']),
    );
    expect(await records(context)).toHaveLength(4);
  });

  it('goes on where it stopped when there is a lot to read', async () => {
    const context = await linked();
    const list = [5, 4, 3, 2, 1].map((hour) => event(`e${hour}`, LINKED + hour * HOUR));
    context.fake.setEvents('d1', list);
    context.fake.setEventsPerPage(1);
    later(6 * HOUR);
    await context.maintain();
    await context.stores.historyPositions.put({ accountId: account.accountId, deviceId: 'd1' });
    for (const { id } of await records(context)) await context.stores.clips.delete(id);

    const check = limited(context, { maxPages: 2 });
    await check.run();
    expect(await ids(context)).toEqual(['e5', 'e4']);
    expect((await position(context))!.unfinished).toBeDefined();
    await check.run();
    expect(await ids(context)).toEqual(['e5', 'e4', 'e3', 'e2']);
    // Something new meanwhile does not get lost behind the old ones.
    context.fake.setEvents('d1', [event('new', LINKED + 7 * HOUR), ...list]);
    later(2 * HOUR);
    for (let run = 0; run < 8; run++) await check.run();
    expect(await ids(context)).toEqual(['new', 'e5', 'e4', 'e3', 'e2', 'e1']);
  });

  it('does not take a clip on a page it already read for one that Ring no longer lists', async () => {
    const context = await linked();
    const list = [5, 4, 3, 2, 1].map((hour) => event(`e${hour}`, LINKED + hour * HOUR));
    context.fake.setEvents('d1', list);
    context.fake.setEventsPerPage(1);
    later(6 * HOUR);
    await context.maintain();
    await context.stores.historyPositions.put({ accountId: account.accountId, deviceId: 'd1' });
    for (const { id } of await records(context)) await context.stores.clips.delete(id);

    const check = limited(context, { maxPages: 2 });
    await check.run();
    // Google Drive gets disconnected before the next run.
    const newest = (await records(context)).find((clip) => clip.eventId === 'e5')!;
    await context.stores.clips.update({
      ...newest,
      status: 'not_saved',
      reason: 'no_destination',
      nextAttemptAt: undefined,
    });
    await check.run();
    expect((await context.stores.clips.get(newest.id))!.lookedAgainAt).toBeUndefined();
    for (let run = 0; run < 4; run++) await check.run();
    expect((await context.stores.clips.get(newest.id))!.status).toBe('waiting');
  });

  it('queues a backlog in portions, so new recordings do not wait behind all of it', async () => {
    const context = await linked();
    context.fake.setEvents(
      'd1',
      [4, 3, 2, 1].map((hour) => event(`e${hour}`, LINKED + hour * HOUR)),
    );
    later(6 * HOUR);
    await context.maintain();
    await context.stores.historyPositions.put({ accountId: account.accountId, deviceId: 'd1' });
    for (const { id } of await records(context)) await context.stores.clips.delete(id);
    context.fake.setEventsPerPage(1);

    const check = limited(context, { maxWaiting: 2 });
    await check.run();
    await check.run();
    expect(await ids(context)).toEqual(['e4', 'e3']);
    for (let round = 0; round < 3; round++) {
      await context.backup.runDue();
      await context.backup.runDue();
      await check.run();
    }
    expect(await ids(context)).toEqual(['e4', 'e3', 'e2', 'e1']);
  });

  it('starts again at the top when Ring refuses the key of the next page', async () => {
    const context = await linked();
    context.fake.setEvents('d1', [event('missed', LINKED + HOUR)]);
    later(6 * HOUR);
    const to = Date.now() - HOUR;
    await context.stores.historyPositions.put({
      accountId: account.accountId,
      deviceId: 'd1',
      unfinished: { key: 'old', to },
    });
    context.fake.failNext(`GET ${HISTORY}`, 400);
    await context.maintain();
    expect((await position(context))!.unfinished).toBeUndefined();
    await context.maintain();
    expect(await ids(context)).toEqual(['missed']);
  });

  it('ends the pass when Ring asks to slow down, and loses nothing', async () => {
    const context = await linked();
    context.fake.setDevices(account.accountId, [
      { id: 'd1', name: 'Front Door' },
      { id: 'd2', name: 'Garage' },
    ]);
    context.fake.setSubscriptions(account.accountId, [
      { devices: ['d1', 'd2'], expiresAt: LINKED + 400 * DAY },
    ]);
    context.fake.setEvents('d1', [event('one', LINKED + HOUR)]);
    context.fake.setEvents('d2', [event('two', LINKED + 2 * HOUR)]);
    later(6 * HOUR);
    await context.maintain();
    for (const { id } of await records(context)) await context.stores.clips.delete(id);
    for (const deviceId of ['d1', 'd2']) {
      await context.stores.historyPositions.put({ accountId: account.accountId, deviceId });
    }

    const asked: string[] = [];
    const busy = createHistoryCheck({
      ...context,
      client: {
        ...context.client,
        listEventPage: async (_auth: unknown, deviceId: string) => {
          asked.push(deviceId);
          throw new RingApiError('history', 429);
        },
      } as never,
      destination: { ready: async () => true } as never,
      isCurrent: () => true,
      logger: silentLogger,
    });
    await busy.run();
    expect(asked).toHaveLength(1);
    await limited(context, {}).run();
    expect((await ids(context)).sort()).toEqual(['one', 'two']);
  });

  it('checks the other cameras when one fails', async () => {
    const context = await linked();
    context.fake.setDevices(account.accountId, [
      { id: 'd1', name: 'Front Door' },
      { id: 'd2', name: 'Garage' },
    ]);
    context.fake.setSubscriptions(account.accountId, [
      { devices: ['d1', 'd2'], expiresAt: LINKED + 400 * DAY },
    ]);
    context.fake.setEvents('d2', [event('two', LINKED + 2 * HOUR)]);
    later(6 * HOUR);
    context.fake.failNext(`GET ${HISTORY}`, 404);
    await context.maintain();
    expect(await ids(context)).toEqual(['two']);
    expect(await position(context)).toBeUndefined();
  });

  it('queues a clip for each module of a camera with several', async () => {
    const context = await linked();
    context.fake.setDevices(account.accountId, [
      {
        id: 'd1',
        name: 'Front Door',
        components: [
          { id: 'left', name: 'Left' },
          { id: 'right', name: 'Right' },
        ],
      },
    ]);
    context.fake.setEvents('d1', [event('both', LINKED + HOUR)]);
    later(6 * HOUR);
    await context.maintain();
    await context.maintain();
    expect((await records(context)).map((clip) => clip.componentId).sort()).toEqual([
      'left',
      'right',
    ]);
  });

  it('stops when the server stops, and is erased with the account', async () => {
    const context = await linked();
    context.fake.setEvents('d1', [event('missed', LINKED + HOUR)]);
    later(6 * HOUR);
    await context.maintain();
    expect(await position(context)).toBeDefined();
    const before = reads(context);
    context.historyCheck.stop();
    await context.maintain();
    expect(reads(context)).toBe(before);

    const body = ringPayload({ accountId: account.accountId, type: 'app_integration_removed' });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    expect(await position(context)).toBeUndefined();
    await context.stores.historyPositions.put({ accountId: account.accountId, deviceId: 'd1' });
    expect(await position(context)).toBeUndefined();
  });
});
