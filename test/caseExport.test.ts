import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { type ClientRequest, get as httpGet, type IncomingMessage, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, inflateRawSync } from 'node:zlib';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDriveApi } from '../src/drive/api.js';
import { createZip, layOut, streamZip, ZipContentError } from '../src/incidents/zip.js';
import type { ClipRecord } from '../src/store/types.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const MB = 1024 * 1024;
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

const closers: (() => void)[] = [];
afterEach(() => {
  while (closers.length > 0) closers.pop()!();
});

/** Content that is different everywhere, so that a wrong place in the file cannot go unseen. */
function video(bytes: number, seed: number): Buffer {
  const data = Buffer.alloc(bytes);
  for (let i = 0; i + 4 <= bytes; i += 4) data.writeUInt32LE((i * 31 + seed) >>> 0, i);
  return data;
}

function unzip(zip: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const [size, name, extra] = [
      zip.readUInt32LE(at + 20),
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
    ];
    const local = zip.readUInt32LE(at + 42);
    expect(zip.subarray(local + 14, local + 26).equals(zip.subarray(at + 16, at + 28))).toBe(true);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    expect(crc32(data)).toBe(zip.readUInt32LE(at + 16));
    files.set(zip.toString('utf8', at + 46, at + 46 + name), data);
    at += 46 + name + extra;
  }
  return files;
}

async function customer(context = setup(), account = alice) {
  const cookie = (await link(context, account, `code-${account.accountId}`)).headers['set-cookie']![0]!.split(';')[0]!;
  context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Porch' }]);
  const post = (path: string, body: object) =>
    request(context.app)
      .post(path)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send(body)
      .expect(303);
  const connect = await post('/api/drive/connect', {
    accountId: account.accountId,
    timeZone: 'America/New_York',
  });
  context.google.addCode('google-code');
  await request(context.app)
    .get('/api/drive/callback')
    .query({
      state: new URL(connect.headers.location!).searchParams.get('state')!,
      code: 'google-code',
    })
    .set('Cookie', cookie)
    .expect(303);
  const incident = (await post('/api/incidents', { title: 'Porch' })).headers.location!;
  const id = incident.split('/').pop()!;

  /** A saved clip with its video in Google Drive. */
  async function saved(name: string, data: Buffer, record: object = {}) {
    const at = Date.now();
    const clip: ClipRecord = {
      id: name,
      accountId: account.accountId,
      deviceId: 'd1',
      deviceName: 'Porch',
      kind: 'motion',
      eventTime: at,
      createdAt: at,
      status: 'saved',
      attempts: 0,
      saved: {
        start: at,
        end: at + 30_000,
        prerollOffset: 0,
        fileIds: [name],
        files: [
          {
            id: name,
            name: `${name}.mp4`,
            bytes: data.length,
            sha256: sha256(data),
            crc32: crc32(data),
            savedAt: at,
            ...record,
          },
        ],
      },
    };
    context.google.putFile({ id: name, name: `${name}.mp4`, appProperties: {}, data });
    await context.stores.clips.add(clip);
    expect(await context.stores.incidents.addClip(id, name, account.accountId, at)).toBeTruthy();
  }

  const download = () =>
    request(context.app)
      .get(`${incident}/export.zip`)
      .set('Cookie', cookie)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
        res.on('error', (error) => done(error, undefined));
        res.on('aborted', () => done(new Error('aborted'), undefined));
      });

  /** A real server, for what happens on the connection itself. */
  async function listen() {
    const server = context.app.listen(0);
    closers.push(() => {
      server.closeAllConnections();
      server.close();
    });
    await once(server, 'listening');
    return (server.address() as AddressInfo).port;
  }
  return { ...context, cookie, incident, id, saved, download, listen };
}

