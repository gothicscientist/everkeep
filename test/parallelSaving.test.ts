/** Many customers at once: nobody waits for somebody else's long recording. */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClipFile } from '../src/backup/destination.js';
import { createMemoryBudget } from '../src/backup/memoryBudget.js';
import { createBackup } from '../src/backup/worker.js';
import type { Billing } from '../src/billing/ring.js';
import { createTokenCipher } from '../src/crypto.js';
import { createDriveApi, DriveError, type DriveApi } from '../src/drive/api.js';
import { createDriveDestination } from '../src/drive/destination.js';
import type { GoogleOAuth } from '../src/drive/oauth.js';
import { silentLogger } from '../src/log.js';
import { readBody } from '../src/readBody.js';
import type { RingClient } from '../src/ring/client.js';
import type { RingConnections } from '../src/ring/connections.js';
import { RingApiError } from '../src/ring/http.js';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import type { ClipRecord } from '../src/store/types.js';
import { fakeMp4 } from './helpers/fakeRing.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const NOW = Date.parse('2026-12-01T12:00:00Z');
const MB = 1024 * 1024;

const open: SqliteStores[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const stores of open.splice(0)) stores.close();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

function gate() {
  let release = () => {};
  const passed = new Promise<void>((done) => (release = done));
  return { passed, release };
}

/** Real stores, with Ring and the customer's Drive played by the test. */
async function saving(
  accounts: string[],
  options: { maxParallel?: number; memoryBudget?: number; seconds?: (id: string) => number } = {},
) {
  const stores = openSqliteStores(':memory:');
  open.push(stores);
  for (const accountId of accounts) {
    const pending = { accountId, sealedTokens: 's', hardwareId: 'h', createdAt: 1, grantedAt: 1 };
    await stores.pendingLinks.put(pending);
    await stores.link(pending, `${accountId}@example.com`, 1, 1);
  }
  const lengthOf = options.seconds ?? (() => 20);
  const started: string[] = [];
  const saved: string[] = [];
  const held = new Map<string, ReturnType<typeof gate>>();
  const now = new Map<string, number>();
  const most = { clips: 0, perAccount: 0 };
  const clock = { now: NOW, notReady: '' };
  /** Clips of this many seconds or more no longer fit in the Drive. */
  const space = { seconds: Infinity };
  const downloads: string[] = [];

  const client = {
    listDevices: () => Promise.resolve([{ id: 'porch', name: 'Porch' }, { id: 'garage', name: 'Garage' }]),
    isVideoEncrypted: () => Promise.resolve(false),
    // The camera of a clip carries its id, so each clip has a recording of its own.
    listEvents: async (_auth: unknown, deviceId: string) => {
      const clips = await Promise.all(accounts.map((id) => stores.clips.listByAccount(id)));
      const wanted = clips.flat().filter((clip) => clip.deviceId === deviceId);
      return wanted.map((clip) => ({
        id: `event-${clip.id}`,
        start: clip.eventTime,
        end: clip.eventTime + lengthOf(clip.id) * SECOND,
        prerollOffset: 0,
      }));
    },
    downloadClip: (_auth: unknown, deviceId: string) => {
      if (deviceId === clock.notReady) {
        return Promise.reject(new RingApiError('media download', 425));
      }
      downloads.push(deviceId);
      return Promise.resolve({ data: fakeMp4('clip'), partial: false });
    },
  } as unknown as RingClient;

  const backup = createBackup({
    stores,
    client,
    connections: {
      withAuth: (_id: string, call: (auth: unknown) => unknown) => call({}),
    } as unknown as RingConnections,
    billing: { isEntitled: () => Promise.resolve(true) } as unknown as Billing,
    logger: silentLogger,
    now: () => clock.now,
    maxParallel: options.maxParallel,
    memoryBudget: options.memoryBudget,
    destination: {
      ready: () => Promise.resolve(true),
      remove: () => Promise.resolve(),
      async save(accountId: string, file: ClipFile) {
        const id = file.key.split('|')[0]!.replace('event-', '');
        if (lengthOf(id) >= space.seconds) throw new DriveError(403, 'storageQuotaExceeded');
        started.push(id);
        now.set(accountId, (now.get(accountId) ?? 0) + 1);
        most.clips = Math.max(most.clips, [...now.values()].reduce((a, b) => a + b, 0));
        most.perAccount = Math.max(most.perAccount, now.get(accountId)!);
        await (held.get(id)?.passed ?? new Promise((done) => setImmediate(done)));
        now.set(accountId, now.get(accountId)! - 1);
        saved.push(id);
        return `file-${file.key}`;
      },
    },
  });
  // On the same camera unless the test says otherwise.
  const add = (accountId: string, id: string, change: Partial<ClipRecord> = {}) =>
    stores.clips.add({
      id,
      accountId,
      deviceId: 'porch',
      eventId: `event-${id}`,
      kind: 'motion',
      eventTime: NOW - 4 * 60 * MINUTE,
      createdAt: NOW,
      status: 'waiting',
      nextAttemptAt: NOW,
      attempts: 0,
      ...change,
    });
  return {
    stores,
    client,
    backup,
    add,
    started,
    saved,
    most,
    clock,
    space,
    downloads,
    hold(id: string) {
      const held_ = gate();
      held.set(id, held_);
      return held_.release;
    },
    status: async (id: string) => (await stores.clips.get(id))?.status,
  };
}

