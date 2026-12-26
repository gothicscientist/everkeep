import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipRecord } from '../src/store/types.js';
import { fakeJpeg } from './helpers/fakeRing.js';
import { link, setup } from './helpers/setup.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const bob = { accountId: 'ava1.ring.account.bob', email: 'bob@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const AT = NOW - 60 * MINUTE;
const IMAGE = '/v1/devices/d1/media/image/download';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;

/** Linked a year ago, with one saved clip of the front door. */
async function customer(clip: Partial<ClipRecord> = {}, encrypted = false) {
  const context = setup();
  const cookie = cookieOf(await link(context, alice));
  const { connections, clips } = context.stores;
  const connection = (await connections.get(alice.accountId))!;
  const linkedAt = NOW - 365 * DAY;
  await connections.replace({ ...connection, linkedAt, confirmedAt: linkedAt }, connection.version);
  context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door', encrypted }]);
  context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 30 * DAY }]);
  await context.maintain();
  await clips.add({
    id: 'c1',
    accountId: alice.accountId,
    deviceId: 'd1',
    kind: 'motion',
    eventTime: AT,
    createdAt: AT,
    status: 'saved',
    attempts: 1,
    ...clip,
  });
  return { ...context, cookie };
}

type Context = Awaited<ReturnType<typeof customer>>;
const picture = (context: Context, cookie = context.cookie) =>
  request(context.app).get('/clips/c1/picture.jpg').set('Cookie', cookie);
const page = async (context: Context) =>
  (await request(context.app).get('/clips').set('Cookie', context.cookie).expect(200)).text;
const asked = (context: Context) =>
  context.fake.requests.filter(({ url }) => url.includes('/media/image/') || url.includes('/image?'));

describe('clip pictures', () => {
  it('passes one from Ring to the customer and lets only their browser keep it', async () => {
    const context = await customer({ componentId: 'lens-2' });
    expect(await page(context)).toContain('<img src="/clips/c1/picture.jpg" alt=""');

    const res = await picture(context).expect(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('private, max-age=3600');
    expect(res.body).toEqual(fakeJpeg(`d1|${AT}`));

    const [ask, download] = asked(context);
    expect(JSON.parse(ask!.body)).toEqual({
      type: 'at_timestamp',
      timestamp: AT,
      image_options: { format: 'jpeg', resolution: { width: 1280, height: 720 } },
      components: [{ component_id: 'lens-2' }],
    });
    expect(download!.headers).not.toHaveProperty('Authorization');
  });

  it('asks for a moment inside the recording', async () => {
    const recording = { start: AT + 2000, end: AT + 9000, prerollOffset: null, version: 'v1' };
    const context = await customer({ recording });
    await picture(context).expect(200);
    expect(JSON.parse(asked(context)[0]!.body)).toMatchObject({ timestamp: AT + 2000 });
  });

  it('shows nobody else a picture, and does not ask Ring for them', async () => {
    const context = await customer();
    const other = cookieOf(await link(context, bob, 'code-2'));
    await picture(context, other).expect(404);
    await picture(context, '').expect(404);
    await request(context.app).get('/clips/nope/picture.jpg').set('Cookie', context.cookie).expect(404);
    expect(asked(context)).toEqual([]);
  });

  it('does not promise one that Ring cannot make', async () => {
    for (const context of [
      await customer({ status: 'not_saved', reason: 'no_recording' }),
      await customer({ eventTime: NOW - 181 * DAY }),
      await customer({}, true),
    ]) {
      const text = await page(context);
      expect(text).toContain('class="thumb"');
      expect(text).not.toContain('<img src="/clips/');
      await picture(context).expect(404);
      expect(asked(context)).toEqual([]);
    }
  });

  it('stays quiet when Ring has none or sends something else', async () => {
    const context = await customer();
    context.fake.failNext(`POST ${IMAGE}`, 404);
    await picture(context).expect(404);
    await picture(context).expect(200);
    context.fake.corruptMedia();
    await picture(context).expect(404);
  });
});