describe('case download', () => {
  it('passes videos on in small pieces, with the exact size known up front', async () => {
    const context = await customer();
    const videos = [video(3 * MB + 5, 1), video(700_001, 2), video(12, 3)];
    for (const [i, data] of videos.entries()) await context.saved(`v${i}`, data);
    const response = await context.download().expect(200);
    const zip = response.body as Buffer;
    expect(response.headers['content-length']).toBe(String(zip.length));
    expect(response.headers['transfer-encoding']).toBeUndefined();
    const files = unzip(zip);
    expect([...files.keys()][0]).toBe('case-summary.pdf');
    for (const [i, data] of videos.entries()) {
      expect(files.get(`v${i}.mp4`)!.equals(data)).toBe(true);
      // The first byte as a check, then the whole video once.
      expect(context.google.downloads.filter((d) => d.id === `v${i}`).map((d) => d.range)).toEqual([
        'bytes=0-0',
        `bytes=0-${data.length - 1}`,
      ]);
    }
    expect(response.headers['everkeep-videos-left-out']).toBe('0');
  });

  it('takes no more from Google Drive than the customer takes, and stops when they leave', async () => {
    const context = await customer();
    const data = Buffer.alloc(96 * MB, 7);
    await context.saved('long', data);
    const port = await context.listen();
    const response = await new Promise<IncomingMessage>((resolve) => {
      httpGet(
        { port, path: `${context.incident}/export.zip`, headers: { Cookie: context.cookie } },
        resolve,
      );
    });
    expect(response.statusCode).toBe(200);
    response.pause();
    await vi.waitFor(() => expect(context.google.downloads).toHaveLength(2));
    const reading = context.google.downloads[1]!;
    // Wait until the buffers of the network are full.
    let before = -1;
    while (reading.taken !== before) {
      before = reading.taken;
      await new Promise((done) => setTimeout(done, 100));
    }
    expect(reading.taken).toBeLessThan(48 * MB);
    expect(reading.open).toBe(true);

    response.on('error', () => {});
    response.destroy();
    await vi.waitFor(() => expect(reading.open).toBe(false));
    expect(reading.taken).toBeLessThan(48 * MB);
  });

  it('stops waiting for Google Drive when the customer leaves', async () => {
    const context = await customer();
    const data = video(1000, 1);
    await context.saved('v', data);
    context.google.putFile({ id: 'v', name: 'x', appProperties: {}, data, silent: true });
    const port = await context.listen();
    const asked = httpGet({
      port,
      path: `${context.incident}/export.zip`,
      headers: { Cookie: context.cookie },
    });
    asked.on('error', () => {});
    await vi.waitFor(() => expect(context.google.downloads[0]?.open).toBe(true));
    asked.destroy();
    await vi.waitFor(() => expect(context.google.downloads[0]!.open).toBe(false));
  });

  it('goes on where it stopped when the connection to Google Drive is lost', async () => {
    const context = await customer();
    const data = video(2 * MB, 9);
    await context.saved('v', data);
    context.google.cutNextDownloads(1, 100_000, 0, 300_000);
    const files = unzip((await context.download().expect(200)).body as Buffer);
    expect(files.get('v.mp4')!.equals(data)).toBe(true);
    expect(context.google.downloads.map((d) => d.range)).toEqual([
      'bytes=0-0',
      `bytes=0-${data.length - 1}`,
      `bytes=100000-${data.length - 1}`,
      `bytes=100000-${data.length - 1}`,
      `bytes=400000-${data.length - 1}`,
    ]);
  });

  it('breaks off instead of finishing a ZIP with a damaged video', async () => {
    const context = await customer();
    const data = video(MB, 4);
    await context.saved('v', data);
    const port = await context.listen();
    const outcome = () =>
      new Promise<string>((resolve) => {
        httpGet(
          { port, path: `${context.incident}/export.zip`, headers: { Cookie: context.cookie } },
          (res) => {
            res.on('data', () => {});
            res.on('end', () => resolve(`${res.statusCode} complete`));
            res.on('error', () => resolve(`${res.statusCode} broken`));
          },
        );
      });
    expect(await outcome()).toBe('200 complete');

    // Its header promises other content than Google Drive sends.
    const other = video(MB, 5);
    await context.saved('w', other, { crc32: crc32(data) });
    expect(await outcome()).toBe('200 broken');
  });

  it('gives up when Google Drive keeps failing in the middle of a video', async () => {
    const context = await customer();
    await context.saved('v', video(MB, 4));
    context.google.cutNextDownloads(1, 1000, 0, 0, 0, 0);
    await expect(context.download()).rejects.toThrow();
    expect(context.google.downloads).toHaveLength(5);
  }, 10_000);

  it('reads a video once more when Google Drive or the record cannot vouch for it', async () => {
    const context = await customer();
    const old = video(200_000, 1);
    const unknown = video(200_000, 2);
    const changed = video(200_000, 3);
    await context.saved('old', old, { crc32: undefined });
    await context.saved('unknown', unknown);
    context.google.putFile({ id: 'unknown', name: 'x', appProperties: {}, data: unknown, noHash: true });
    await context.saved('changed', video(150_000, 4));
    context.google.setFileData('changed', changed);
    const response = await context.download().expect(200);
    const files = unzip(response.body as Buffer);
    expect(files.get('old.mp4')!.equals(old)).toBe(true);
    expect(files.get('unknown.mp4')!.equals(unknown)).toBe(true);
    // As before: the customer gets what is there, and the PDF warns about it.
    expect(files.get('changed.mp4')!.equals(changed)).toBe(true);
    expect(context.google.downloads.map((d) => d.taken)).toEqual(Array(6).fill(200_000));
  });

  it('leaves out a video that Google Drive knows but does not hand out', async () => {
    const context = await customer();
    const good = video(1000, 1);
    await context.saved('good', good);
    await context.saved('refused', video(1000, 2));
    context.google.putFile({
      id: 'refused',
      name: 'x',
      appProperties: {},
      data: video(1000, 2),
      refused: true,
    });
    const response = await context.download().expect(200);
    expect(response.headers['everkeep-videos-included']).toBe('1');
    expect(response.headers['everkeep-videos-left-out']).toBe('1');
    const files = unzip(response.body as Buffer);
    expect([...files.keys()]).toEqual(['case-summary.pdf', 'good.mp4']);
  });

  it('records what the ZIP needs when a customer adds a video', async () => {
    const context = await customer();
    const mp4 = fakeMp4('added by the customer');
    await request(context.app)
      .post(`/api${context.incident}/upload`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Porch')
      .field('date', '2026-12-25')
      .field('time', '14:30')
      .attach('file', mp4, 'clip.mp4')
      .expect(303);
    const [added] = await context.stores.incidents.listManualClips(context.id);
    expect(added!.crc32).toBe(crc32(mp4));
    const files = unzip((await context.download().expect(200)).body as Buffer);
    expect([...files.values()][1]!.equals(mp4)).toBe(true);
    expect(context.google.downloads).toHaveLength(2);
  });
});

describe('uploads and memory', () => {
  type Customer = Awaited<ReturnType<typeof customer>>;
  const pause = () => new Promise((done) => setTimeout(done, 150));

  async function others(context: Customer, count: number): Promise<Customer[]> {
    const list: Customer[] = [];
    for (let i = 0; i < count; i++) {
      const account = { accountId: `ava1.ring.account.other${i}`, email: `other${i}@example.com` };
      list.push(await customer(context, account));
    }
    return list;
  }

  const target = (who: Customer) => ({
    path: `/api${who.incident}/upload`,
    headers: { Cookie: who.cookie, Origin: ORIGIN },
  });

  /** Announces a large video and sends only its first bytes. */
  function start(port: number, who: Customer): ClientRequest {
    const { path, headers } = target(who);
    const field = (name: string, value: string) =>
      `--x\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const upload = httpRequest({
      port,
      path,
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'multipart/form-data; boundary=x',
        'Content-Length': 250 * MB,
      },
    });
    upload.on('error', () => {});
    upload.write(
      field('cameraName', 'Porch') +
        field('date', '2026-12-25') +
        field('time', '14:30') +
        '--x\r\nContent-Disposition: form-data; name="file"; filename="a.mp4"\r\n' +
        'Content-Type: video/mp4\r\n\r\nabc',
    );
    return upload;
  }

  function small(port: number, who: Customer) {
    const { path, headers } = target(who);
    return request(`http://127.0.0.1:${port}`)
      .post(path)
      .set(headers)
      .field('cameraName', 'Porch')
      .field('date', '2026-12-25')
      .field('time', '14:30')
      .attach('file', fakeMp4('a small video'), 'clip.mp4');
  }

  it('lets uploads wait for their turn, and forgets one that left while waiting', async () => {
    const context = await customer();
    const port = await context.listen();
    const busy = (await others(context, 8)).flatMap((who) =>
      Array.from({ length: 4 }, () => start(port, who)),
    );
    await pause();
    const left = start(port, context);
    await pause();
    let status: number | undefined;
    const waiting = small(port, context).then((res) => (status = res.status));
    await pause();
    expect(status).toBeUndefined();
    left.destroy();
    await pause();
    expect(status).toBeUndefined();
    busy[0]!.destroy();
    await waiting;
    expect(status).toBe(303);
    // The turn of the one that left is free again, too.
    await small(port, context).expect(303);
  });

  it('runs 4 uploads of one customer at once, and the rest of them hold up nobody else', async () => {
    const context = await customer();
    const port = await context.listen();
    const [other] = await others(context, 1);
    const three = Array.from({ length: 3 }, () => start(port, context));
    await pause();
    await small(port, context).expect(303);

    const more = Array.from({ length: 40 }, () => start(port, context));
    await pause();
    let status: number | undefined;
    const waiting = small(port, context).then((res) => (status = res.status));
    await pause();
    await small(port, other!).expect(303);
    expect(status).toBeUndefined();
    for (const upload of [...three, ...more]) upload.destroy();
    await waiting;
    expect(status).toBe(303);
  });
});

describe('Google Drive reading', () => {
  const read = (doFetch: typeof fetch, bytes: number, stop = new AbortController().signal) =>
    createDriveApi('https://drive.test', doFetch, { sleep: async () => {}, stallMs: 30 }).read(
      (call) => call('token'),
      'f1',
      bytes,
      stop,
    );
  const join = async (pieces: AsyncIterable<Uint8Array>) => {
    const all: Uint8Array[] = [];
    for await (const piece of pieces) all.push(piece);
    return Buffer.concat(all).toString();
  };

  it('tries again when Google falls silent, also if it then sends the file from the start', async () => {
    let calls = 0;
    const doFetch = (async (_url: string, init: RequestInit) => {
      calls += 1;
      const silent = calls === 1;
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(Buffer.from(silent ? 'abc' : 'abcdefgh'));
            if (!silent) return controller.close();
            init.signal!.addEventListener('abort', () => controller.error(init.signal!.reason));
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    // Two bytes more than asked for do not come through.
    expect(await join(read(doFetch, 6))).toBe('abcdef');
    expect(calls).toBe(2);
  });

  it('does not count the time that the customer needs', async () => {
    let calls = 0;
    const doFetch = (async (_url: string, init: RequestInit) => {
      calls += 1;
      init.signal!.addEventListener('abort', () => expect.unreachable());
      return new Response('abcdef', { status: 206 });
    }) as typeof fetch;
    const pieces = read(doFetch, 6);
    await pieces.next();
    await new Promise((done) => setTimeout(done, 80));
    expect((await pieces.next()).done).toBe(true);
    expect(calls).toBe(1);
  });

  it('does not try again when the file is refused, or the customer is gone', async () => {
    let calls = 0;
    const refused = (async () => {
      calls += 1;
      return Response.json({}, { status: 403 });
    }) as typeof fetch;
    await expect(join(read(refused, 6))).rejects.toMatchObject({ httpStatus: 403 });
    expect(calls).toBe(1);

    const gone = new AbortController();
    const cut = (async () => {
      calls += 1;
      gone.abort();
      throw gone.signal.reason;
    }) as typeof fetch;
    await expect(join(read(cut, 6, gone.signal))).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(2);
  });

  it('asks for the size and checksum only, and refuses an answer without a size', async () => {
    const answers = [{ size: '12', sha256Checksum: 'AB' }, { size: '12' }, {}];
    const urls: string[] = [];
    const api = createDriveApi('https://drive.test', (async (url: string) => {
      urls.push(url);
      return Response.json(answers.shift());
    }) as typeof fetch);
    expect(await api.info('token', 'a/b')).toEqual({ bytes: 12, sha256: 'ab' });
    expect(await api.info('token', 'f')).toEqual({ bytes: 12 });
    await expect(api.info('token', 'f')).rejects.toMatchObject({ reason: 'sizeMissing' });
    expect(urls[0]).toBe('https://drive.test/drive/v3/files/a%2Fb?fields=size,sha256Checksum');
  });
});

describe('ZIP writer', () => {
  const pdf = Buffer.from('%PDF-1.4 summary');
  const source = (data: Buffer, promised = data) => ({
    name: 'a.mp4',
    bytes: promised.length,
    crc32: crc32(promised),
    mtime: 0,
    content: () => [data.subarray(0, 5), data.subarray(5)],
  });
  const collect = async (pieces: AsyncIterable<Uint8Array>) => {
    const all: Uint8Array[] = [];
    for await (const piece of pieces) all.push(piece);
    return Buffer.concat(all);
  };

  it('streams the same bytes that it would build in memory', async () => {
    const { totalBytes, pieces } = streamZip([source(pdf)]);
    const streamed = await collect(pieces);
    expect(streamed.length).toBe(totalBytes);
    expect(streamed.equals(createZip([{ name: 'a.mp4', data: pdf, mtime: 0 }]))).toBe(true);
  });

  it('refuses content that is shorter, longer or different', async () => {
    const wrong = [pdf.subarray(1), Buffer.concat([pdf, pdf]), Buffer.from(pdf).fill(1, 3, 4)];
    for (const data of wrong) {
      await expect(collect(streamZip([source(data, pdf)]).pieces)).rejects.toBeInstanceOf(
        ZipContentError,
      );
    }
  });

  it('uses ZIP64 past 4 GiB, and only there', () => {
    const GB = 1024 * MB;
    const file = (name: string, bytes: number) => ({ name, bytes, crc32: 1, mtime: 0 });
    const small = layOut([file('a', 2 * GB), file('b', GB)]);
    expect(small.end.length).toBe(2 * 47 + 22);
    expect(small.totalBytes).toBe(3 * GB + 2 * 31 + small.end.length);

    const { end, totalBytes } = layOut([file('a', 3 * GB), file('b', 3 * GB), file('c', 5)]);
    const list = 47 + 47 + 59;
    expect(end.length).toBe(list + 56 + 20 + 22);
    // The third file starts too far for the short field.
    const third = 94;
    expect(end.readUInt16LE(third + 6)).toBe(45);
    expect(end.readUInt32LE(third + 42)).toBe(0xffffffff);
    expect(end.readUInt16LE(third + 47)).toBe(1);
    expect(end.readBigUInt64LE(third + 51)).toBe(BigInt(6 * GB + 62));
    const offset = 6 * GB + 5 + 93;
    expect(end.readUInt32LE(list)).toBe(0x06064b50);
    expect(end.readBigUInt64LE(list + 32)).toBe(3n);
    expect(end.readBigUInt64LE(list + 40)).toBe(BigInt(list));
    expect(end.readBigUInt64LE(list + 48)).toBe(BigInt(offset));
    expect(end.readUInt32LE(list + 56)).toBe(0x07064b50);
    expect(end.readBigUInt64LE(list + 64)).toBe(BigInt(offset + list));
    expect(end.readUInt32LE(list + 76 + 16)).toBe(0xffffffff);
    expect(totalBytes).toBe(offset + end.length);
    expect(() => layOut([file('a', 4 * GB)])).toThrow('smaller than 4 GiB');
  });

  it('stores Unix executable permissions and supports DEFLATE compression in createZip', () => {
    const script = Buffer.from('#!/usr/bin/env bash\n' + 'echo hello\n'.repeat(100));
    const tiny = Buffer.from('ab');
    const zip = createZip([
      { name: 'Everkeep/', data: Buffer.alloc(0), mode: 0o755 },
      { name: 'Everkeep/run.command', data: script, mode: 0o755, compress: true },
      { name: 'Everkeep/note.txt', data: tiny, mode: 0o644, compress: true },
    ]);

    const eocd = zip.length - 22;
    expect(zip.readUInt32LE(eocd)).toBe(0x06054b50);
    let at = zip.readUInt32LE(eocd + 16);
    const seen = new Map<string, { method: number; mode: number; content: Buffer }>();
    for (let n = zip.readUInt16LE(eocd + 10); n > 0; n--) {
      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      const method = zip.readUInt16LE(at + 10);
      const compressedSize = zip.readUInt32LE(at + 20);
      const uncompressedSize = zip.readUInt32LE(at + 24);
      const nameLen = zip.readUInt16LE(at + 28);
      const extraLen = zip.readUInt16LE(at + 30);
      const externalAttrs = zip.readUInt32LE(at + 38);
      const local = zip.readUInt32LE(at + 42);
      const name = zip.toString('utf8', at + 46, at + 46 + nameLen);
      const dataStart = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const raw = zip.subarray(dataStart, dataStart + compressedSize);
      const content = method === 8 ? inflateRawSync(raw) : raw;
      expect(content.length).toBe(uncompressedSize);
      expect(crc32(content)).toBe(zip.readUInt32LE(at + 16));
      seen.set(name, { method, mode: (externalAttrs >>> 16) & 0o777, content });
      at += 46 + nameLen + extraLen;
    }

    expect(seen.get('Everkeep/')?.mode).toBe(0o755);
    expect(seen.get('Everkeep/run.command')?.mode).toBe(0o755);
    expect(seen.get('Everkeep/run.command')?.method).toBe(8);
    expect(seen.get('Everkeep/run.command')?.content.equals(script)).toBe(true);
    expect(seen.get('Everkeep/note.txt')?.mode).toBe(0o644);
    expect(seen.get('Everkeep/note.txt')?.method).toBe(0); // falls back to STORE when smaller
    expect(seen.get('Everkeep/note.txt')?.content.equals(tiny)).toBe(true);
  });
});
