import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotPairedError,
  pair,
  safeSegment,
  serverUrl,
  type State,
  syncOnce,
} from '../src/companion/sync.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const account = { accountId: 'ava1.ring.account.pc', email: 'customer@example.com' };
/** 2:00 pm in Chicago. */
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const servers: Server[] = [];
const folders: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const recording = {
  id: 'event-1',
  type: 'motion' as const,
  start: NOW - 30 * SECOND,
  end: NOW - 5 * SECOND,
  preroll: 0,
};
const expected = join('Front Door', '2026-12-25', '13-59-35 Motion.mp4');
const content = (start = recording.start, end = recording.end) =>
  fakeMp4(`d1|${start}|${end - start}`);

async function linked(options: { companion?: boolean } = {}) {
  const context = setup({ companion: options.companion ?? true });
  vi.setSystemTime(NOW - 60 * SECOND); // linked before anything is recorded
  const response = await link(context, account);
  vi.setSystemTime(NOW);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door' }]);
  context.fake.setSubscriptions(account.accountId, [
    { devices: ['d1'], expiresAt: NOW + 40 * DAY },
  ]);
  context.fake.setEvents('d1', [recording]);

  const server = context.app.listen(0);
  servers.push(server);
  await new Promise((done) => server.once('listening', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-pc-'));
  folders.push(folder);
  return { ...context, cookie, url, folder };
}

type Context = Awaited<ReturnType<typeof linked>>;

const approve = (context: Context, code: string, cookie = context.cookie) =>
  request(context.app)
    .post('/api/companion/approve')
    .set('Cookie', cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: account.accountId, timeZone: 'America/Chicago', code });

async function paired(context: Context) {
  let code = '';
  const token = await pair({
    server: context.url,
    name: 'Home PC',
    show: (start) => (code = start.code),
    sleep: async () => {
      await approve(context, code.toLowerCase()).expect(200);
    },
  });
  const state: State = { clips: {} };
  const sync = () =>
    syncOnce({
      server: context.url,
      token,
      folder: context.folder,
      state,
      saveState: async () => {},
    });
  return { token, state, sync };
}

async function motion(context: Context, attributes: Record<string, unknown> = {}) {
  const body = ringPayload({
    accountId: account.accountId,
    type: 'motion_detected',
    attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'human', ...attributes },
  });
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
  await context.backup.runDue();
}

const records = (context: Context) => context.stores.clips.listByAccount(account.accountId);
const jobs = (context: Context, token: string) =>
  request(context.app).get('/api/companion/jobs').set('Authorization', `Bearer ${token}`);
const files = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();

describe('PC and NAS copies', () => {
  it('saves a motion clip as an MP4 in the customer folder, with no Google Drive', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    expect((await records(context))[0]).toMatchObject({
      status: 'waiting',
      reason: 'waiting_for_pc',
    });

    expect(await sync()).toBe(1);
    expect(readFileSync(join(context.folder, expected))).toEqual(content());
    expect(files(context.folder)).toEqual(['13-59-35 Motion.mp4']);
    const [record] = await records(context);
    expect(record).toMatchObject({ status: 'saved' });
    expect(record!.reason).toBeUndefined();

    expect(await sync()).toBe(0);
    later(6 * MINUTE);
    await context.backup.runDue(); // the second look keeps it saved
    expect((await records(context))[0]).toMatchObject({ status: 'saved' });
    expect((await records(context))[0]!.nextAttemptAt).toBeUndefined();
  });

  it('replaces its copy when Ring revises the recording', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    await sync();

    const start = recording.start - 4 * SECOND;
    context.fake.setEvents('d1', [{ ...recording, start, preroll: 4000 }]);
    later(6 * MINUTE);
    await context.backup.runDue();
    expect(await sync()).toBe(1);
    expect(readFileSync(join(context.folder, expected))).toEqual(content(start));
    expect(files(context.folder)).toEqual(['13-59-35 Motion.mp4']);
  });

  it('never overwrites a file it did not write', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    await sync();
    writeFileSync(join(context.folder, expected), 'the customer edited this');

    context.fake.setEvents('d1', [{ ...recording, preroll: 1 }]);
    later(6 * MINUTE);
    await context.backup.runDue();
    await sync();
    expect(readFileSync(join(context.folder, expected), 'utf8')).toBe('the customer edited this');
    expect(files(context.folder)).toEqual(['13-59-35 Motion (2).mp4', '13-59-35 Motion.mp4']);
  });

  it('does not count an unreadable download as a backup', async () => {
    const context = await linked();
    const { sync, token } = await paired(context);
    await motion(context);
    context.fake.corruptMedia();

    expect(await sync()).toBe(0);
    expect(files(context.folder)).toEqual([]);
    later(6 * MINUTE);
    await context.backup.runDue();
    expect((await records(context))[0]!.status).toBe('not_saved');
    expect((await jobs(context, token).expect(200)).body).toEqual({ jobs: [] });
  });

  it('tries again when Ring is not ready, and records a gap when the video is gone', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    const download = 'POST /v1/devices/d1/media/video/download';

    context.fake.failNext(download, 425);
    expect(await sync()).toBe(0);
    later(6 * MINUTE);
    await context.backup.runDue();
    context.fake.failNext(download, 416);
    expect(await sync()).toBe(0);
    expect((await records(context))[0]).toMatchObject({
      status: 'not_saved',
      reason: 'no_recording',
    });
    expect(await sync()).toBe(0);
    expect(context.fake.calls('POST', '/v1/devices/d1/media/video/download')).toHaveLength(2);
  });

  it('writes nothing back for an account removed while Ring was answering', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    const openClip = context.client.openClip;
    context.client.openClip = async (...args) => {
      await context.connections.remove(account.accountId);
      context.fake.corruptMedia();
      context.fake.failNext('POST /v1/devices/d1/media/video/download', 422);
      return openClip(...args);
    };
    expect(await sync()).toBe(0);
    expect(await records(context)).toEqual([]);
  });

  it('stops handing out clips once the plan ends', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    context.fake.setSubscriptions(account.accountId, []);
    await context.billing.reconcile(account.accountId);
    expect(await sync()).toBe(0);
  });

  it('shuts a removed computer out', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    const [computer] = await context.stores.companions.listByAccount(account.accountId);
    const home = await request(context.app).get('/ring/linked').set('Cookie', context.cookie);
    expect(home.text).toContain('Home PC');

    await request(context.app)
      .post('/api/companion/remove')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ companionId: computer!.id })
      .expect(303);
    await expect(sync()).rejects.toBeInstanceOf(NotPairedError);
  });

  it('deletes the computer with the rest of a removed account', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    await sync();
    await context.connections.remove(account.accountId);
    expect(await context.stores.companions.listByAccount(account.accountId)).toEqual([]);
    await expect(sync()).rejects.toBeInstanceOf(NotPairedError);
    expect(existsSync(join(context.folder, expected))).toBe(true); // the customer's file stays
  });
});

