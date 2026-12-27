/** Whole service, with synthetic Ring footage, fake storage and a real SQLite database. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SECOND_LOOK_MS } from '../src/cloud/deletions.js';
import { loadCloudConfig } from '../src/config.js';
import type { EmailMessage } from '../src/email/ses.js';
import { openSqliteStores } from '../src/store/sqlite.js';
import { createFakeGoogle } from './helpers/fakeGoogle.js';
import { createFakeRing, fakeMp4 } from './helpers/fakeRing.js';
import { createFakeS3 } from './helpers/fakeS3.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, emulator, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const { accountId } = alice;
const bob = { accountId: 'ava1.ring.account.bob', email: 'bob@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const video = (at: number) => fakeMp4(`d1|${at - 30_000}|25000|sound`);
const folders: string[] = [];
const open = new Set<ReturnType<typeof openSqliteStores>>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  for (const db of open) db.close();
  open.clear();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function world({
  enabled = true,
  bytesPerCamera = 20e9,
  path = ':memory:',
  s3 = createFakeS3('everkeep-clips', { versioned: true, page: 2 }),
} = {}) {
  const fake = createFakeRing();
  const google = createFakeGoogle();
  const stores = openSqliteStores(path);
  open.add(stores);
  const mail: EmailMessage[] = [];
  const cloud = loadCloudConfig({
    CLOUD_S3_BUCKET: 'everkeep-clips',
    CLOUD_KMS_KEY_ID: 'key-1',
    AWS_REGION: 'us-east-2',
    AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
    AWS_SECRET_ACCESS_KEY: 'secret',
    ...(enabled && { EVERKEEP_CLOUD_ENABLED: 'true' }),
  })!;
  cloud.limits.bytesPerCamera = bytesPerCamera;
  const fetch: typeof globalThis.fetch = (input, init) => {
    const { hostname } = new URL(input instanceof Request ? input.url : input);
    if (hostname === s3.host) return s3.fetchImpl(input, init);
    return hostname.endsWith('googleapis.com') ? google.fetch(input, init) : fake.fetch(input, init);
  };
  const options = {
    fake, google, stores, fetch, cloudStorage: cloud, companion: true,
    emailTransport: {
      async send(message: EmailMessage) {
        mail.push(message);
        return { messageId: String(mail.length) };
      },
    },
  };
  const context = setup(options);
  return { ...context, cloud: context.everkeepCloud!, mail, s3 };
}

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;
async function customer(options?: Parameters<typeof world>[0]) {
  const context = world(options);
  vi.setSystemTime(NOW - MINUTE);
  const cookie = cookieOf(await link(context, alice));
  vi.setSystemTime(NOW);
  context.fake.setDevices(accountId, [{ id: 'd1', name: 'Front Door', hasSound: true }]);
  context.fake.setSubscriptions(accountId, [{ devices: ['d1'], expiresAt: NOW + 365 * DAY }]);
  await context.billing.reconcile(accountId);
  return { ...context, cookie };
}
type Customer = Awaited<ReturnType<typeof customer>>;
const get = (c: Customer, path: string) => request(c.app).get(path).set('Cookie', c.cookie);
const post = (c: Customer, path: string, body: object = { accountId }) =>
  request(c.app).post(path).set('Cookie', c.cookie).set('Origin', ORIGIN).type('form').send(body);

async function drive(c: Customer) {
  const start = await post(c, '/api/drive/connect', { accountId, timeZone: 'America/Chicago' }).expect(303);
  const state = new URL(start.headers.location!).searchParams.get('state')!;
  c.google.addCode('google-code');
  await get(c, '/api/drive/callback').query({ state, code: 'google-code' }).expect(303);
}

async function record(c: Customer, type: 'motion' | 'ding' = 'motion') {
  const start = Date.now() - 30_000;
  c.fake.setEvents('d1', [{ id: `event-${start}`, type, start, end: start + 25_000, preroll: 0 }]);
  const body = ringPayload({
    accountId,
    type: type === 'ding' ? 'button_press' : 'motion_detected',
    attributes: { source: 'd1', timestamp: start + 5000 },
  });
  await deliver(c.app, body).expect(200);
  await c.queue.idle();
  await c.backup.runDue();
  later(6 * MINUTE);
  await c.backup.runDue(); // Ring may have revised it. There must still be only one file.
  return (await c.stores.clips.listByAccount(accountId)).find((r) => r.eventTime === start + 5000)!;
}

function pageOf(html: string) {
  const { document } = new Window();
  document.write(html);
  return document;
}

async function saved(options?: Parameters<typeof world>[0]) {
  const c = await customer(options);
  await post(c, '/api/cloud/start', { accountId, timeZone: 'America/Chicago' }).expect(303);
  const clip = await record(c);
  expect(clip.status).toBe('saved');
  return { ...c, clip, key: clip.cloud!.fileIds[0]!, play: `/clips/${clip.id}/video` };
}

describe('Everkeep cloud as a destination', () => {
  it('stays off by default even with storage configured', async () => {
    const c = await customer({ enabled: false });
    expect(c.cloud.enabled).toBe(false);
    expect(await c.cloud.connect(accountId)).toBe(false);
    await post(c, '/api/cloud/start', { accountId, timeZone: 'UTC' }).expect(403);
    expect((await get(c, '/clips')).text).not.toContain('Everkeep cloud');
    await record(c);
    expect(c.s3.calls).toEqual([]);
  });

  it('never sends a Drive or PC-only customer to the bucket', async () => {
    const c = await customer();
    await drive(c);
    expect((await record(c)).saved).toBeDefined();
    expect(c.google.videos()).toHaveLength(1);
    expect(c.s3.calls).toEqual([]);

    const pc = await customer();
    const start = await request(pc.app).post('/api/companion/pair/start').send({ name: 'My PC' }).expect(201);
    await post(pc, '/api/companion/approve', {
      accountId, code: start.body.code, timeZone: 'America/Chicago',
    }).expect(200);
    const poll = await request(pc.app).post('/api/companion/pair/poll').send({ secret: start.body.secret }).expect(200);
    expect((await record(pc)).reason).toBe('waiting_for_pc');
    await request(pc.app).get('/api/companion/jobs').set('Authorization', `Bearer ${poll.body.token}`).expect(200);
    expect(pc.s3.calls).toEqual([]);
    expect(pc.google.videos()).toHaveLength(0);
  });

  it('finds a missed recording when the owner chooses cloud without Drive or a PC', async () => {
    const c = await customer();
    c.fake.setEvents('d1', [
      { id: 'missed', type: 'motion', start: NOW, end: NOW + 25_000, preroll: 0 },
    ]);
    later(30 * MINUTE);
    const body = { accountId, timeZone: 'UTC' };
    await post(c, '/api/cloud/start', body).set('Origin', 'https://other.test').expect(403);
    expect(await c.stores.cloud.get(accountId)).toBeUndefined();
    await post(c, '/api/cloud/start', body).expect(303);
    await c.checkConnected();
    await c.backup.runDue();
    expect(await c.stores.clips.listByAccount(accountId)).toMatchObject([
      { eventId: 'missed', status: 'saved' },
    ]);
    expect(c.s3.held()).toBe(1);
    expect(c.google.videos()).toHaveLength(0);
  });

  it('saves in both places from a single Ring download, without duplicate files', async () => {
    const c = await customer();
    await drive(c);
    await c.cloud.connect(accountId);
    const clip = await record(c);
    expect(clip.saved?.fileIds).toHaveLength(1);
    expect(clip.cloud?.fileIds).toHaveLength(1);
    expect(c.fake.calls('POST', '/v1/devices/d1/media/video/download')).toHaveLength(1);
    expect(c.google.videos()[0]!.data).toEqual(video(NOW));
    expect(c.s3.held()).toBe(1);
    expect(c.s3.files().get(clip.cloud!.fileIds[0]!)!.data).toEqual(video(NOW));
  });

  it('plays and downloads by short links only for the owner, even after stopping new saves', async () => {
    const c = await saved();
    await post(c, '/api/cloud/stop').expect(303);
    expect((await get(c, '/clips').expect(200)).text).toContain(c.play);
    for (const download of [false, true]) {
      const res = await get(c, c.play + (download ? '?download=1' : '')).expect(302);
      const url = new URL(res.headers.location!);
      expect(url.hostname).toBe(c.s3.host);
      expect(url.pathname).toBe(`/${c.key}`);
      expect(url.searchParams.has('response-content-disposition')).toBe(download);
      expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
      expect(url.searchParams.has('X-Amz-Signature')).toBe(true);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(Buffer.from(await (await c.s3.fetchImpl(url)).arrayBuffer())).toEqual(video(NOW));
    }
    await get(c, c.play + '?part=2').expect(404);
    await request(c.app).get(c.play).expect(401);
    const other = { ...c, cookie: cookieOf(await link(c, bob, 'code-bob')) };
    await get(other, c.play).expect(404);
    await get(other, c.play + '?download=1').expect(404);
    await post(other, `/api/clips/${c.clip.id}/delete`).expect(404);
    expect(await c.cloud.link(bob.accountId, c.key)).toBeUndefined();
    expect(c.s3.held()).toBe(1);
  });

  it.each([true, false])('names the places an incident can use, with the switch on: %s', async (enabled) => {
    const c = await customer({ enabled });
    const made = await post(c, '/api/incidents', { title: 'Side gate' }).expect(303);
    const page = (await get(c, made.headers.location!).expect(200)).text;
    if (enabled) {
      expect(page).toContain('First choose where your clips go.');
      expect(page).toContain('Choose a place');
      expect(page).not.toContain('Connect Google Drive');
    } else {
      expect(page).toContain('Clips and your own MP4s are kept in your Google Drive.');
      expect(page).toContain('Connect Google Drive');
      expect(page).not.toContain('Everkeep cloud');
    }
  });

  it('saves an added MP4 with the incident and erases it when removed', async () => {
    const c = await saved();
    const made = await post(c, '/api/incidents', { title: 'Side gate' }).expect(303);
    const id = made.headers.location!.split('/').at(-1)!;
    const data = fakeMp4('synthetic upload');
    await request(c.app).post(`/api/incidents/${id}/upload`)
      .set('Cookie', c.cookie).set('Origin', ORIGIN)
      .field('cameraName', 'Neighbour').field('date', '2026-12-25').field('time', '14:56')
      .attach('file', data, 'van.mp4').expect(303);
    const [manual] = await c.stores.incidents.listManualClips(id);
    expect(c.s3.files().get(manual!.cloudFileId!)?.data).toEqual(data);
    expect((await c.cloud.summary(accountId)).usedBytes).toBe(video(NOW).length + data.length);
    await post(c, `/api/incidents/${id}/manual/${manual!.id}/remove`, {}).expect(303);
    await c.cloud.idle();
    expect(c.s3.held()).toBe(1);
    expect(c.s3.files().has(c.key)).toBe(true);
  });

  it('retries a failed upload without using space twice or replacing a good Drive copy', async () => {
    const c = await customer();
    await drive(c);
    await c.cloud.connect(accountId);
    c.s3.state.fail = (method) => method === 'PUT' ? new Response('', { status: 403 }) : undefined;
    const first = await record(c);
    expect(first.saved?.fileIds).toHaveLength(1);
    expect(first.cloud).toBeUndefined();
    expect((await c.cloud.summary(accountId)).usedBytes).toBe(0);
    c.s3.state.fail = undefined;
    later(10 * MINUTE);
    await c.backup.runDue();
    expect(c.s3.held()).toBe(1);
    expect((await c.cloud.summary(accountId)).usedBytes).toBe(video(NOW).length);
    expect(c.google.videos()).toHaveLength(1);
    const final = await c.stores.clips.get(first.id);
    expect(final?.saved).toEqual(first.saved);
    expect(final?.cloud?.fileIds).toHaveLength(1);
  });

  it('includes a cloud-only clip with sound in an incident and protects it from Keep clips', async () => {
    const c = await saved();
    const res = await post(c, '/api/incidents', { title: 'Porch', clipId: c.clip.id }).expect(303);
    const path = res.headers.location!;
    const page = await get(c, path).expect(200);
    const zip = await get(c, `${path}/export.zip`).buffer(true).parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((zip.body as Buffer).includes(video(NOW))).toBe(true);

    const old = await record(c);
    const owner = (await c.stores.users.findByEmail(alice.email))!;
    await c.stores.users.setKeepMonths(owner.id, 3);
    later(110 * DAY);
    await c.billing.reconcile(accountId);
    await c.keep.runDue();
    await c.cloud.idle();
    expect(c.s3.files().has(c.key)).toBe(true);
    expect(c.s3.files().has(old.cloud!.fileIds[0]!)).toBe(false);
    expect(page.text).toContain(c.play);
  });
});

describe('monthly space and billing', () => {
  it('fills pooled space, warns once, leaves presses and manual saves available, then resets', async () => {
    const c = await customer({ bytesPerCamera: video(NOW).length });
    c.fake.setSubscriptions(accountId, [
      { devices: ['d1', 'd2'], expiresAt: NOW + 40 * DAY },
      { devices: ['d2'], expiresAt: NOW + 40 * DAY },
    ]);
    await c.billing.reconcile(accountId);
    await c.cloud.connect(accountId);
    await record(c);
    expect(await c.cloud.summary(accountId)).toMatchObject({
      state: 'saving', usedBytes: video(NOW).length, percent: 50,
    });
    await record(c);
    expect((await c.cloud.summary(accountId)).state).toBe('full');
    await c.cloud.checkPlan(accountId);
    await c.cloud.checkPlan(accountId);
    expect(c.mail.filter((m) => m.subject.includes('Monthly space used'))).toHaveLength(1);
    const missed = await record(c);
    expect(missed).toMatchObject({ status: 'not_saved', reason: 'month_used' });
    expect(c.s3.held()).toBe(2);
    expect(c.fake.calls('POST', '/v1/devices/d1/media/video/download')).toHaveLength(2);
    expect((await record(c, 'ding')).status).toBe('saved');
    expect(c.s3.held()).toBe(3);

    // Ring still lists this motion. Only the owner may request a manual save.
    c.fake.setEvents('d1', [{
      id: missed.eventId!, type: 'motion', start: missed.eventTime - 5000,
      end: missed.eventTime + 20_000, preroll: 0,
    }]);
    const other = { ...c, cookie: cookieOf(await link(c, bob, 'code-bob')) };
    const data = { clipId: missed.id };
    await post(other, '/api/cloud/save', data).expect(400);
    await post(c, '/api/cloud/save', data).expect(303);
    await c.backup.runDue();
    expect((await c.stores.clips.get(missed.id))?.cloud?.fileIds).toHaveLength(1);
    expect(c.s3.held()).toBe(4);
    vi.setSystemTime(Date.parse('2027-01-01T00:00:00Z'));
    expect(await c.cloud.summary(accountId)).toMatchObject({ state: 'saving', usedBytes: 0 });
    expect((await record(c)).status).toBe('saved');
    expect(c.s3.held()).toBe(5);
  });

  it('warns once at 80% before there is any gap', async () => {
    const c = await customer({ bytesPerCamera: 5 * video(NOW).length });
    await c.cloud.connect(accountId);
    for (let i = 0; i < 3; i++) await record(c);
    await c.cloud.checkPlan(accountId);
    expect(c.mail).toHaveLength(0);
    await record(c);
    expect(await c.cloud.summary(accountId)).toMatchObject({ state: 'almost_full', percent: 80 });
    await Promise.all([c.cloud.checkPlan(accountId), c.cloud.checkPlan(accountId)]);
    await record(c);
    await c.cloud.checkPlan(accountId);
    expect(c.mail).toHaveLength(1);
    expect(c.mail[0]).toMatchObject({ to: alice.email, subject: expect.stringContaining('80%') });
  });

  it('stops saving, sends one email, permits download for 30 days, then erases', async () => {
    const c = await saved();
    c.fake.setSubscriptions(accountId, []);
    await c.billing.reconcile(accountId);
    const until = Date.now() + 30 * DAY;
    await c.cloud.checkPlan(accountId);
    await c.cloud.checkPlan(accountId);
    expect(c.mail).toHaveLength(1);
    expect(c.mail[0]).toMatchObject({ to: alice.email, text: expect.stringContaining('Your plan ended') });
    expect(await c.cloud.summary(accountId)).toMatchObject({ state: 'plan_ended', deletesAt: until });
    expect(await c.cloud.destination.ready(accountId)).toBe(false);
    await record(c);
    expect(c.s3.held()).toBe(1);
    vi.setSystemTime(until - 1);
    await c.cloud.checkPlan(accountId);
    expect(await c.cloud.link(accountId, c.key)).toBeDefined();
    vi.setSystemTime(until);
    expect(await c.cloud.link(accountId, c.key)).toBeUndefined();
    await c.cloud.checkPlan(accountId);
    await c.cloud.idle();
    expect(c.s3.held()).toBe(0);
    expect(await c.stores.clips.get(c.clip.id)).toMatchObject({
      status: 'removed', removed: { why: 'plan_ended' },
    });
    expect(c.mail).toHaveLength(1);
  });

  it('plays clips in the hours before the end of a plan is noted', async () => {
    const c = await saved();
    c.fake.setSubscriptions(accountId, []);
    await c.billing.reconcile(accountId);
    expect((await c.cloud.summary(accountId)).limitBytes).toBe(0);
    expect((await c.stores.cloud.get(accountId))?.planEndedAt).toBeUndefined();
    await get(c, c.play).expect(302);
    later(31 * DAY);
    expect(await c.cloud.link(accountId, c.key)).toBeUndefined();
  });

  it('counts down no plan end and deletes nothing for it while the switch is off', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'everkeep-cloud-'));
    folders.push(folder);
    const path = join(folder, 'everkeep.db');
    const c = await saved({ path });
    c.fake.setSubscriptions(accountId, []);
    await c.billing.reconcile(accountId);
    await c.cloud.checkPlan(accountId);
    c.stores.close();
    open.delete(c.stores);
    const off = world({ path, s3: c.s3, enabled: false });
    later(60 * DAY);
    await off.cloud.checkPlan(accountId);
    await off.cloud.idle();
    expect(c.s3.held()).toBe(1);
    expect(off.mail).toHaveLength(0);
  });

  it('checks Ring again before erasure and keeps files on renewal', async () => {
    const c = await saved();
    c.fake.setSubscriptions(accountId, []);
    await c.billing.reconcile(accountId);
    await c.cloud.checkPlan(accountId);
    later(30 * DAY);
    c.fake.setSubscriptions(accountId, [{ devices: ['d1'], expiresAt: Date.now() + 45 * DAY }]);
    await c.cloud.checkPlan(accountId);
    await c.cloud.idle();
    expect(c.s3.held()).toBe(1);
    await c.cloud.checkPlan(accountId);
    expect((await c.cloud.summary(accountId)).state).toBe('saving');
    expect(await c.cloud.link(accountId, c.key)).toBeDefined();
    expect((await record(c)).status).toBe('saved');
  });
});

describe('the download page', () => {
  it('lists each clip as a row in the app, with every part of it', async () => {
    const c = await saved();
    const next = await record(c);
    await c.stores.clips.update({
      ...next, cloud: { ...next.cloud!, fileIds: [next.cloud!.fileIds[0]!, `${next.cloud!.fileIds[0]!}-2`] },
    });
    const document = pageOf((await get(c, '/cloud/download').expect(200)).text);
    expect(document.querySelector('.side-nav [aria-current="page"]')!.textContent).toBe('Clips');
    const rows = [...document.querySelectorAll('main .rows > li')].map((row) => ({
      camera: row.querySelector('.grow > strong')!.textContent,
      links: [...row.querySelectorAll('a')].map((a) => [a.firstChild!.textContent, a.getAttribute('href')]),
    }));
    expect(rows).toEqual([
      { camera: 'Front Door', links: [
        ['Download part 1', `/clips/${next.id}/video?download=1&part=1`],
        ['Download part 2', `/clips/${next.id}/video?download=1&part=2`],
      ] },
      { camera: 'Front Door', links: [['Download', `/clips/${c.clip.id}/video?download=1&part=1`]] },
    ]);
  });
});

describe('durable deletion', () => {
  it('asks once more before it deletes a clip', async () => {
    const c = await saved();
    const document = pageOf((await get(c, '/clips').expect(200)).text);
    const form = document.querySelector(`form[action="/api/clips/${c.clip.id}/delete"]`)!;
    const ask = form.closest('details')!;
    expect(ask.hasAttribute('open')).toBe(false);
    expect(ask.querySelector('summary')!.textContent).toBe('Delete from Everkeep cloud');
    expect(form.querySelector('button')!.textContent).toBe('Yes, delete clip');
  });

  it('deletes one clip, preserving the next clip and the anonymous confirmation', async () => {
    const c = await saved();
    const next = await record(c);
    const res = await post(c, `/api/clips/${c.clip.id}/delete`).expect(303);
    const path = res.headers.location!;
    expect(path).toMatch(/^\/deletions\//);
    await c.cloud.idle();
    expect(c.s3.files().has(c.key)).toBe(false);
    expect(c.s3.files().has(next.cloud!.fileIds[0]!)).toBe(true);
    await get(c, c.play).expect(404);
    later(SECOND_LOOK_MS);
    await c.cloud.runDeletions();
    const page = await request(c.app).get(path).expect(200);
    expect(page.text).toContain('Your video is deleted');
    expect(page.text).not.toContain(alice.email);
    expect(await c.stores.cloud.receipt(path.split('/').at(-1)!)).toMatchObject({
      reason: 'clip_deleted', objects: 1, doneAt: Date.now(),
    });
  });

  it('does not refill the monthly allowance by deleting all files and starting again', async () => {
    const c = await saved({ bytesPerCamera: video(NOW).length });
    await post(c, '/api/cloud/delete').expect(303);
    await c.cloud.idle();
    expect(c.s3.held()).toBe(0);
    await post(c, '/api/cloud/start', { accountId, timeZone: 'UTC' }).expect(303);
    expect((await c.cloud.summary(accountId)).state).toBe('full');
    expect((await record(c)).reason).toBe('month_used');
    expect(c.s3.held()).toBe(0);
  });

  it('removal from Ring erases all versions and unfinished uploads', async () => {
    const c = await saved();
    const file = `https://${c.s3.host}/${c.key}`;
    await c.s3.fetchImpl(file, { method: 'PUT', body: 'old version' });
    await c.s3.fetchImpl(file, { method: 'DELETE' });
    await c.s3.fetchImpl(file + '?uploads', { method: 'POST' });
    expect(c.s3.held()).toBe(4);
    await deliver(c.app, emulator.account(accountId, 'app_integration_removed')).expect(200);
    await c.queue.idle();
    await c.cloud.idle();
    expect(await c.stores.cloud.get(accountId)).toBeUndefined();
    expect(c.s3.held()).toBe(0);
  });

  it('survives restart after a failed purge, catches a late upload and confirms only when empty', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'everkeep-cloud-'));
    folders.push(folder);
    const path = join(folder, 'everkeep.db');
    const c = await saved({ path });
    const { s3 } = c;
    s3.state.fail = () => new Response('', { status: 403 });
    const res = await post(c, '/api/account/delete', { confirm: 'yes' }).expect(303);
    const receipt = new URL(res.headers.location!, ORIGIN).searchParams.get('receipt')!;
    expect(receipt).toBeTruthy();
    await c.cloud.idle();
    expect(s3.held()).toBe(1);
    expect(await c.stores.connections.get(accountId)).toBeUndefined();
    c.stores.close();
    open.delete(c.stores);

    // Even with new saves disabled, the next server must finish the request.
    s3.state.fail = undefined;
    const fresh = world({ path, s3, enabled: false });
    later(MINUTE);
    await fresh.cloud.runDeletions();
    expect(s3.held()).toBe(0);
    const check = () => request(fresh.app).get(`/deletions/${receipt}`).expect(200);
    expect((await check()).text).toContain('Deleting your video');
    await s3.fetchImpl(`https://${s3.host}/${c.key}`, { method: 'PUT', body: 'late' });
    later(SECOND_LOOK_MS);
    await fresh.cloud.runDeletions();
    expect(s3.held()).toBe(0);
    expect((await check()).text).toContain('Deleting your video');
    later(SECOND_LOOK_MS);
    await fresh.cloud.runDeletions();
    expect((await check()).text).toContain('Your video is deleted');
    expect(await fresh.stores.cloud.receipt(receipt)).toMatchObject({
      reason: 'account_deleted', objects: 2, doneAt: Date.now(),
    });
  });
});