describe('saving for many customers', () => {
  it('does not let one long recording hold up another customer', async () => {
    const context = await saving(['alice', 'bob']);
    const release = context.hold('long');
    await context.add('alice', 'long', { eventTime: NOW - 5 * 60 * MINUTE });
    await context.add('bob', 'short');
    const all = context.backup.runDue();
    await vi.waitFor(async () => expect(await context.status('short')).toBe('saved'));
    expect(await context.status('long')).toBe('waiting');
    release();
    await all;
    expect(await context.status('long')).toBe('saved');
  });

  it('picks up a clip that arrives while a long one is on its way', async () => {
    const context = await saving(['alice', 'bob']);
    const release = context.hold('long');
    await context.add('alice', 'long');
    const first = context.backup.runDue();
    await vi.waitFor(() => expect(context.started).toEqual(['long']));

    await context.add('bob', 'new');
    await context.add('alice', 'next');
    const second = context.backup.runDue();
    await vi.waitFor(async () => expect(await context.status('new')).toBe('saved'));
    expect(context.started).toEqual(['long', 'new']); // her next one waits for her first
    release();
    await Promise.all([first, second]);
    expect(context.saved).toEqual(['new', 'long', 'next']);
  });

  it('saves a new clip next, however many old ones of that customer still wait', async () => {
    const context = await saving(['alice']);
    const release = context.hold('old-0');
    for (let i = 0; i < 120; i++) {
      await context.add('alice', `old-${i}`, { eventTime: NOW - 48 * 60 * MINUTE + i * MINUTE });
    }
    const first = context.backup.runDue();
    await vi.waitFor(() => expect(context.started).toEqual(['old-0']));

    await context.add('alice', 'new', { eventTime: NOW - MINUTE });
    const second = context.backup.runDue();
    await new Promise((done) => setTimeout(done, 20)); // lets the second look finish
    release();
    await Promise.all([first, second]);
    expect(context.saved.slice(0, 3)).toEqual(['old-0', 'new', 'old-1']);
  });

  it('serves a limited number at once, each with one clip at a time, and saves each once', async () => {
    const accounts = Array.from({ length: 12 }, (_, i) => `account-${i}`);
    const context = await saving(accounts, { maxParallel: 3 });
    for (const account of accounts) {
      for (let i = 0; i < 4; i++) await context.add(account, `${account}-${i}`);
    }
    await Promise.all([context.backup.runDue(), context.backup.runDue()]);
    expect(context.most).toEqual({ clips: 3, perAccount: 1 });
    expect(context.saved).toHaveLength(48);
    expect(new Set(context.saved).size).toBe(48);
  });

  it('keeps long recordings from filling the memory together', async () => {
    const accounts = ['a', 'b', 'c', 'd'];
    const seconds = (id: string) => (id.startsWith('long') ? 15 * 60 : 20);
    const long = await saving(accounts, { seconds });
    for (const account of accounts) await long.add(account, `long-${account}`);
    await long.backup.runDue();
    expect(long.saved).toHaveLength(4);
    expect(long.most.clips).toBe(1);

    const short = await saving(accounts, { seconds });
    for (const account of accounts) await short.add(account, `short-${account}`);
    await short.backup.runDue();
    expect(short.most.clips).toBe(4);
  });

  it('does not count the wait for memory as time that Ring was not ready', async () => {
    const context = await saving(['alice', 'bob'], { seconds: () => 15 * 60 });
    const release = context.hold('first');
    await context.add('alice', 'first', { eventTime: NOW - 5 * 60 * MINUTE });
    await context.add('bob', 'second', { deviceId: 'garage' });
    const all = context.backup.runDue();
    await vi.waitFor(() => expect(context.started).toEqual(['first']));
    await new Promise((done) => setTimeout(done, 20)); // lets the second reach the queue
    context.clock.notReady = 'garage';
    context.clock.now += 10 * MINUTE;
    release();
    await all;
    expect(await context.status('second')).toBe('waiting'); // asked again, not given up
    const second = await context.stores.clips.get('second');
    expect(second?.nextAttemptAt).toBeGreaterThan(context.clock.now);
  });

  it('does not count the wait behind other customers as time that Ring was not ready', async () => {
    const context = await saving(['alice', 'bob'], { maxParallel: 1 });
    const { clips } = context.stores;
    context.clock.notReady = 'garage';
    await context.add('alice', 'late', { deviceId: 'garage' });
    await context.backup.runDue(); // not ready, the first time

    // Every slot is taken for ten minutes before her clip gets its next turn.
    const release = context.hold('long');
    await context.add('bob', 'long', { eventTime: NOW - 5 * 60 * MINUTE });
    context.clock.now += 10 * SECOND;
    const all = context.backup.runDue();
    await vi.waitFor(() => expect(context.started).toEqual(['long']));
    context.clock.now += 10 * MINUTE;
    release();
    await all;
    expect(await clips.get('late')).toMatchObject({ status: 'waiting' }); // not ready, the second time

    context.clock.notReady = '';
    context.clock.now += MINUTE;
    await context.backup.runDue();
    await context.backup.runDue();
    expect(context.saved).toEqual(['long', 'late']);
  });

  it('gives up on a video that never comes, however long the queue is', async () => {
    for (const between of [31 * SECOND, 3 * MINUTE, 2 * 60 * MINUTE]) {
      const context = await saving(['alice']);
      const { clips } = context.stores;
      const download = vi.spyOn(context.client, 'downloadClip');
      context.clock.notReady = 'garage';
      // An earlier problem of another kind takes nothing away from the tries.
      await context.add('alice', 'gone', { deviceId: 'garage', attempts: 6 });
      for (let i = 0; i < 40; i++) {
        await context.backup.runDue();
        context.clock.now += between;
      }
      expect(await clips.get('gone')).toMatchObject({ status: 'not_saved', reason: 'no_recording' });
      expect((await clips.get('gone'))!.nextAttemptAt).toBeUndefined();
      expect(download).toHaveBeenCalledTimes(5);
      expect(context.saved).toEqual([]);
    }
  });

  it('finishes what is in progress on a stop, and leaves the rest due', async () => {
    const context = await saving(['alice', 'bob', 'carol'], {
      seconds: (id) => (id === 'waits' ? 15 * 60 : 20),
    });
    const release = context.hold('begun');
    await context.add('alice', 'begun', { eventTime: NOW - 5 * 60 * MINUTE });
    await context.add('alice', 'later');
    await context.add('bob', 'waits'); // for memory, while the first is on its way
    const all = context.backup.runDue();
    await vi.waitFor(() => expect(context.started).toEqual(['begun']));
    await new Promise((done) => setTimeout(done, 20)); // lets the second reach the queue

    const stopping = context.backup.stop();
    release();
    await Promise.all([stopping, all]);
    expect(context.saved).toEqual(['begun']);
    for (const id of ['later', 'waits']) {
      expect(await context.stores.clips.get(id)).toMatchObject({
        status: 'waiting',
        nextAttemptAt: NOW,
        attempts: 0,
      });
    }
  });

  it('reports a failed look, and works again on the next', async () => {
    const context = await saving(['alice']);
    await context.add('alice', 'clip');
    const list = vi.spyOn(context.stores.clips, 'listDue').mockRejectedValueOnce(new Error('disk'));
    await expect(context.backup.runDue()).rejects.toThrow('disk');
    await context.backup.runDue();
    expect(context.saved).toEqual(['clip']);
    list.mockRestore();
  });
});

