import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { crc32 } from 'node:zlib';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDriveApi, type FilePart } from '../src/drive/api.js';
import { createMp4Inspector } from '../src/incidents/mp4.js';
import { checkedParts, openUpload, UploadError } from '../src/incidents/upload.js';
import { allowLongRequest, limitRequestTime } from '../src/requestTime.js';
import { createFakeGoogle } from './helpers/fakeGoogle.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const MB = 1024 * 1024;
const PART = 8 * MB;
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const pause = (ms = 50) => new Promise((done) => setTimeout(done, ms));

const closers: (() => void)[] = [];
afterEach(() => {
  while (closers.length > 0) closers.pop()!();
});

async function listen(server: Server): Promise<number> {
  closers.push(() => {
    server.closeAllConnections();
    server.close();
  });
  if (!server.listening) await once(server.listen(0, '127.0.0.1'), 'listening');
  return (server.address() as AddressInfo).port;
}

function box(type: string, body: Buffer, long = false): Buffer {
  const head = Buffer.alloc(long ? 16 : 8);
  head.writeUInt32BE(long ? 1 : head.length + body.length, 0);
  head.write(type, 4, 'latin1');
  if (long) head.writeBigUInt64BE(BigInt(head.length + body.length), 8);
  return Buffer.concat([head, body]);
}
const FTYP = box('ftyp', Buffer.from('isom\0\0\0\0mp41'));
function mvhd(seconds: number): Buffer {
  const body = Buffer.alloc(100);
  body.writeUInt32BE(1000, 12);
  body.writeUInt32BE(seconds * 1000, 16);
  return box('mvhd', body);
}
/** Content that is different everywhere, so that a wrong place in the file cannot go unseen. */
function noise(bytes: number): Buffer {
  const data = Buffer.alloc(bytes);
  for (let i = 0; i + 4 <= bytes; i += 4) data.writeUInt32LE((i * 31 + 7) >>> 0, i);
  return data;
}
/** Like a camera writes it: the duration comes after the picture. */
const video = (bytes: number) =>
  Buffer.concat([FTYP, box('mdat', noise(bytes)), box('moov', mvhd(42))]);

describe('MP4 check in pieces', () => {
  const inspect = (data: Buffer, step = data.length) => {
    const inspector = createMp4Inspector();
    for (let at = 0; at < data.length; at += step) inspector.update(data.subarray(at, at + step));
    return inspector.finish();
  };

  it('finds the same however the file is cut up', () => {
    const files = {
      'duration first': Buffer.concat([FTYP, box('moov', mvhd(42)), box('mdat', noise(500))]),
      'duration last': video(500),
      'long box sizes': Buffer.concat([
        FTYP,
        box('mdat', noise(500), true),
        box('moov', Buffer.concat([box('free', noise(12)), mvhd(42)]), true),
      ]),
    };
    for (const data of Object.values(files)) {
      const whole = { bytes: data.length, sha256: sha256(data), crc32: crc32(data), durationSec: 42 };
      for (const step of [1, 3, 7, 8, 64, data.length]) expect(inspect(data, step)).toEqual(whole);
    }
  });

  it('says no duration when the part with it is cut off', () => {
    const data = video(500);
    expect(inspect(data.subarray(0, data.length - 1), 7)).toMatchObject({ bytes: data.length - 1 });
    expect(inspect(data.subarray(0, data.length - 1), 7)).not.toHaveProperty('durationSec');
  });

  it('knows after the first bytes that a file is something else', () => {
    expect(createMp4Inspector().update(Buffer.from('%PDF-1.7 and more'))).toBe(false);
    expect(createMp4Inspector().update(FTYP)).toBe(true);
    // The header says that it is longer than the whole file.
    expect(inspect(FTYP.subarray(0, 16))).toBeUndefined();
  });
});

