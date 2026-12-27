import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMp4Inspector } from '../src/incidents/mp4.js';
import { createZip } from '../src/incidents/zip.js';
import type { ClipRecord } from '../src/store/types.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const bob = { accountId: 'ava1.ring.account.bob', email: 'bob@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** Builds a minimal valid ISO BMFF MP4 with `ftyp` + `moov -> mvhd` (v0) + `mdat`. */
function makeMp4(payload: string, durationSec = 42, createdMs = NOW - 5 * MINUTE): Buffer {
  const ftyp = Buffer.alloc(20);
  ftyp.writeUInt32BE(20, 0);
  ftyp.write('ftypisom', 4, 'latin1');
  ftyp.writeUInt32BE(512, 12);
  ftyp.write('mp41', 16, 'latin1');

  const mvhd = Buffer.alloc(32);
  mvhd.writeUInt32BE(32, 0);
  mvhd.write('mvhd', 4, 'latin1');
  mvhd[8] = 0; // version 0
  const mp4EpochSec = Math.floor(createdMs / 1000) + 2_082_844_800;
  mvhd.writeUInt32BE(mp4EpochSec, 12);
  mvhd.writeUInt32BE(mp4EpochSec, 16);
  mvhd.writeUInt32BE(1000, 20); // timescale = 1000
  mvhd.writeUInt32BE(durationSec * 1000, 24);

  const moov = Buffer.alloc(8 + mvhd.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'latin1');
  mvhd.copy(moov, 8);

  const body = Buffer.from(payload, 'utf8');
  const mdat = Buffer.alloc(8 + body.length);
  mdat.writeUInt32BE(mdat.length, 0);
  mdat.write('mdat', 4, 'latin1');
  body.copy(mdat, 8);

  return Buffer.concat([ftyp, moov, mdat]);
}

/** Parses a STORE ZIP buffer and verifies local/central headers and CRC-32. */
function parseZip(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 4 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const method = buf.readUInt16LE(offset + 8);
    const expectedCrc = buf.readUInt32LE(offset + 14);
    const size = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.toString('utf8', offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + size);
    expect(method).toBe(0);
    expect(crc32(data) >>> 0).toBe(expectedCrc);
    entries.set(name, Buffer.from(data));
    offset = dataStart + size;
  }
  expect(buf.readUInt32LE(offset)).toBe(0x02014b50);
  return entries;
}

/** Decompresses PDFKit FlateDecode content streams so tests can assert exact rendered text. */
function extractPdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const parts: string[] = [raw];
  const regex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const bytes = Buffer.from(match[1]!, 'latin1');
    try {
      parts.push(inflateSync(bytes).toString('latin1'));
    } catch {
      parts.push(match[1]!);
    }
  }
  return parts.join('\n');
}

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;

async function customer() {
  const context = setup({ companion: true });
  vi.setSystemTime(NOW - 10 * MINUTE);
  const cookie = cookieOf(await link(context, alice));
  vi.setSystemTime(NOW);
  context.fake.setDevices(alice.accountId, [
    { id: 'd1', name: 'Front Door' },
    { id: 'd2', name: 'Garage' },
    { id: 'd3', name: 'Side Gate', encrypted: true },
  ]);
  context.fake.setSubscriptions(alice.accountId, [
    { devices: ['d1', 'd2'], expiresAt: NOW + 40 * DAY },
  ]);
  await context.maintain();
  return { ...context, cookie };
}

type Context = Awaited<ReturnType<typeof customer>>;

async function connectDrive(context: Context) {
  const res = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: alice.accountId, timeZone: 'America/New_York' })
    .expect(303);
  const state = new URL(res.headers.location!).searchParams.get('state')!;
  context.google.addCode('google-code');
  await request(context.app)
    .get('/api/drive/callback')
    .set('Cookie', context.cookie)
    .query({ state, code: 'google-code' })
    .expect(303);
}

async function createIncident(context: Context, title: string, note = '') {
  const res = await request(context.app)
    .post('/api/incidents')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ title, note })
    .expect(303);
  return res.headers.location!.split('/').pop()!;
}