describe('a full Google Drive', () => {
  const HOUR = 60 * MINUTE;
  /** Looks every minute, like the server does. */
  async function pass(context: Awaited<ReturnType<typeof saving>>, time: number) {
    for (const end = context.clock.now + time; context.clock.now < end; ) {
      context.clock.now += MINUTE;
      await context.backup.runDue();
    }
  }

  it('is tried with one waiting clip an hour, not with all of them', async () => {
    const context = await saving(['alice', 'bob']);
    context.space.seconds = 0;
    for (let i = 0; i < 40; i++) {
      await context.add('alice', `clip-${i}`, { nextAttemptAt: NOW + i * MINUTE });
    }
    await pass(context, HOUR - MINUTE);
    expect(context.downloads).toHaveLength(40); // each clip is tried when it is new
    await pass(context, 5 * HOUR);
    expect(context.downloads.length).toBeLessThanOrEqual(40 + 5);
    expect(await context.stores.clips.get('clip-7')).toMatchObject({
      status: 'waiting',
      reason: 'storage_full',
    });

    // Space again: everything is saved within the hour.
    context.space.seconds = Infinity;
    await pass(context, HOUR + MINUTE);
    expect(context.saved).toHaveLength(40);
  });

  it('still takes a new clip at once, and the clips that fit', async () => {
    const seconds = (id: string) => (id.startsWith('long') ? 600 : 20);
    const context = await saving(['alice'], { seconds });
    context.space.seconds = 0;
    await context.add('alice', 'long', { eventTime: NOW - 5 * HOUR });
    for (const id of ['short-1', 'short-2']) await context.add('alice', id);
    await pass(context, 90 * MINUTE);
    expect(context.saved).toEqual([]);

    // Room for the short ones only. The long one is the oldest, so it is tried first.
    context.space.seconds = 600;
    await context.add('alice', 'new', { nextAttemptAt: context.clock.now });
    await pass(context, MINUTE);
    expect(context.saved).toEqual(['new']);
    await pass(context, HOUR + MINUTE);
    expect([...context.saved].sort()).toEqual(['new', 'short-1', 'short-2']);
    expect(await context.status('long')).toBe('waiting');
  });

  it('is not tried less often because new clips keep being refused', async () => {
    const context = await saving(['alice']);
    context.space.seconds = 0;
    await context.add('alice', 'old');
    for (let i = 0; i < 18; i++) {
      await context.add('alice', `new-${i}`, { nextAttemptAt: NOW + i * 10 * MINUTE });
    }
    await pass(context, 3 * HOUR);
    const before = context.downloads.length;
    expect(before).toBeGreaterThanOrEqual(19 + 2);
    expect(before).toBeLessThanOrEqual(19 + 3);
  });

  it('still gives a clip up after a day', async () => {
    const context = await saving(['alice']);
    context.space.seconds = 0;
    for (const id of ['one', 'two']) await context.add('alice', id);
    await pass(context, 25 * HOUR + MINUTE);
    for (const id of ['one', 'two']) {
      const clip = await context.stores.clips.get(id);
      expect(clip).toMatchObject({ status: 'not_saved', reason: 'storage_full' });
      expect(clip?.nextAttemptAt).toBeUndefined();
    }
  });
});