describe('pairing', () => {
  const start = async (context: Context) =>
    (await request(context.app).post('/api/companion/pair/start').send({ name: 'x' }).expect(201))
      .body as { code: string; secret: string };
  const poll = (context: Context, secret: string) =>
    request(context.app).post('/api/companion/pair/poll').send({ secret });

  it('gives a token only after the signed-in customer approves, and only once', async () => {
    const context = await linked();
    const { code, secret } = await start(context);
    await poll(context, secret).expect(202);
    await approve(context, code, 'everkeep=forged').expect(403);
    await request(context.app)
      .post('/api/companion/approve')
      .set('Cookie', context.cookie)
      .set('Origin', 'https://evil.test')
      .type('form')
      .send({ accountId: account.accountId, timeZone: 'America/Chicago', code })
      .expect(403);
    await approve(context, code).expect(200);
    await approve(context, code).expect(400);
    expect((await poll(context, secret).expect(200)).body.token).toEqual(expect.any(String));
    await poll(context, secret).expect(404);
  });

  it('expires codes and limits guessing', async () => {
    const context = await linked();
    const { code, secret } = await start(context);
    later(11 * MINUTE);
    await poll(context, secret).expect(404);
    await approve(context, code).expect(400);
    for (let i = 1; i < 10; i++) await approve(context, 'AAAA-AAAA').expect(400);
    const fresh = await start(context);
    await approve(context, fresh.code).expect(429);
  });

  it('keeps one account away from another', async () => {
    const context = await linked();
    const { token } = await paired(context);
    await motion(context);
    const [record] = await records(context);

    const other = { accountId: 'ava1.ring.account.other', email: 'other@example.com' };
    const theirs = await link(context, other, 'code-2');
    const cookie = theirs.headers['set-cookie']![0]!.split(';')[0]!;
    const { code, secret } = await start(context);
    await approve(context, code, cookie).expect(400); // not their Ring account
    await request(context.app)
      .post('/api/companion/approve')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: other.accountId, timeZone: 'America/Chicago', code })
      .expect(200);
    const otherToken = (await poll(context, secret)).body.token as string;

    await request(context.app)
      .get(`/api/companion/clips/${record!.id}/parts/1?version=${record!.recording!.version}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);
    expect((await jobs(context, otherToken).expect(200)).body).toEqual({ jobs: [] });
    expect((await jobs(context, token).expect(200)).body.jobs).toHaveLength(1);
    await jobs(context, 'made-up').expect(401);
  });

  it('is absent while switched off', async () => {
    const context = await linked({ companion: false });
    await request(context.app).post('/api/companion/pair/start').send({}).expect(404);
    const home = await request(context.app).get('/ring/linked').set('Cookie', context.cookie);
    expect(home.text).not.toContain('PC or NAS');
  });
});

describe('the program on the computer', () => {
  it('only sends its token over https', () => {
    expect(() => serverUrl('http://everkeep.example')).toThrow();
    expect(serverUrl('https://everkeep.example/path')).toBe('https://everkeep.example');
  });

  it('cannot be led outside the chosen folder', () => {
    expect(safeSegment('..')).toBe('_');
    expect(safeSegment('../../etc')).not.toMatch(/[\\/]/);
    expect(safeSegment('CON')).toBe('_CON');
    expect(safeSegment('Front Door')).toBe('Front Door');
  });
});