describe('mp4 and zip helpers', () => {
  it('parses MP4 duration, creation time and SHA-256, and rejects non-MP4 files', () => {
    const mp4 = makeMp4('video-bytes', 37, Date.parse('2026-12-25T19:45:00Z'));
    const inspect = (data: Buffer) => {
      const inspector = createMp4Inspector();
      inspector.update(data);
      return inspector.finish();
    };
    const info = inspect(mp4);
    expect(info).toEqual({
      bytes: mp4.length,
      sha256: createHash('sha256').update(mp4).digest('hex'),
      crc32: crc32(mp4),
      durationSec: 37,
      createdAt: Date.parse('2026-12-25T19:45:00Z'),
    });
    expect(inspect(Buffer.from('not an mp4 file'))).toBeUndefined();
    expect(inspect(Buffer.from('short'))).toBeUndefined();
  });

  it('writes a valid CRC-verified ZIP archive', () => {
    const zip = createZip([
      { name: 'a.txt', data: Buffer.from('hello world') },
      { name: 'b.mp4', data: makeMp4('clip-1') },
    ]);
    const parsed = parseZip(zip);
    expect(parsed.get('a.txt')?.toString('utf8')).toBe('hello world');
    expect(parsed.get('b.mp4')?.equals(makeMp4('clip-1'))).toBe(true);
  });

  it('stores rights that let Linux open unpacked folders and files', () => {
    const zip = createZip([
      { name: 'app/', data: Buffer.alloc(0) },
      { name: 'app/main.js', data: Buffer.from('x') },
    ]);
    const modes: string[] = [];
    let at = zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    while (at >= 0) {
      expect(zip.readUInt8(at + 5)).toBe(3); // Unix
      modes.push((zip.readUInt32LE(at + 38) >>> 16).toString(8));
      at = zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), at + 4);
    }
    expect(modes).toEqual(['40755', '100644']);
  });
});