describe('Google Drive upload of a file that still arrives', () => {
  const K256 = 256 * 1024;
  const file = { name: 'a.mp4', parentId: 'p', mimeType: 'video/mp4', appProperties: {} };
  const data = noise(2 * K256 + 100);
  async function* parts(): AsyncGenerator<FilePart> {
    yield { data: data.subarray(0, K256), last: false };
    yield { data: data.subarray(K256, 2 * K256), last: false };
    yield { data: data.subarray(2 * K256), last: true };
  }
  const withToken = <T>(call: (token: string) => Promise<T>) => call('google-access-1');
  const api = (doFetch: typeof fetch) =>
    createDriveApi('https://www.googleapis.com', doFetch, { sleep: async () => {} });

  it('says the size only with the last part', async () => {
    const google = createFakeGoogle();
    const sent: (string | undefined)[] = [];
    const id = await api((async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      sent.push(headers['Content-Range'] ?? headers['X-Upload-Content-Length']);
      return google.fetch(url, init);
    }) as typeof fetch).uploadParts(withToken, file, parts());
    expect(id).toMatch(/^file-/);
    expect(google.videos()[0]!.data.equals(data)).toBe(true);
    expect(sent).toEqual([
      undefined,
      `bytes 0-${K256 - 1}/*`,
      `bytes ${K256}-${2 * K256 - 1}/*`,
      `bytes ${2 * K256}-${data.length - 1}/${data.length}`,
    ]);
  });

  it('sends only what is missing after a lost connection, in any part', async () => {
    const big = noise(4 * K256 + 100);
    // Google keeps multiples of 256 KB, and any number of bytes of the last part.
    for (const [lostPart, kept, sizes] of [
      [0, K256, [2 * K256, K256, 2 * K256, 100]],
      [1, K256, [2 * K256, 2 * K256, K256, 100]],
      [2, 60, [2 * K256, 2 * K256, 100, 40]],
    ] as const) {
      const google = createFakeGoogle();
      let part = 0;
      await api((async (url: string, init: RequestInit) => {
        const range = (init.headers as Record<string, string>)['Content-Range'];
        if (range && !range.startsWith('bytes */') && part++ === lostPart) google.cutNextUpload(kept);
        return google.fetch(url, init);
      }) as typeof fetch).uploadParts(
        withToken,
        file,
        (async function* () {
          yield { data: big.subarray(0, 2 * K256), last: false };
          yield { data: big.subarray(2 * K256, 4 * K256), last: false };
          yield { data: big.subarray(4 * K256), last: true };
        })(),
      );
      expect(google.videos()[0]!.data.equals(big)).toBe(true);
      expect(google.uploads()[0]!.parts).toEqual(sizes);
    }
  });

  it('goes on when a part arrived but its answer was lost', async () => {
    const google = createFakeGoogle();
    let lost = false;
    await api((async (url: string, init: RequestInit) => {
      const answer = await google.fetch(url, init);
      const range = (init.headers as Record<string, string>)['Content-Range'];
      if (!lost && range?.startsWith(`bytes ${K256}-`)) {
        lost = true;
        throw new TypeError('fetch failed');
      }
      return answer;
    }) as typeof fetch).uploadParts(withToken, file, parts());
    expect(google.uploads()[0]!.parts).toEqual([K256, K256, 100]);
    expect(google.videos()[0]!.data.equals(data)).toBe(true);
  });

  it('gives up when Google lost a part that is gone from our memory', async () => {
    const google = createFakeGoogle();
    const failing = api((async (url: string, init: RequestInit) => {
      const range = (init.headers as Record<string, string>)['Content-Range'];
      if (range?.startsWith(`bytes ${K256}-`)) return new Response(null, { status: 503 });
      if (range?.startsWith('bytes */')) return new Response(null, { status: 308 });
      return google.fetch(url, init);
    }) as typeof fetch).uploadParts(withToken, file, parts());
    await expect(failing).rejects.toMatchObject({ reason: 'upload_incomplete' });
    expect(google.videos()).toEqual([]);
  });

  it('goes on with a new Google sign-in when the old one ends on the way', async () => {
    const google = createFakeGoogle();
    let token = 'google-access-1';
    const renewing = async <T>(call: (token: string) => Promise<T>) => {
      try {
        return await call(token);
      } catch (error) {
        expect(error).toMatchObject({ httpStatus: 401 });
        token = 'google-access-2';
        return call(token);
      }
    };
    await api((async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      if (headers['Content-Range']?.startsWith(`bytes ${K256}-`) && headers.Authorization!.endsWith('-1')) {
        return Response.json({}, { status: 401 });
      }
      return google.fetch(url, init);
    }) as typeof fetch).uploadParts(renewing, file, parts());
    expect(token).toBe('google-access-2');
    expect(google.videos()[0]!.data.equals(data)).toBe(true);
  });
});