describe('the memory budget', () => {
  it('is first come first served, and gives the room back after a failure', async () => {
    const within = createMemoryBudget(10);
    const order: string[] = [];
    const first = gate();
    const work = (name: string, bytes: number, until?: Promise<void>) =>
      within(bytes, async () => {
        order.push(name);
        await until;
        if (name === 'fails') throw new Error('no');
      });
    const all = [
      work('small', 4, first.passed),
      work('huge', 99), // more than there is: runs alone
      work('fails', 4).catch(() => {}),
      work('last', 10),
    ];
    await new Promise((done) => setImmediate(done));
    expect(order).toEqual(['small']); // the later ones do not overtake
    first.release();
    await Promise.all(all);
    expect(order).toEqual(['small', 'huge', 'fails', 'last']);
  });
});

describe('the folders in Google Drive', () => {
  it('are looked up together, and only the missing ones are made, in order', async () => {
    const made: { name: string; parentId?: string }[] = [];
    let looking = 0;
    let most = 0;
    const stores = openSqliteStores(':memory:');
    open.push(stores);
    const pending = { accountId: 'a', sealedTokens: 's', hardwareId: 'h', createdAt: 1, grantedAt: 1 };
    await stores.pendingLinks.put(pending);
    await stores.link(pending, 'a@example.com', 1, 1);
    const found: (string | undefined)[] = [undefined, 'root', undefined, undefined];
    const api = {
      find: async () => {
        const id = found.shift();
        most = Math.max(most, ++looking);
        await new Promise((done) => setImmediate(done));
        looking -= 1;
        return id;
      },
      createFolder: (_token: string, name: string, parentId?: string) => {
        made.push({ name, parentId });
        return Promise.resolve(`made-${name}`);
      },
      upload: (_token: string, input: { parentId: string }) => Promise.resolve(`in ${input.parentId}`),
    } as unknown as DriveApi;
    const tokens = { accessToken: 't', refreshToken: 'r', accessExpiresAt: NOW * 2 };
    const drive = createDriveDestination({
      store: stores.drive,
      cipher: createTokenCipher(Buffer.alloc(32, 1)),
      oauth: { exchangeCode: () => Promise.resolve(tokens) } as unknown as GoogleOAuth,
      api: { ...api, find: () => Promise.resolve('root') },
      logger: silentLogger,
      now: () => NOW,
    });
    await drive.connect('a', 'code', { erased: () => false } as never);
    const saver = createDriveDestination({
      store: stores.drive,
      cipher: createTokenCipher(Buffer.alloc(32, 1)),
      oauth: {} as GoogleOAuth,
      api,
      logger: silentLogger,
      now: () => NOW,
    });
    const id = await saver.save('a', {
      key: 'k',
      name: 'clip.mp4',
      folders: [
        { key: 'camera', name: 'Porch' },
        { key: 'day', name: '2026-12-01' },
      ],
      data: fakeMp4('x'),
    });
    expect(most).toBe(3);
    expect(made).toEqual([
      { name: 'Porch', parentId: 'root' },
      { name: '2026-12-01', parentId: 'made-Porch' },
    ]);
    expect(id).toBe('in made-2026-12-01');
  });
});