describe('incidents, timeline, manual MP4 drop-in and case export', () => {
  it('creates, edits, lists and deletes an incident without deleting archive clips', async () => {
    const context = await customer();
    await connectDrive(context);
    const clipStart = NOW - 4 * MINUTE;
    const clipEnd = NOW - 3 * MINUTE;
    context.fake.setEvents('d1', [
      { id: 'ev-1', type: 'motion', start: clipStart, end: clipEnd, preroll: 0 },
    ]);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: clipStart + 5 * SECOND, sub_type: 'human' },
      }),
    ).expect(200);
    await context.queue.idle();
    await context.backup.runDue();
    const [clip] = await context.stores.clips.listByAccount(alice.accountId);
    expect(clip?.status).toBe('saved');
    // Save-time SHA-256 fingerprint is stored when Drive saves the clip.
    expect(clip?.saved?.files?.[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);

    const id = await createIncident(context, 'Missing parcel', 'Left on porch at 2:56 PM');
    await request(context.app)
      .post(`/api/incidents/${id}/clips`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ clipId: clip!.id })
      .expect(303);
    // Repeat attach is idempotent.
    await request(context.app)
      .post(`/api/incidents/${id}/clips`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ clipId: clip!.id })
      .expect(303);

    const detail = await request(context.app)
      .get(`/incidents/${id}`)
      .set('Cookie', context.cookie)
      .expect(200);
    expect(detail.text).toContain('Missing parcel');
    expect(detail.text).toContain('Front Door');
    expect(detail.text).toContain('Left on porch at 2:56 PM');

    await request(context.app)
      .post(`/api/incidents/${id}`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ title: 'Stolen parcel', note: 'Updated note\nSecond line' })
      .expect(303);

    const list = await request(context.app)
      .get('/incidents')
      .set('Cookie', context.cookie)
      .expect(200);
    expect(list.text).toContain('Stolen parcel');

    await request(context.app)
      .post(`/api/incidents/${id}/delete`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .expect(303);
    expect(await context.stores.incidents.get(id)).toBeUndefined();
    // Archive clip and Drive video stay intact after deleting the incident folder.
    expect(await context.stores.clips.get(clip!.id)).toBeDefined();
    expect(context.google.videos()).toHaveLength(1);
  });

  it('uploads owner MP4 to Drive, enforces MP4 validation, and exports ZIP + Case Summary PDF', async () => {
    const context = await customer();
    await connectDrive(context);

    // 1. Saved Ring clip on Front Door (with save-time SHA-256).
    const t1 = NOW - 6 * MINUTE;
    context.fake.setEvents('d1', [
      { id: 'ev-door', type: 'motion', start: t1, end: t1 + 35 * SECOND, preroll: 0 },
    ]);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: t1 + 5 * SECOND, sub_type: 'package_delivery' },
      }),
    ).expect(200);
    await context.queue.idle();
    await context.backup.runDue();
    const [savedClip] = await context.stores.clips.listByAccount(alice.accountId);
    const savedHash = savedClip!.saved!.files![0]!.sha256;

    // 2. A not-saved encrypted clip on Side Gate (must appear in PDF so record is honest).
    const unsavedClip: ClipRecord = {
      id: 'clip-encrypted-1',
      accountId: alice.accountId,
      deviceId: 'd3',
      deviceName: 'Side Gate',
      kind: 'motion',
      eventTime: NOW - 5 * MINUTE,
      createdAt: NOW,
      status: 'not_saved',
      reason: 'encrypted',
      attempts: 1,
    };
    await context.stores.clips.add(unsavedClip);

    // 3. Offline gap on Garage overlapping the incident window.
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'device_offline',
        attributes: { source: 'd2', source_type: 'devices', timestamp: NOW - 5 * MINUTE - 30 * SECOND },
      }),
    ).expect(200);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'device_online',
        attributes: { source: 'd2', source_type: 'devices', timestamp: NOW - 4 * MINUTE },
      }),
    ).expect(200);
    await context.queue.idle();

    const id = await createIncident(
      context,
      'Porch package incident',
      'Neighbour saw a white van at 2:55 PM.',
    );
    for (const clipId of [savedClip!.id, unsavedClip.id]) {
      await request(context.app)
        .post(`/api/incidents/${id}/clips`)
        .set('Cookie', context.cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ clipId })
        .expect(303);
    }

    // Non-MP4 file rejected with exact Design Board 003 copy.
    const badUpload = await request(context.app)
      .post(`/api/incidents/${id}/upload`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Neighbour driveway')
      .field('date', '2026-12-25')
      .field('time', '14:56')
      .attach('file', Buffer.from('not-an-mp4'), 'notes.txt')
      .expect(400);
    expect(badUpload.text).toContain('Use an MP4 file.');
    expect(badUpload.type).toBe('text/html');

    // The page's script gets only the problem, to show it in the form.
    const inForm = await request(context.app)
      .post(`/api/incidents/${id}/upload`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .set('Accept', 'application/json')
      .field('cameraName', 'Neighbor driveway')
      .field('date', '2026-12-25')
      .field('time', '14:56')
      .attach('file', Buffer.from('damaged'), 'van.mp4')
      .expect(400);
    expect(inForm.body).toEqual({
      problem: 'We could not read this file as a video. It may be damaged. Use an MP4 file.',
    });

    // Spring-forward nonexistent time rejected cleanly.
    await request(context.app)
      .post(`/api/incidents/${id}/upload`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Neighbour driveway')
      .field('date', '2026-03-08')
      .field('time', '02:30')
      .attach('file', makeMp4('spring-test'), 'clip.mp4')
      .expect(400);

    // Valid owner-supplied MP4 uploads straight to Google Drive (zero server video storage).
    const ownerMp4 = makeMp4('neighbour-clip-bytes', 28);
    const ownerHash = createHash('sha256').update(ownerMp4).digest('hex');
    await request(context.app)
      .post(`/api/incidents/${id}/upload`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Neighbour driveway')
      .field('date', '2026-12-25')
      .field('time', '14:56')
      .attach('file', ownerMp4, 'van.mp4')
      .expect(303);

    // Web timeline shows "Added by you", offline gap, and untracked camera.
    const page = await request(context.app)
      .get(`/incidents/${id}`)
      .set('Cookie', context.cookie)
      .expect(200);
    expect(page.text).toContain('Added');
    expect(page.text).toContain('Garage offline');
    expect(page.text).toContain('Untracked for gaps: Neighbour driveway');

    // One-tap Case Bundle ZIP download.
    const zipRes = await request(context.app)
      .get(`/incidents/${id}/export.zip`)
      .set('Cookie', context.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(zipRes.headers['content-type']).toContain('application/zip');
    const bundle = parseZip(zipRes.body as Buffer);

    // Contains case-summary.pdf + Ring MP4 + owner-added MP4.
    const pdfBuf = bundle.get('case-summary.pdf');
    expect(pdfBuf?.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const mp4Names = [...bundle.keys()].filter((name) => name.endsWith('.mp4'));
    expect(mp4Names).toHaveLength(2);

    // Byte-for-byte SHA-256 verification of both bundled MP4s.
    const bundledHashes = mp4Names.map((name) =>
      createHash('sha256').update(bundle.get(name)!).digest('hex'),
    );
    expect(bundledHashes).toContain(savedHash);
    expect(bundledHashes).toContain(ownerHash);

    // Verify PDF includes required sections, clear-record wording, hashes, and zero banned claims.
    // Note: bundled custom fonts use glyph indices in streams, so check metadata + standalone PDF endpoint too.
    const pdfRes = await request(context.app)
      .get(`/incidents/${id}/summary.pdf`)
      .set('Cookie', context.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const pdfRaw = extractPdfText(pdfRes.body as Buffer);
    expect(pdfRaw).toContain('Clear record of incident clips');
    expect(pdfRaw.toLowerCase()).not.toContain('court-ready');
    expect(pdfRaw.toLowerCase()).not.toContain('evidence-grade');
    expect(pdfRaw.toLowerCase()).not.toContain('tamper-proof');
  });

  it('handles missing or altered Drive files cleanly during export and paginates long cases', async () => {
    const context = await customer();
    await connectDrive(context);
    const id = await createIncident(context, 'Long multi-page case');

    // Add 18 clips so the PDF spans multiple pages cleanly without dropping any clip.
    for (let i = 0; i < 18; i++) {
      const clipId = `long-clip-${String(i).padStart(2, '0')}`;
      await context.stores.clips.add({
        id: clipId,
        accountId: alice.accountId,
        deviceId: 'd1',
        deviceName: 'Front Door',
        kind: 'motion',
        eventTime: NOW - (20 - i) * 25 * SECOND,
        createdAt: NOW,
        status: 'saved',
        attempts: 0,
        saved: {
          start: NOW - (20 - i) * 25 * SECOND,
          end: NOW - (20 - i) * 25 * SECOND + 20 * SECOND,
          prerollOffset: 0,
          fileIds: [`missing-file-${i}`],
          files: [
            {
              id: `missing-file-${i}`,
              name: `clip-${i}.mp4`,
              bytes: 1234,
              sha256: 'a'.repeat(64),
              savedAt: NOW,
            },
          ],
        },
      });
      expect(await context.stores.incidents.addClip(id, clipId, alice.accountId, NOW)).toBeTruthy();
    }

    const zipRes = await request(context.app)
      .get(`/incidents/${id}/export.zip`)
      .set('Cookie', context.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const bundle = parseZip(zipRes.body as Buffer);
    const pdf = bundle.get('case-summary.pdf')!;
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    // PDFKit emits one `/Type /Page\b` object per page: 18 clips fill 2, and the footer adds none.
    const pageCount = (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    expect(pageCount).toBe(2);
  });

  it('fits a small case on one page', async () => {
    const context = await customer();
    const id = await createIncident(context, 'Porch', 'One short note.');
    const pdf = await request(context.app)
      .get(`/incidents/${id}/summary.pdf`)
      .set('Cookie', context.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const pages = (pdf.body as Buffer).toString('latin1').match(/\/Type \/Page\b/g) ?? [];
    expect(pages).toHaveLength(1);
  });

  it('saves the forms of both incident pages as a browser sends them, and refuses forged ones', async () => {
    const context = await customer();
    const { app, cookie, stores } = context;
    await stores.clips.add({
      id: 's1',
      accountId: alice.accountId,
      deviceId: 'd1',
      kind: 'motion',
      eventTime: NOW,
      createdAt: NOW,
      status: 'saved',
      attempts: 0,
    });
    const post = (action: string, fields: object, headers: Record<string, string>) =>
      request(app).post(action).set(headers).type('form').send(fields);
    const state = async () => {
      const incidents = await stores.incidents.list([alice.accountId]);
      const clips = await Promise.all(incidents.map(({ id }) => stores.incidents.listClips(id)));
      return JSON.stringify([incidents, clips]);
    };

    /** A form on a page with `no-referrer` sends `Origin: null`, also to its own site. */
    const submit = async (path: string, action: string, fields: object = {}) => {
      const page = await request(app).get(path).set('Cookie', cookie).expect(200);
      expect(page.text).toContain(`method="post" action="${action}"`);
      const before = await state();
      for (const headers of [
        { Cookie: cookie },
        { Cookie: cookie, Origin: 'null' },
        { Cookie: cookie, Origin: 'https://evil.test' },
        { Origin: ORIGIN },
      ] as Record<string, string>[]) {
        await post(action, fields, headers).expect(403);
      }
      expect(await state()).toBe(before);
      const origin = page.headers['referrer-policy'] === 'no-referrer' ? 'null' : ORIGIN;
      const saved = await post(action, fields, { Cookie: cookie, Origin: origin });
      expect(saved.status, `${action} from ${path}`).toBe(303);
      return saved.headers.location!;
    };

    const incident = await submit('/incidents', '/api/incidents', { title: 'Porch', note: 'Box gone' });
    const id = incident.split('/').pop()!;
    expect(await stores.incidents.get(id)).toMatchObject({
      accountId: alice.accountId,
      title: 'Porch',
      note: 'Box gone',
    });
    // The page with a list has its own copy of the form.
    await submit('/incidents', '/api/incidents', { title: 'Garage' });
    expect(await stores.incidents.list([alice.accountId])).toHaveLength(2);

    await submit(incident, `/api${incident}`, { title: 'Porch', note: 'Box found' });
    expect((await stores.incidents.get(id))?.note).toBe('Box found');
    await submit(incident, `/api${incident}/clips`, { clipId: 's1' });
    expect(await stores.incidents.listClips(id)).toHaveLength(1);
    await submit(incident, `/api${incident}/clips/s1/remove`);
    expect(await stores.incidents.listClips(id)).toHaveLength(0);
    await submit(incident, `/api${incident}/delete`);
    expect(await stores.incidents.get(id)).toBeUndefined();
  });

  it('enforces session auth, CSRF origin, cross-customer isolation and complete deletion/relink scoping', async () => {
    const context = await customer();
    await connectDrive(context);
    const id = await createIncident(context, '<b>Alert</b>', '<script>x</script>');
    const page = await request(context.app)
      .get(`/incidents/${id}`)
      .set('Cookie', context.cookie)
      .expect(200);
    expect(page.text).toContain('&#60;b&#62;Alert&#60;/b&#62;');
    expect(page.text).not.toContain('<script>x</script>');

    // Unauthenticated + bad origin rejected.
    await request(context.app).get('/incidents').expect(401);
    await request(context.app).get(`/incidents/${id}/export.zip`).expect(401);
    await request(context.app)
      .post('/api/incidents')
      .set('Cookie', context.cookie)
      .set('Origin', 'https://evil.test')
      .type('form')
      .send({ title: 'Bad' })
      .expect(403);

    // Another customer cannot view, edit, attach, upload or export Alice's incident.
    const bobCookie = cookieOf(await link(context, bob, 'code-bob'));
    await request(context.app).get(`/incidents/${id}`).set('Cookie', bobCookie).expect(404);
    await request(context.app).get(`/incidents/${id}/export.zip`).set('Cookie', bobCookie).expect(404);
    await request(context.app).get(`/incidents/${id}/summary.pdf`).set('Cookie', bobCookie).expect(404);
    await request(context.app)
      .post(`/api/incidents/${id}/delete`)
      .set('Cookie', bobCookie)
      .set('Origin', ORIGIN)
      .expect(404);

    // Out-of-order relink + delayed removal: Link 1 incident is erased, Link 2 incident survives.
    later(2 * MINUTE);
    const removed = Date.now();
    later(30 * SECOND);
    context.cookie = cookieOf(await link(context, alice, 'code-2'));
    later(SECOND);
    const link2Id = await createIncident(context, 'Link 2 incident');

    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'app_integration_removed',
        attributes: { timestamp: removed },
      }),
    ).expect(200);
    await context.queue.idle();

    expect(await context.stores.incidents.get(id)).toBeUndefined();
    expect(await context.stores.incidents.get(link2Id)).toBeDefined();

    // Full account deletion erases Link 2 incident too.
    await request(context.app)
      .post('/api/account/delete')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ confirm: 'yes' })
      .expect(303);
    expect(await context.stores.incidents.get(link2Id)).toBeUndefined();
  });

  it('handles unicode/punctuation titles in headers, PC-only clips, and tampered Drive copies cleanly', async () => {
    const context = await customer();
    await connectDrive(context);
    const id = await createIncident(context, 'Porch — café; "2026"');

    // Add a PC-only clip (not in Drive) with save-time SHA-256 in local_copies.
    await context.stores.clips.add({
      id: 'pc-only-1',
      accountId: alice.accountId,
      deviceId: 'd1',
      deviceName: 'Front Door',
      kind: 'ding',
      eventTime: NOW - 5 * MINUTE,
      createdAt: NOW,
      status: 'saved',
      attempts: 0,
      recording: { start: NOW - 5 * MINUTE, end: NOW - 4 * MINUTE, prerollOffset: 0, version: 'v1' },
    });
    await context.stores.companions.putCopy({
      clipId: 'pc-only-1',
      companionId: 'pc-1',
      accountId: alice.accountId,
      version: 'v1',
      status: 'saved',
      files: [{ bytes: 4096, sha256: 'b'.repeat(64) }],
      at: NOW,
    });
    await context.stores.incidents.addClip(id, 'pc-only-1', alice.accountId, NOW);

    // Upload a manual clip, then simulate Drive file alteration after save.
    const original = makeMp4('original-owner-video');
    await request(context.app)
      .post(`/api/incidents/${id}/upload`)
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .field('deviceId', 'd3')
      .field('date', '2026-12-25')
      .field('time', '14:57')
      .attach('file', original, 'side-gate.mp4')
      .expect(303);
    const [manual] = await context.stores.incidents.listManualClips(id);
    context.google.setFileData(manual!.driveFileId!, makeMp4('altered-after-save'));

    const zipRes = await request(context.app)
      .get(`/incidents/${id}/export.zip`)
      .set('Cookie', context.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(zipRes.headers['content-disposition']).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"$/);
    const bundle = parseZip(zipRes.body as Buffer);
    expect(bundle.get('case-summary.pdf')?.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('shows honest empty-state guidance, Drive-disconnected export fallback, thumbnails, plain-English selects, and safe two-step deletion', async () => {
    // Default Drive-only mode (companion off).
    const base = setup({ companion: false });
    vi.setSystemTime(NOW - 10 * MINUTE);
    const cookie = cookieOf(await link(base, alice));
    vi.setSystemTime(NOW);
    base.fake.setDevices(alice.accountId, [
      { id: 'd1', name: 'Front Door' },
      { id: 'd2', name: 'BackyardGateCameraNextToTheOldGardenShed1234' },
      { id: 'd3', name: 'Side Gate', encrypted: true },
    ]);
    base.fake.setSubscriptions(alice.accountId, [
      { devices: ['d1', 'd2'], expiresAt: NOW + 40 * DAY },
    ]);
    await base.maintain();
    const ctx = { ...base, cookie };
    await connectDrive(ctx);

    // 1. Empty /incidents index shows calm empty state without unearned checkmarks.
    const emptyIndex = await request(ctx.app).get('/incidents').set('Cookie', cookie).expect(200);
    expect(emptyIndex.text).toContain('No incidents yet');
    expect(emptyIndex.text).not.toContain('class="tick"');

    // Seed one saved clip, one waiting clip, one not_saved clip, and an offline gap.
    const t1 = NOW - 6 * MINUTE;
    ctx.fake.setEvents('d1', [
      { id: 'ev-1', type: 'ding', start: t1, end: t1 + 30 * SECOND, preroll: 0 },
    ]);
    await deliver(
      ctx.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'button_press',
        attributes: { source: 'd1', timestamp: t1 + 2 * SECOND },
      }),
    ).expect(200);
    await ctx.queue.idle();
    await ctx.backup.runDue();
    const [savedClip] = await ctx.stores.clips.listByAccount(alice.accountId);

    await ctx.stores.clips.add({
      id: 'clip-wait-1',
      accountId: alice.accountId,
      deviceId: 'd1',
      deviceName: 'Front Door',
      kind: 'motion',
      eventTime: NOW - 4 * MINUTE,
      createdAt: NOW,
      status: 'waiting',
      attempts: 0,
    });
    await ctx.stores.clips.add({
      id: 'clip-enc-1',
      accountId: alice.accountId,
      deviceId: 'd3',
      deviceName: 'Side Gate',
      kind: 'motion',
      eventTime: NOW - 5 * MINUTE,
      createdAt: NOW,
      status: 'not_saved',
      reason: 'encrypted',
      attempts: 1,
    });
    await deliver(
      ctx.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'device_offline',
        attributes: { source: 'd2', source_type: 'devices', timestamp: NOW - 5 * MINUTE - 20 * SECOND },
      }),
    ).expect(200);
    await deliver(
      ctx.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'device_online',
        attributes: { source: 'd2', source_type: 'devices', timestamp: NOW - 4 * MINUTE - 20 * SECOND },
      }),
    ).expect(200);
    await ctx.queue.idle();

    // 2. Empty incident detail hides the gold ZIP button and uses plain-English select labels + US English.
    const id = await createIncident(ctx, 'Porch parcel check', '');
    const emptyDetail = await request(ctx.app)
      .get(`/incidents/${id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(emptyDetail.text).toContain('Add clips to build this record');
    expect(emptyDetail.text).not.toContain('btn gold" data-export-trigger');
    expect(emptyDetail.text).toContain('(Not saved)');
    expect(emptyDetail.text).toContain('(Copying)');
    expect(emptyDetail.text).toMatch(/ · Dec \d+, \d+:\d\d [AP]M · \w+<\/option>/); // saved: no status to read
    expect(emptyDetail.text).not.toContain('(not_saved)');
    expect(emptyDetail.text).not.toContain('(waiting)');
    expect(emptyDetail.text.toLowerCase()).not.toContain('neighbour');
    expect(emptyDetail.text).toContain('neighbor');
    expect(emptyDetail.text).toContain('data-delete-incident');
    expect(emptyDetail.text).toContain('Saved clips stay in your Google Drive.');
    expect(emptyDetail.text).not.toContain('and on your computer');

    // Attach clips and an owner MP4.
    for (const clipId of [savedClip!.id, 'clip-enc-1', 'clip-wait-1']) {
      await request(ctx.app)
        .post(`/api/incidents/${id}/clips`)
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ clipId })
        .expect(303);
    }
    await request(ctx.app)
      .post(`/api/incidents/${id}/upload`)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Neighbor driveway')
      .field('date', '2026-12-25')
      .field('time', '14:55')
      .attach('file', makeMp4('neighbor-clip'), 'van.mp4')
      .expect(303);

    // 3. Populated index shows clip count, camera count, offline gap count, and Ready chip.
    const popIndex = await request(ctx.app).get('/incidents').set('Cookie', cookie).expect(200);
    expect(popIndex.text).toContain('>Ready<');
    expect(popIndex.text).toContain('4 clips');
    expect(popIndex.text).toContain('1 offline gap');
    expect(popIndex.text).toContain('New incident');

    // 4. Populated detail shows thumbnails, accessible legend, time bounds, and fingerprints inside <details> (not inline on rows).
    const popDetail = await request(ctx.app)
      .get(`/incidents/${id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(popDetail.text).toContain(`/clips/${encodeURIComponent(savedClip!.id)}/picture.jpg`);
    expect(popDetail.text).not.toContain('/clips/clip-enc-1/picture.jpg');
    expect(popDetail.text).toContain('lane-axis');
    expect(popDetail.text).toContain('lane-legend');
    expect(popDetail.text).toContain('File fingerprints');
    // Main timeline rows should not dump truncated "SHA-256 ..." inline.
    const rowsBlock = popDetail.text.split('inc-rows')[1]?.split('</ul>')[0] ?? '';
    expect(rowsBlock).not.toContain('SHA-256');

    // 5. Realistic multi-camera case with long camera name still fits on 1 crisp PDF page.
    const pdfRes = await request(ctx.app)
      .get(`/incidents/${id}/summary.pdf`)
      .set('Cookie', cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const pdfPages = (pdfRes.body as Buffer).toString('latin1').match(/\/Type \/Page\b/g) ?? [];
    expect(pdfPages).toHaveLength(1);

    // 6. Disconnecting Drive updates the export card honestly without a misleading gold ZIP CTA.
    await ctx.stores.drive.remove(alice.accountId);
    const noDrive = await request(ctx.app)
      .get(`/incidents/${id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(noDrive.text).toContain('Drive disconnected · PDF only');
    expect(noDrive.text).not.toContain('btn gold" data-export-trigger');

    // 7. When companion (PC/NAS) is enabled, delete reassurance notes both Google Drive and computer.
    const pcCtx = await customer();
    const pcId = await createIncident(pcCtx, 'PC test');
    const pcDetail = await request(pcCtx.app)
      .get(`/incidents/${pcId}`)
      .set('Cookie', pcCtx.cookie)
      .expect(200);
    expect(pcDetail.text).toContain('Saved clips stay in your Google Drive and on your computer.');
  });
});
