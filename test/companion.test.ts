import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkFolder,
  claimFolder,
  FolderError,
  isMounted,
  MARKER,
  mountedFrom,
  placeOf,
} from '../src/companion/folder.js';
import {
  askStatus,
  askStop,
  claimInstance,
  instanceAddress,
  listenForStop,
} from '../src/companion/instance.js';
import { fileLog } from '../src/companion/logFile.js';
import { run, type RunOptions, type Status } from '../src/companion/run.js';
import { type Protector, SettingsStore, windowsProtector } from '../src/companion/settings.js';
import {
  checkPairing,
  NotPairedError,
  pair,
  safeSegment,
  serverUrl,
  type State,
  syncOnce,
  unpair,
} from '../src/companion/sync.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup, soundLine, soundLog } from './helpers/setup.js';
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
  const { logger, soundLines } = soundLog();
  const context = setup({ companion: options.companion ?? true, logger });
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
  return { ...context, cookie, url, folder, soundLines };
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
    context.fake.failNext(download, 416, 416); // with sound, and without
    expect(await sync()).toBe(0);
    expect((await records(context))[0]).toMatchObject({
      status: 'not_saved',
      reason: 'no_recording',
    });
    expect(await sync()).toBe(0);
    expect(context.fake.calls('POST', '/v1/devices/d1/media/video/download')).toHaveLength(3);
  });

  describe('sound', () => {
    const DOWNLOAD = '/v1/devices/d1/media/video/download';
    const asked = (context: Context) =>
      context.fake
        .calls('POST', DOWNLOAD)
        .map(({ body }) => (JSON.parse(body) as { audio_options?: object }).audio_options);
    const on = { audio_enabled: true };

    /** What is in the folder after one motion, for this camera and this choice. */
    async function saved(hasSound: boolean, choice: boolean, ...refusals: number[]) {
      const context = await linked();
      context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door', hasSound }]);
      const user = (await context.stores.users.findByEmail(account.email))!;
      if (!choice) await context.stores.users.setSaveSound(user.id, false);
      const { sync } = await paired(context);
      await motion(context);
      if (refusals.length > 0) context.fake.failNext(`POST ${DOWNLOAD}`, ...refusals);
      expect(await sync()).toBe(1);
      expect((await records(context))[0]).toMatchObject({ status: 'saved' });
      return {
        asked: asked(context),
        data: readFileSync(join(context.folder, expected)),
        lines: context.soundLines(),
      };
    }
    const withSound = fakeMp4(`d1|${recording.start}|${recording.end - recording.start}|sound`);

    it('is in the copy on the computer', async () => {
      expect(await saved(true, true)).toEqual({
        asked: [on],
        data: withSound,
        lines: [soundLine('given')],
      });
    });

    it('is not asked for when the customer turned it off', async () => {
      expect(await saved(true, false)).toEqual({
        asked: [undefined],
        data: content(),
        lines: [],
      });
    });

    it('may be missing: that clip is saved like any other', async () => {
      expect(await saved(false, true)).toEqual({
        asked: [on],
        data: content(),
        lines: [soundLine('given')], // Ring did what we asked: the camera records none
      });
    });

    it.each([400, 403, 404, 422])('never costs the clip when Ring refuses it with %i', async (status) => {
      expect(await saved(true, true, status)).toEqual({
        asked: [on, undefined],
        data: content(),
        lines: [soundLine('refused', status)],
      });
    });

    /** One motion on a camera with sound, while Ring sends files that we cannot read. */
    async function unreadable(which: 'sound' | 'all', choice = true) {
      const context = await linked();
      context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door', hasSound: true }]);
      const user = (await context.stores.users.findByEmail(account.email))!;
      if (!choice) await context.stores.users.setSaveSound(user.id, false);
      const { sync } = await paired(context);
      await motion(context);
      context.fake.corruptMedia(which);
      const counts = [await sync(), await sync()]; // the second one has nothing left to do
      return { context, counts };
    }

    it('never costs the clip when we cannot read the file with sound', async () => {
      const { context, counts } = await unreadable('sound');
      expect(counts).toEqual([1, 0]);
      expect(asked(context)).toEqual([on, undefined]);
      expect(files(context.folder)).toEqual(['13-59-35 Motion.mp4']);
      expect(readFileSync(join(context.folder, expected))).toEqual(content());
      expect((await records(context))[0]).toMatchObject({ status: 'saved' });
      expect(context.soundLines()).toEqual([soundLine('unreadable')]);
    });

    it.each([
      ['asks once more', true, [on, undefined]],
      ['asks nothing extra with sound off', false, [undefined]],
    ])('gives up on a clip that is never readable, and %s', async (_name, choice, expectedAsks) => {
      const { context, counts } = await unreadable('all', choice);
      expect(counts).toEqual([0, 0]);
      expect(asked(context)).toEqual(expectedAsks);
      expect(context.soundLines()).toEqual([]);
      expect(files(context.folder)).toEqual([]);
      expect((await records(context))[0]).toMatchObject({
        status: 'not_saved',
        reason: 'unreadable',
      });
    });
  });

  it('writes nothing back for an account removed while Ring was answering', async () => {
    const context = await linked();
    const { sync } = await paired(context);
    await motion(context);
    const openClip = context.client.openClip;
    context.client.openClip = async (...args) => {
      await context.connections.remove(account.accountId);
      context.fake.corruptMedia();
      context.fake.failNext('POST /v1/devices/d1/media/video/download', 422, 422);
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

  it('lets a computer take itself off the page, and no other', async () => {
    const context = await linked();
    const first = await paired(context);
    const second = await paired(context);
    await checkPairing({ server: context.url, token: first.token });

    expect(await unpair(context.url, first.token)).toBe(true);
    expect(await context.stores.companions.listByAccount(account.accountId)).toHaveLength(1);
    await expect(
      checkPairing({ server: context.url, token: first.token }),
    ).rejects.toBeInstanceOf(NotPairedError);
    await checkPairing({ server: context.url, token: second.token });

    expect(await unpair(context.url, first.token)).toBe(true); // off already
    await request(context.app).post('/api/companion/unpair').expect(401);
    expect(await context.stores.companions.listByAccount(account.accountId)).toHaveLength(1);
    const away = () => Promise.reject(new TypeError('fetch failed'));
    expect(await unpair(context.url, second.token, away)).toBe(false);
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

describe('the program running unattended', () => {
  /** Hides nothing, but shows whether the store used it. */
  const protector: Protector = {
    protect: async (token) => `sealed:${Buffer.from(token).toString('base64')}`,
    unprotect: async (stored) => Buffer.from(stored.slice(7), 'base64').toString(),
  };

  function tempFolder(): string {
    const folder = mkdtempSync(join(tmpdir(), 'everkeep-pc-'));
    folders.push(folder);
    return folder;
  }

  /**
   * Runs the program with `steps` in place of its waiting: each wait does the next
   * step, and the program stops after the last.
   */
  async function play(
    context: Context,
    home: string,
    steps: (() => unknown)[],
    options: Partial<RunOptions> = {},
  ) {
    const stop = new AbortController();
    const log: string[] = [];
    const codes: string[] = [];
    const waits: number[] = [];
    const statuses: Status[] = [];
    const left = [...steps];
    const connected = await run({
      store: new SettingsStore(home, protector),
      server: context.url,
      folder: context.folder,
      name: 'Home NAS',
      signal: stop.signal,
      log: (message) => log.push(message),
      onCode: (start) => codes.push(start.code),
      onStatus: (status) => statuses.push(status),
      sleep: async (ms) => {
        waits.push(ms);
        await left.shift()?.();
        if (left.length === 0) stop.abort();
      },
      ...options,
    });
    return { connected, log, codes, waits, statuses, last: statuses.at(-1)! };
  }

  const settingsText = (home: string) => readFileSync(join(home, 'companion.json'), 'utf8');

  /** Paired and idle, with the program stopped. */
  async function installed(context: Context) {
    const home = tempFolder();
    const codes: string[] = [];
    await play(context, home, [() => approve(context, codes[0]!).expect(200), () => {}], {
      onCode: (start) => codes.push(start.code),
    });
    return home;
  }

  it('pairs once, saves clips, and carries on after a restart without a new code', async () => {
    const context = await linked();
    const home = await installed(context);
    expect(settingsText(home)).toContain('sealed:');
    expect(JSON.parse(settingsText(home))).not.toHaveProperty('token');

    await motion(context);
    const { codes, last, log } = await play(context, home, [() => {}]);
    expect(codes).toEqual([]);
    expect(last).toMatchObject({ phase: 'saving', saved: 1, lastSavedAt: NOW });
    expect(readFileSync(join(context.folder, expected))).toEqual(content());
    expect(log).toEqual([
      `Saving new clips in ${context.folder}`,
      'Saved Front Door/2026-12-25/13-59-35 Motion.mp4',
    ]);
  });

  it('saves nothing while the drive is unplugged, and catches up when it is back', async () => {
    const context = await linked();
    const home = await installed(context);
    await motion(context);
    const drive = `${context.folder}-unplugged`;
    folders.push(drive);
    renameSync(context.folder, drive);
    mkdirSync(context.folder); // what an unmounted share leaves behind

    const { statuses, last } = await play(context, home, [
      () => {
        expect(readdirSync(context.folder)).toEqual([]);
        rmSync(context.folder, { recursive: true });
      },
      () => {
        expect(existsSync(context.folder)).toBe(false);
        renameSync(drive, context.folder);
      },
      () => {},
    ]);
    expect(statuses[0]).toMatchObject({ phase: 'folder_missing' });
    expect(last).toMatchObject({ phase: 'saving', saved: 1 });
    expect(files(context.folder)).toEqual([MARKER, '13-59-35 Motion.mp4']);
  });

  it('moves to another folder only when asked, and keeps the pairing', async () => {
    const context = await linked();
    const home = await installed(context);
    rmSync(join(context.folder, MARKER));
    expect((await play(context, home, [() => {}])).last.phase).toBe('folder_missing');
    expect((await play(context, home, [() => {}], { newFolder: true })).last.phase).toBe('saving');

    const folder = join(tempFolder(), 'new place');
    const moved = await play(context, home, [() => {}], { folder });
    expect(moved.codes).toEqual([]);
    expect(moved.last).toMatchObject({ phase: 'saving', folder });
    expect(existsSync(join(folder, MARKER))).toBe(true);
  });

  it('writes down where the folder is only when the customer chooses it', async () => {
    const context = await linked();
    const home = await installed(context);
    const place = () => (JSON.parse(settingsText(home)) as { place?: string }).place;
    const first = await placeOf(context.folder);
    expect(place()).toBe(first);

    // Moved, with a link at the old place. A restart does not make that a choice.
    const away = `${context.folder}-moved`;
    folders.push(away);
    renameSync(context.folder, away);
    symlinkSync(away, context.folder, 'junction');
    expect((await play(context, home, [() => {}])).last.phase).toBe('saving');
    expect(place()).toBe(first);

    // Setup does, with the same path or another one.
    await play(context, home, [() => {}], { newFolder: true });
    expect(place()).toBe(await placeOf(away));
    const other = join(tempFolder(), 'other');
    await play(context, home, [() => {}], { folder: other });
    expect(place()).toBe(await placeOf(other));
  });

  it('writes it down later for an older setup, unless a link leads to the folder', async () => {
    const context = await linked();
    // Temporary folders are behind a link on a Mac, and have a short name on some PCs.
    const folder = realpathSync.native(context.folder);
    const home = await installed({ ...context, folder });
    const forgetPlace = () => {
      const { place, ...older } = JSON.parse(settingsText(home)) as { place?: string };
      writeFileSync(join(home, 'companion.json'), JSON.stringify(older));
      return place;
    };
    const place = forgetPlace();
    await play({ ...context, folder }, home, [() => {}]);
    expect(forgetPlace()).toBe(place);

    const away = `${folder}-moved`;
    folders.push(away);
    renameSync(folder, away);
    symlinkSync(away, folder, 'junction');
    const { last } = await play({ ...context, folder }, home, [() => {}]);
    expect(last.phase).toBe('saving');
    expect(forgetPlace()).toBeUndefined();
  });

  it('reads from Linux which folder of the NAS a container has', () => {
    const mounts = [
      '21 1 0:20 / / rw - overlay overlay rw',
      '22 21 8:1 /docker/everkeep/clips /clips rw - ext4 /dev/sda1 rw',
      '23 21 8:1 /docker/my\\040config /my\\040config rw - ext4 /dev/sda1 rw',
      '24 21 8:2 /old /again rw - ext4 /dev/sdb1 rw',
      '25 24 8:2 /new /again rw - ext4 /dev/sdb1 rw',
      '',
    ].join('\n');
    expect(mountedFrom(mounts, '/clips')).toBe('/docker/everkeep/clips');
    expect(mountedFrom(mounts, '/clips/Front Door')).toBe('/docker/everkeep/clips');
    expect(mountedFrom(mounts, '/clips-2')).toBe('/');
    expect(mountedFrom(mounts, '/my config')).toBe('/docker/my\\040config');
    expect(mountedFrom(mounts, '/again')).toBe('/new');
    expect(() => mountedFrom('', '/clips')).toThrow('No mount');
  });

  it('waits longer while Everkeep is away, says so once, and recovers', async () => {
    const context = await linked();
    const home = await installed(context);
    let away = true;
    const { log, waits, last } = await play(
      context,
      home,
      [() => {}, () => {}, () => {}, () => (away = false), () => {}],
      {
        fetch: (...request) =>
          away ? Promise.reject(new TypeError('fetch failed')) : fetch(...request),
      },
    );
    expect(log.filter((line) => line.startsWith('Cannot reach'))).toHaveLength(1);
    expect(last.phase).toBe('saving');
    const longest = [30, 60, 120, 240].map((seconds) => seconds * SECOND);
    longest.forEach((most, index) => {
      expect(waits[index]).toBeLessThanOrEqual(most);
      expect(waits[index]).toBeGreaterThanOrEqual(most * 0.75);
    });
    expect(waits[4]).toBe(30 * SECOND); // back to normal
  });

  it('asks for no new codes after the customer removes the computer', async () => {
    const context = await linked();
    const home = await installed(context);
    const [computer] = await context.stores.companions.listByAccount(account.accountId);
    await context.stores.companions.delete(computer!.id);

    const removed = await play(context, home, [() => {}, () => {}, () => {}]);
    expect(removed.last.phase).toBe('removed');
    expect(removed.codes).toEqual([]);
    expect(existsSync(join(home, 'companion.json'))).toBe(false);

    const again = await play(context, home, [() => {}]);
    expect(again.codes).toHaveLength(1); // started again by the customer
  });

  it('connects and ends when setup asks for no more than that', async () => {
    const context = await linked();
    const home = tempFolder();
    const shown: string[] = [];
    const first = await play(
      context,
      home,
      [() => approve(context, shown[0]!).expect(200), () => {}],
      { pairing: 'only', onCode: (start) => shown.push(start.code) },
    );
    expect(first).toMatchObject({ connected: true, last: { phase: 'paired', saved: 0 } });

    // Setup again: the same connection, without a code, after a moment without internet.
    let away = true;
    const again = await play(context, home, [() => (away = false), () => {}], {
      pairing: 'only',
      fetch: (...request) =>
        away ? Promise.reject(new TypeError('fetch failed')) : fetch(...request),
    });
    expect(again).toMatchObject({ connected: true, codes: [], last: { phase: 'paired' } });
    expect(await context.stores.companions.listByAccount(account.accountId)).toHaveLength(1);
  });

  it('shows a new code in setup when the computer was removed on the page', async () => {
    const context = await linked();
    const home = await installed(context);
    const before = settingsText(home);
    const [computer] = await context.stores.companions.listByAccount(account.accountId);
    await context.stores.companions.delete(computer!.id);

    const shown: string[] = [];
    const { connected } = await play(
      context,
      home,
      [() => approve(context, shown[0]!).expect(200), () => {}],
      { pairing: 'only', onCode: (start) => shown.push(start.code) },
    );
    expect(shown).toHaveLength(1);
    expect(connected).toBe(true);
    expect(settingsText(home)).not.toBe(before);
  });

  it('tells setup that nobody typed the code', async () => {
    const context = await linked();
    const { connected, last } = await play(
      context,
      tempFolder(),
      Array.from({ length: 8 }, () => () => later(11 * MINUTE)),
      { pairing: 'only' },
    );
    expect(connected).toBe(false);
    expect(last.phase).toBe('not_paired');
  });

  it('never asks for a code without a window, and carries on once setup connects it', async () => {
    const context = await linked();
    const ready = await installed(context);
    await motion(context);
    const home = tempFolder();
    const { codes, waits, statuses, last } = await play(
      context,
      home,
      [() => {}, () => writeFileSync(join(home, 'companion.json'), settingsText(ready)), () => {}],
      { pairing: 'never' },
    );
    expect(codes).toEqual([]);
    expect(statuses[0]).toMatchObject({
      phase: 'not_paired',
      message: 'This computer is not connected to Everkeep. Open "Set up Everkeep" to connect it.',
    });
    expect(waits[1]).toBeGreaterThan(waits[0]!);
    expect(last).toMatchObject({ phase: 'saving', saved: 1 });
  });

  it('points to setup when a computer without a window was removed', async () => {
    const context = await linked();
    const home = await installed(context);
    const [computer] = await context.stores.companions.listByAccount(account.accountId);
    await context.stores.companions.delete(computer!.id);
    const { last } = await play(context, home, [() => {}], { pairing: 'never' });
    expect(last).toMatchObject({
      phase: 'removed',
      message: 'This computer was removed from Everkeep. Open "Set up Everkeep" to connect it.',
    });
  });

  it('keeps its log small, and goes on when it cannot write one', () => {
    const path = join(tempFolder(), 'new', 'companion.log');
    const log = fileLog(path, 20);
    for (const line of ['first line', 'second line', 'third line', 'fourth line']) log(line);
    expect(readFileSync(path, 'utf8')).toBe('third line\nfourth line\n');
    expect(readFileSync(`${path}.1`, 'utf8')).toBe('first line\nsecond line\n');

    rmSync(path);
    mkdirSync(path);
    expect(() => log('fifth line')).not.toThrow();
  });

  it('stops asking for codes that nobody types', async () => {
    const context = await linked();
    const { codes, last } = await play(
      context,
      tempFolder(),
      Array.from({ length: 8 }, () => () => later(11 * MINUTE)),
    );
    expect(codes).toHaveLength(3);
    expect(last.phase).toBe('not_paired');
  });

  it('keeps the same code when the connection drops while it waits', async () => {
    const context = await linked();
    const home = tempFolder();
    const codes: string[] = [];
    let dropped = 0;
    const { last } = await play(
      context,
      home,
      [() => {}, () => approve(context, codes[0]!).expect(200), () => {}],
      {
        onCode: (start) => codes.push(start.code),
        fetch: (...request) => {
          if (String(request[0]).endsWith('/poll') && dropped++ === 0) {
            return Promise.reject(new TypeError('fetch failed'));
          }
          return fetch(...request);
        },
      },
    );
    expect(codes).toHaveLength(1);
    expect(last.phase).toBe('saving');
  });

  it('leaves no unfinished file when it is stopped in the middle of a download', async () => {
    const context = await linked();
    const home = await installed(context);
    await motion(context);
    const stop = new AbortController();
    await play(context, home, [() => {}], {
      signal: stop.signal,
      fetch: async (...request) => {
        const response = await fetch(...request);
        if (!String(request[0]).includes('/parts/')) return response;
        await response.body?.cancel();
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(content().subarray(0, 12));
            setTimeout(() => stop.abort(), 50); // and the rest never comes
          },
        });
        return new Response(body, { headers: response.headers });
      },
    });
    expect(files(context.folder)).toEqual([MARKER]);
    expect((await records(context))[0]).toMatchObject({ status: 'waiting' });
  });

  it('clears what a power cut left, and no file of the customer', async () => {
    const context = await linked();
    const home = await installed(context);
    writeFileSync(join(context.folder, '.0123456789ab.part'), 'half a clip');
    writeFileSync(join(context.folder, 'mine.part'), 'keep');
    await play(context, home, [() => {}]);
    expect(files(context.folder)).toEqual([MARKER, 'mine.part']);
  });

  it('treats damaged settings as not paired, and damaged state as none', async () => {
    const context = await linked();
    const home = await installed(context);
    const store = new SettingsStore(home, protector);
    expect(await store.load()).toMatchObject({ server: context.url, folder: context.folder });
    writeFileSync(join(home, 'companion-state.json'), '{"clips":{"a"');
    expect(await store.loadState()).toEqual({ clips: {} });
    writeFileSync(join(home, 'companion.json'), '');
    expect(await store.load()).toBeUndefined();
  });

  it('will not fill the disk to the last byte', async () => {
    const folder = tempFolder();
    const id = await claimFolder(folder);
    await expect(checkFolder(folder, id, 0)).resolves.toBeUndefined();
    const error = await checkFolder(folder, id, Number.MAX_SAFE_INTEGER).catch((e) => e);
    expect(error).toBeInstanceOf(FolderError);
    expect(error).toMatchObject({ issue: 'full' });
  });

  it('runs once per settings folder and answers how it is doing', async () => {
    const home = tempFolder();
    expect(await askStatus(home)).toBeUndefined();
    const status: Status = { phase: 'saving', message: 'Saving', folder: 'D:\\Clips', saved: 2 };
    const release = await claimInstance(home, () => status);
    expect(await claimInstance(home, () => status)).toBeUndefined();
    expect(await askStatus(home)).toEqual(status);
    release!();
    await vi.waitFor(async () => expect(await askStatus(home)).toBeUndefined());
  });

  it.runIf(process.platform === 'darwin')(
    'recovers from a stale Unix socket left behind by a crash on macOS',
    async () => {
      const home = tempFolder();
      const sock = instanceAddress(home);
      expect(sock.startsWith(resolve(home))).toBe(true);
      // Simulate a dead socket file left on disk after SIGKILL.
      writeFileSync(sock, '');
      const status: Status = { phase: 'saving', message: 'Saving', folder: '/tmp/clips', saved: 1 };
      const release = await claimInstance(home, () => status);
      expect(release).toBeDefined();
      expect(await askStatus(home)).toEqual(status);
      release!();
      await vi.waitFor(async () => expect(await askStatus(home)).toBeUndefined());
    },
  );

  it.runIf(process.platform === 'win32')('ends when setup asks it to', async () => {
    const home = tempFolder();
    const status: Status = { phase: 'saving', message: 'Saving', folder: 'D:\\Clips', saved: 2 };
    expect(await askStop(home)).toBe(true); // nothing runs

    const release = await claimInstance(home, () => status);
    expect(await askStop(home, 300)).toBe(false); // it does not listen
    let asked = 0;
    const deafen = listenForStop(home, () => {
      asked += 1;
      release!();
    });
    expect(await askStop(home)).toBe(true);
    expect(asked).toBe(1);
    deafen();
  });

  it.runIf(process.platform === 'win32')('seals the token with Windows itself', async () => {
    const sealed = await windowsProtector.protect('a-secret-token');
    expect(Buffer.from(sealed, 'base64').toString('latin1')).not.toContain('a-secret-token');
    expect(await windowsProtector.unprotect(sealed)).toBe('a-secret-token');
    await expect(windowsProtector.unprotect('bm90IHNlYWxlZA==')).rejects.toThrow('Windows');
  }, 60_000);

  it('detects unmounted subdirectories on the same filesystem', async () => {
    const root = tempFolder();
    const child = join(root, 'clips');
    mkdirSync(child);
    expect(await isMounted(child)).toBe(false);
    expect(await isMounted(join(root, 'does-not-exist'))).toBe(false);
  });

  it('ships a closed NAS package and Windows startup packaging', () => {
    const root = resolve(import.meta.dirname, '..');
    const compose = readFileSync(join(root, 'companion', 'nas', 'docker-compose.yml'), 'utf8');
    expect(compose).toMatch(/image: node:[\d.]+-bookworm-slim@sha256:[0-9a-f]{64}\n/);
    expect(compose).toMatch(/^ {4}pull_policy: never$/m);
    expect(compose).toContain('read_only: true');
    expect(compose).toContain('cap_drop: [ALL]');
    expect(compose).toContain('cap_add: [SETUID, SETGID]');
    expect(compose).toContain('no-new-privileges:true');
    expect(compose).toContain('./app:/app:ro');
    expect(compose).not.toContain('ports:');

    const installPs1 = readFileSync(
      join(root, 'companion', 'windows', 'install-task.ps1'),
      'utf8',
    );
    expect(installPs1).toContain('ExecutionTimeLimit ([TimeSpan]::Zero)');
    expect(installPs1).toContain('-RunLevel Limited');
    // Windows PowerShell 5.1 reads anything but ASCII as the wrong letters.
    const windows = join(root, 'companion', 'windows');
    for (const name of readdirSync(windows)) {
      // eslint-disable-next-line no-control-regex
      expect(readFileSync(join(windows, name), 'latin1'), name).toMatch(/^[\x00-\x7f]*$/);
    }

    // macOS package pins Node checksums for both Apple Silicon and Intel, uses LF endings,
    // and keeps LaunchAgent setup strictly per-user (no sudo).
    const macos = join(root, 'companion', 'macos');
    const macBuild = readFileSync(join(macos, 'build-package.mjs'), 'utf8');
    expect(macBuild).toMatch(/arm64:\s*'[0-9a-f]{64}'/);
    expect(macBuild).toMatch(/x64:\s*'[0-9a-f]{64}'/);
    const installAgent = readFileSync(join(macos, 'install-agent.sh'), 'utf8');
    expect(installAgent).toContain('LaunchAgents');
    expect(installAgent).toContain('RunAtLoad');
    expect(installAgent).toContain('KeepAlive');
    expect(installAgent).not.toMatch(/^\s*sudo\b/m);
    for (const name of readdirSync(macos)) {
      expect(readFileSync(join(macos, name), 'utf8'), name).not.toContain('\r\n');
    }
  });

  it.runIf(process.platform !== 'win32')(
    'parses the macOS scripts with zero bash syntax errors',
    async () => {
      const execFileAsync = promisify(execFile);
      const root = resolve(import.meta.dirname, '..');
      const macos = join(root, 'companion', 'macos');
      const scripts = [
        ...readdirSync(macos)
          .filter((name) => name.endsWith('.sh') || name.endsWith('.command'))
          .map((name) => join(macos, name)),
        join(root, 'companion', 'test', 'macos.test.sh'),
      ];
      expect(scripts.length).toBeGreaterThanOrEqual(7);
      for (const script of scripts) {
        await execFileAsync('bash', ['-n', script], { timeout: 15_000 });
      }
    },
    30_000,
  );

  it.runIf(process.platform === 'win32')(
    'parses the Windows scripts with zero PowerShell syntax errors',
    async () => {
      const execFileAsync = promisify(execFile);
      const root = resolve(import.meta.dirname, '..');
      const ps = join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      );
      const folder = join(root, 'companion', 'windows').replace(/'/g, "''");
      const { stdout } = await execFileAsync(
        ps,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$scripts = Get-ChildItem -LiteralPath '${folder}' -Filter *.ps1; foreach ($script in $scripts) { $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($script.FullName, [ref]$null, [ref]$errors); if ($errors.Count -gt 0) { $errors | ForEach-Object { Write-Error $_.Message }; exit 1 } }; Write-Output $scripts.Count`,
        ],
        { timeout: 30_000, windowsHide: true },
      );
      expect(Number(stdout)).toBeGreaterThanOrEqual(7);
    },
    60_000,
  );
});