/** A real connection, because only that shows what fetch really sends. */
async function driveServer(onPut: (request: IncomingMessage, body: Buffer[]) => number) {
  const puts: { length?: string; chunked?: string; range?: string }[] = [];
  let url = '';
  let kept = 0;
  const server = createServer((request, response) => {
    const body: Buffer[] = [];
    request.on('data', (piece: Buffer) => body.push(piece));
    request.on('end', () => {
      if (request.method === 'POST') {
        response.setHeader('Location', `${url}/session`);
        return response.end('{}');
      }
      const range = request.headers['content-range'];
      if (range?.startsWith('bytes */')) {
        response.writeHead(308, { Range: `bytes=0-${kept - 1}` });
        return response.end();
      }
      puts.push({
        length: request.headers['content-length'],
        chunked: request.headers['transfer-encoding'],
        range,
      });
      kept = onPut(request, body);
      response.writeHead(kept ? 503 : 200, { 'Content-Type': 'application/json' });
      response.end('{"id":"done"}');
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { api: createDriveApi(url, fetch, { sleep: () => Promise.resolve() }), puts };
}

const video = (data: Buffer) => ({
  name: 'clip.mp4',
  parentId: 'p',
  mimeType: 'video/mp4',
  appProperties: {},
  data,
});

describe('a video on its way to Google Drive', () => {
  it('arrives whole with its size announced, and continues where it was cut off', async () => {
    const data = Buffer.alloc(MB + 12_345, 0).map((_, i) => i % 251) as Buffer;
    const received: Buffer[] = [];
    let first = true;
    const { api, puts } = await driveServer((_request, body) => {
      const all = Buffer.concat(body);
      const cut = first ? 300_000 : 0;
      first = false;
      received.push(cut ? all.subarray(0, cut) : all);
      return cut;
    });
    expect(await api.upload('token', video(Buffer.from(data)))).toBe('done');
    expect(Buffer.concat(received).equals(Buffer.from(data))).toBe(true);
    const total = data.length;
    expect(puts).toEqual([
      { length: String(total), chunked: undefined, range: undefined },
      {
        length: String(total - 300_000),
        chunked: undefined,
        range: `bytes 300000-${total - 1}/${total}`,
      },
    ]);
  });

  it('is not copied in memory', async () => {
    const data = Buffer.alloc(128 * MB, 1);
    const { api } = await driveServer((_request, body) => {
      body.length = 0;
      return 0;
    });
    let most = 0;
    const before = process.memoryUsage().arrayBuffers;
    // The stand-in server keeps what it got, which is one copy. Fetch must not add its own.
    const timer = setInterval(() => {
      most = Math.max(most, process.memoryUsage().arrayBuffers - before);
    }, 2);
    try {
      await api.upload('token', video(data));
    } finally {
      clearInterval(timer);
    }
    expect(most).toBeLessThan(1.75 * data.length);
  });
});

describe('reading an answer', () => {
  const tooLarge = () => new Error('too large');
  const answer = (pieces: string[], length?: number) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
          controller.close();
        },
      }),
      { headers: length === undefined ? {} : { 'Content-Length': String(length) } },
    );

  it('gives exactly what arrived, whatever size was announced', async () => {
    for (const length of [undefined, 6, 4, 1, 50]) {
      const data = await readBody(answer(['abc', 'def'], length), 100, tooLarge);
      expect(data.toString()).toBe('abcdef');
    }
    expect(await readBody(new Response(null), 100, tooLarge)).toHaveLength(0);
  });

  it('stops at the limit, announced or not', async () => {
    await expect(readBody(answer(['abc'], 101), 100, tooLarge)).rejects.toThrow('too large');
    await expect(readBody(answer(['abc', 'def'], 3), 5, tooLarge)).rejects.toThrow('too large');
  });
});