describe('reading the form', () => {
  const LIMIT = 300_000;
  /** Answers with the parts it got, or with what was wrong. */
  async function reader() {
    const app = express();
    app.post('/', async (req, res) => {
      try {
        const upload = await openUpload(req, LIMIT);
        const { parts, info } = checkedParts(upload, LIMIT, { partBytes: 65_536, stallMs: 100 });
        const sizes: number[] = [];
        for await (const { data, last } of parts) {
          sizes.push(data.length);
          if (last) res.json({ fields: upload.fields, sizes, sha256: info().sha256 });
        }
      } catch (error) {
        if (!(error instanceof UploadError)) throw error;
        res.status(error.status).json({ problem: error.message });
      }
    });
    return listen(createServer(app));
  }
  const post = (port: number) => request(`http://127.0.0.1:${port}`).post('/');

  it('hands out full parts and the rest', async () => {
    const port = await reader();
    const exact = video(2 * 65_536 - FTYP.length - 8 - 116);
    expect(exact.length).toBe(2 * 65_536);
    for (const [data, sizes] of [
      [video(1000), [video(1000).length]],
      [exact, [65_536, 65_536]],
      [video(LIMIT - 200), [65_536, 65_536, 65_536, 65_536, video(LIMIT - 200).length - 4 * 65_536]],
    ] as const) {
      const { body } = await post(port).field('a', 'é').attach('file', data, 'a.mp4').expect(200);
      expect(body).toEqual({ fields: { a: 'é' }, sizes, sha256: sha256(data) });
    }
  });

  it('says what is wrong with a file', async () => {
    const port = await reader();
    const large = await post(port).attach('file', video(LIMIT), 'a.mp4').expect(413);
    expect(large.body.problem).toMatch(/^Choose an MP4 under/);
    await post(port).attach('file', Buffer.alloc(0), 'a.mp4').expect(400, { problem: 'Use an MP4 file.' });
    await post(port).field('a', 'b').expect(400, { problem: 'Use an MP4 file.' });
    await post(port).send({ a: 'b' }).expect(400, { problem: 'Use an MP4 file.' });
    const damaged = await post(port).attach('file', noise(200_000), 'a.mp4').expect(400);
    expect(damaged.body.problem).toMatch(/^We could not read this file/);
  });

  it('gives up on a browser that says nothing more', async () => {
    const port = await reader();
    const upload = httpRequest({
      port,
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': 5000 },
    });
    upload.on('error', () => {});
    upload.write('--x\r\nContent-Disposition: form-data; name="file"; filename="a.mp4"\r\n\r\n');
    upload.write(FTYP);
    const [response] = await once(upload, 'response');
    expect(response.statusCode).toBe(400);
    upload.destroy();
  });
});

describe('adding your own clip', () => {
  async function customer() {
    const context = setup();
    const cookie = (await link(context, alice)).headers['set-cookie']![0]!.split(';')[0]!;
    context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Porch' }]);
    const post = (path: string, body: object) =>
      request(context.app).post(path).set({ Cookie: cookie, Origin: ORIGIN }).type('form').send(body);
    const start = await post('/api/drive/connect', {
      accountId: alice.accountId,
      timeZone: 'America/New_York',
    }).expect(303);
    context.google.addCode('google-code');
    const state = new URL(start.headers.location!).searchParams.get('state')!;
    await request(context.app)
      .get('/api/drive/callback')
      .query({ state, code: 'google-code' })
      .set('Cookie', cookie)
      .expect(303);
    const incident = (await post('/api/incidents', { title: 'Porch' })).headers.location!;
    const port = await listen(createServer(context.app));
    const headers = { Cookie: cookie, Origin: ORIGIN, Accept: 'application/json' };
    const url = `http://127.0.0.1:${port}/api${incident}/upload`;
    /** Sends the form the way the page does. */
    const add = (data: Buffer, date = '2026-12-25') => {
      const form = new FormData();
      form.set('cameraName', 'Porch');
      form.set('date', date);
      form.set('time', '14:30');
      form.set('file', new Blob([new Uint8Array(data)], { type: 'video/mp4' }), 'clip.mp4');
      return fetch(url, { method: 'POST', body: form, headers, redirect: 'manual' });
    };
    const clips = () => context.stores.incidents.listManualClips(incident.split('/').pop()!);
    return { ...context, add, clips, url, headers };
  }

  it('saves a large video in parts, exactly as it was', async () => {
    const context = await customer();
    const data = video(2 * PART + 12_345);
    expect((await context.add(data)).status).toBe(303);
    const [saved] = context.google.videos();
    expect(saved!.path).toBe('Everkeep/Added clips/2026-12-25/Porch 14-30 clip.mp4');
    expect(saved!.data.equals(data)).toBe(true);
    expect(context.google.uploads()[0]!.parts).toEqual([PART, PART, data.length - 2 * PART]);
    expect(await context.clips()).toMatchObject([
      { bytes: data.length, sha256: sha256(data), crc32: crc32(data), durationSec: 42, cameraName: 'Porch' },
    ]);
  });

  it('leaves nothing in Google Drive when the browser goes away halfway', async () => {
    const context = await customer();
    const upload = httpRequest(context.url, {
      method: 'POST',
      headers: {
        ...context.headers,
        'Content-Type': 'multipart/form-data; boundary=x',
        'Content-Length': 40 * MB,
      },
    });
    upload.on('error', () => {});
    for (const [name, value] of [['cameraName', 'Porch'], ['date', '2026-12-25'], ['time', '14:30']]) {
      upload.write(`--x\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
    }
    upload.write('--x\r\nContent-Disposition: form-data; name="file"; filename="a.mp4"\r\n\r\n');
    upload.write(video(PART + MB));
    await vi.waitFor(() => expect(context.google.uploads()[0]?.parts).toEqual([PART]));
    upload.destroy();
    await pause();
    expect(context.google.videos()).toEqual([]);
    expect(await context.clips()).toEqual([]);
    expect((await context.add(video(1000))).status).toBe(303);
  });

  it('answers at once, and touches nothing in Google Drive, when the form or the file is wrong', async () => {
    const context = await customer();
    const folders = context.google.folders();
    const badDate = await context.add(video(20 * MB), '2026-02-31');
    expect(badDate.status).toBe(400);
    expect(await badDate.json()).toEqual({ problem: 'Enter a valid date and time for this clip.' });
    const badFile = await context.add(noise(20 * MB));
    expect(badFile.status).toBe(400);
    expect(((await badFile.json()) as { problem: string }).problem).toMatch(/^We could not read/);
    expect(context.google.uploads()).toEqual([]);
    expect(context.google.folders()).toEqual(folders);
  });

  it('says that Google Drive is full while the video is still on its way', async () => {
    const context = await customer();
    context.google.setStorageFull(true);
    const full = await context.add(video(20 * MB));
    expect(full.status).toBe(502);
    expect(await full.json()).toEqual({ problem: 'Google Drive is full. Free up space and try again.' });
    expect(await context.clips()).toEqual([]);
    context.google.setStorageFull(false);
    expect((await context.add(video(1000))).status).toBe(303);
  });
});

describe('time for a request', () => {
  it('ends a slow request, but not a video or a long answer', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/video') allowLongRequest(req);
      if (req.url === '/answer') setTimeout(() => res.end('late'), 200);
      else req.resume().on('end', () => res.end('ok'));
    });
    limitRequestTime(server, 80, 10_000);
    expect(server.requestTimeout).toBe(10_000);
    const port = await listen(server);
    /** Sends the second half of the body late, counted from when the server got the first half. */
    const slow = async (path: string) => {
      const socket = connect(port, '127.0.0.1');
      let answer = '';
      let error: NodeJS.ErrnoException | undefined;
      socket.on('data', (data) => (answer += data.toString())).on('error', (err) => (error = err));
      server.on('request', (req) => {
        if (req.url === path) setTimeout(() => socket.write('b'), 200);
      });
      socket.write(`POST ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 2\r\n\r\na`);
      // Not once(): it rejects on an error, and a cut connection may end with a reset.
      await new Promise((done) => socket.on('close', done));
      if (error && error.code !== 'ECONNRESET') throw error;
      return answer;
    };
    const [usual, video, answer] = await Promise.all([
      slow('/usual'),
      slow('/video'),
      fetch(`http://127.0.0.1:${port}/answer`).then((res) => res.text()),
    ]);
    expect(usual).toBe('');
    expect(video).toContain('200 OK');
    expect(answer).toBe('late');
  });
});
