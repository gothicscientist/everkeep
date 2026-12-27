// Pictures of the choice where clips live, at 390 and 1280 px (and 320 px as a check).
// Uses the real Express app with in-process Ring/Google fakes from test/helpers. The clip pictures say SAMPLE.
// Everkeep cloud is the real one from src/cloud. Its bucket is test/helpers/fakeS3.ts, which this script
// also serves to Chrome under the bucket's own address, so nothing leaves this computer.
// Needs ffmpeg for the sample video and openssl for that address (both in PATH).
// Run: node capture.mjs <app checkout with node_modules> <output folder> [scene ...]
// Add --html to write only the HTML the server sends. Two checkouts can then be compared:
// with the cloud switched off, every "off-" scene has to be the same before and after.
// Add --live to walk through it with taps: choose, first clip, play, download, save by hand, delete, plan ended.
// Add "mobile" or "desktop" to walk one size. Two can then run side by side.
// Add --keys to answer the question with the keyboard and list what a screen reader is told.

import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
import { scene as drawScene } from '../pine-v4/parts.mjs';

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [scene ...]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const onlyHtml = argv.includes('--html');
const onlyKeys = argv.includes('--keys');
const onlyLive = argv.includes('--live');
const wanted = argv.slice(4).filter((part) => !part.startsWith('--'));
mkdirSync(out, { recursive: true });

// Fixed clock for deterministic dates across before/after runs.
const RealDate = Date;
let now = RealDate.parse('2026-12-01T14:00:00Z');
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return now;
  }
};

const require = createRequire(join(app, 'package.json'));
const { createServer: createVite } = await import(
  pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js'))
);
const request = require('supertest');
// Bind the fixture's public URL to the actual listening origin. Only the test
// cookie is supplied by this harness. Leave browser origin and referrer intact.
let current;
const server = createServer((req, res) => {
  req.headers.cookie = current.cookie;
  current.ctx.app(req, res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const local = `http://127.0.0.1:${server.address().port}`;
const vite = await createVite({
  plugins: [{
    name: 'capture-origin',
    transform(code, id) {
      if (id.endsWith('/test/helpers/setup.ts')) return code.replace('https://everkeep.test', local);
    },
  }],
  root: app,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});

const { setup, link, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { deliver, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');
const { createFakeRing } = await vite.ssrLoadModule('/test/helpers/fakeRing.ts');
const { createFakeGoogle } = await vite.ssrLoadModule('/test/helpers/fakeGoogle.ts');
const { createFakeS3 } = await vite.ssrLoadModule('/test/helpers/fakeS3.ts');
const { openSqliteStores } = await vite.ssrLoadModule('/src/store/sqlite.ts');
const { loadCloudConfig } = await vite.ssrLoadModule('/src/config.ts');

/** The server's own settings for Everkeep cloud. Off is how it is delivered: a bucket, and no switch. */
function storage(on) {
  const fake = createFakeRing();
  const google = createFakeGoogle();
  const s3 = createFakeS3('everkeep-clips', { versioned: true });
  const mail = [];
  return {
    fake, google, s3, mail,
    cloudStorage: loadCloudConfig({
      CLOUD_S3_BUCKET: 'everkeep-clips',
      CLOUD_KMS_KEY_ID: 'key-1',
      AWS_REGION: 'us-east-2',
      AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret',
      ...(on && { EVERKEEP_CLOUD_ENABLED: 'true' }),
    }),
    emailTransport: { send: async (message) => ({ messageId: String(mail.push(message)) }) },
    fetch: (input, init) => {
      const { hostname } = new URL(input instanceof globalThis.Request ? input.url : input);
      if (hostname === s3.host) return s3.fetchImpl(input, init);
      return hostname.endsWith('googleapis.com') ? google.fetch(input, init) : fake.fetch(input, init);
    },
  };
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const CAMERAS = [
  { id: 'front', name: 'Front Door' },
  { id: 'drive', name: 'Driveway' },
  { id: 'back', name: 'Backyard' },
  { id: 'garage', name: 'Garage' },
];
const at = (day, time) => RealDate.parse(`2026-12-${day}T${time}-05:00`);
const planEnds = at('31', '09:00:00');

/** The program for a computer, as an empty stand-in, so the page offers its downloads. */
function packages() {
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-packages-'));
  const version = '0.1.0';
  const listed = ['windows', 'macos-arm64', 'macos-x64', 'nas'].map((id) => {
    const filename = `Everkeep-${version}-${id === 'windows' ? 'windows-x64' : id}.zip`;
    const data = Buffer.from('sample');
    writeFileSync(join(folder, filename), data);
    return {
      id, version, filename, platform: id.split('-')[0],
      arch: id === 'nas' ? 'multi' : id === 'macos-arm64' ? 'arm64' : 'x64',
      bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'),
    };
  });
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ version, server: ORIGIN, packages: listed }));
  return folder;
}

async function linked({ plan = true, cameras = CAMERAS.slice(0, 2), ends = planEnds, pc = false, cloud = false, downloads = false } = {}) {
  now = at('01', '09:00:00');
  const { s3, mail, ...real } = storage(cloud);
  // In a file, so that this script can also reach what the app gives no way to set.
  const file = cloud && join(mkdtempSync(join(tmpdir(), 'everkeep-data-')), 'everkeep.db');
  const stores = openSqliteStores(file || ':memory:');
  const db = file && new DatabaseSync(file, { timeout: 5000 });
  const ctx = setup({ companion: pc, stores, ...real, ...(downloads && { companionPackagesDir: packages() }) });
  withPictures(ctx.fake);
  ctx.fake.setDevices(customer.accountId, cameras);
  if (plan) {
    ctx.fake.setSubscriptions(customer.accountId, [
      { devices: ['front', 'drive'], expiresAt: ends },
    ]);
  }
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  await ctx.stores.users.setTourSeen((await ctx.stores.users.findByEmail(customer.email)).id);
  await ctx.maintain();
  const post = (path, body = {}) =>
    request(ctx.app)
      .post(path)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send(body);
  const send = async (type, attributes) => {
    await deliver(ctx.app, ringPayload({ accountId: customer.accountId, type, attributes })).expect(
      200,
    );
    await ctx.queue.idle();
  };
  let serial = 0;
  const event = async (camera, start, seconds, kind = 'motion', subType) => {
    const end = start + seconds * SECOND;
    now = end + 20 * SECOND;
    ctx.fake.setEvents(camera, [{ id: `event-${(serial += 1)}`, type: kind, start, end, preroll: 0 }]);
    await send(kind === 'ding' ? 'button_press' : 'motion_detected', {
      source: camera,
      timestamp: start + 2 * SECOND,
      ...(subType && { sub_type: subType }),
    });
  };
  const work = async () => {
    now += MINUTE;
    await ctx.backup.runDue();
  };
  return { ctx, cookie, cameras, post, send, event, work, s3, mail, db };
}

async function connected(options = {}) {
  const house = await linked(options);
  const connect = await house
    .post('/api/drive/connect', { accountId: customer.accountId, timeZone: 'America/New_York' })
    .expect(303);
  house.ctx.google.addCode('google-code');
  await request(house.ctx.app)
    .get('/api/drive/callback')
    .set('Cookie', house.cookie)
    .query({ state: new URL(connect.headers.location).searchParams.get('state'), code: 'google-code' })
    .expect(303);
  return house;
}

async function populatedHome(options = {}) {
  const house = await connected({
    ...options,
    cameras: [
      { id: 'front', name: 'Front Door' },
      { id: 'drive', name: 'Driveway' },
      { id: 'back', name: 'Backyard' },
      { id: 'garage', name: 'Garage', encrypted: true },
    ],
  });
  for (const [camera, day, time, dur, kind, subType] of [
    ['front', '01', '09:12:04', 24, 'ding', undefined],
    ['drive', '01', '17:41:10', 38, 'motion', 'vehicle'],
    ['front', '02', '08:03:55', 19, 'motion', 'human'],
    ['drive', '02', '12:20:31', 42, 'motion', undefined],
    ['front', '02', '16:47:02', 27, 'motion', 'package_delivery'],
  ].sort((a, b) => at(a[1], a[2]) - at(b[1], b[2]))) {
    await house.event(camera, at(day, time), dur, kind, subType);
    await house.work();
    now += 10 * MINUTE;
    await house.ctx.backup.runDue();
  }
  // Driveway goes offline. Ring's camera list and its event must agree.
  house.ctx.fake.setDevices(
    customer.accountId,
    house.cameras.map((camera) => ({ ...camera, offline: camera.id === 'drive' })),
  );
  now = at('02', '17:15:05');
  await house.send('device_offline', {
    source: 'drive',
    source_type: 'devices',
    timestamp: at('02', '17:15:00'),
  });
  now = at('02', '18:00:00');
  return house;
}

/** The plan ran out two days ago, after five saved clips. */
async function ended() {
  const ends = at('08', '09:00:00');
  const house = await populatedHome({ ends });
  now = ends + 48 * 60 * MINUTE;
  house.ctx.fake.setSubscriptions(customer.accountId, []);
  await house.ctx.maintain();
  return house;
}
/** Something broke, and one more clip came in after that. */
async function broken(how) {
  const house = await populatedHome();
  if (how === 'full') house.ctx.google.setStorageFull(true);
  if (how === 'drive') house.ctx.google.withdrawAccess();
  if (how === 'ring') {
    house.ctx.fake.revokeAccessTokens();
    house.ctx.fake.revokeRefreshTokens();
  }
  await house.event('front', at('03', '11:15:20'), 30, 'motion', 'human');
  await house.work();
  return house;
}
async function firstClip() {
  const house = await connected();
  await house.event('front', at('01', '09:12:04'), 24, 'ding');
  await house.work();
  return house;
}
async function withIncident(count = 3) {
  const house = await populatedHome();
  const created = await house
    .post('/api/incidents', { title: 'Porch package missing', note: count ? 'Delivery left at 4:47 PM, gone before 6:00 PM.' : '' })
    .expect(303);
  const path = created.headers.location;
  const clips = await house.ctx.stores.clips.listByAccount(customer.accountId, { limit: 20 });
  for (const clip of clips.slice(0, count)) await house.post(`/api${path}/clips`, { clipId: clip.id }).expect(303);
  return { ...house, path };
}
/** Computers that are already paired, as the pairing would store them. */
async function withComputers(house, names) {
  for (const [index, name] of names.entries()) {
    await house.ctx.stores.companions.add({ id: `pc-${index}`, accountId: customer.accountId, name, tokenHash: `hash-${index}`, pairedAt: now });
  }
  return house;
}
/** The page that answers a form. Styles and fonts still come from the app. */
async function answerTo(house, path, body) {
  const { text } = await house.post(path, body);
  const { app: real } = house.ctx;
  const answer = (req, res) =>
    req.url === '/answer' ? res.setHeader('content-type', 'text/html; charset=utf-8').end(text) : real(req, res);
  return { ...house, ctx: { ...house.ctx, app: answer }, path: '/answer' };
}
const no = { plan: false };
const pc = { pc: true };
const approve = { accountId: customer.accountId, timeZone: 'America/New_York' };

const high = 34.9e9;
const used = 40.3e9;
/** This much new video was saved this month: the app's own database rule counts it, as for a real upload. */
async function fill({ ctx, db }, bytes) {
  const { cloud } = ctx.stores;
  const { folder } = await cloud.get(customer.accountId);
  const month = new Date(now).toISOString().slice(0, 7);
  const more = bytes - (await cloud.usedBytes(customer.accountId, month));
  const file = `${folder}${randomUUID()}.mp4`;
  await cloud.beginUpload({ accountId: customer.accountId, file, month, bytes: more, now });
  db.prepare('UPDATE cloud_uploads SET in_use = 1 WHERE file = ?').run(file);
  const counted = await cloud.usedBytes(customer.accountId, month);
  if (counted !== bytes) throw new Error(`The month shows ${counted} bytes, not ${bytes}`);
}
/** The database dates a request with this computer's clock. Here it gets the clock of the pictures. */
const dateRequests = ({ db }) => db.prepare('UPDATE cloud_deletions SET requested_at = ? WHERE done_at IS NULL').run(now);
/** `choose` taps "Choose" for Everkeep cloud, as the customer does. */
async function withCloud({ make = linked, choose = false, month, ...options } = {}) {
  const house = await make({ pc: true, ...options, cloud: true });
  if (choose) await house.post('/api/cloud/start', approve).expect(303);
  if (month) await fill(house, month);
  return house;
}
/** Clips that the real worker saved in the bucket. With `left`, the month's space ran out in between. */
async function cloudClips(month, left = false, options = {}) {
  const house = await withCloud({ choose: true, ...options });
  if (!left) await fill(house, month);
  for (const [camera, time, dur, kind, subType] of [
    ['drive', '09:12:04', 24, 'motion', 'vehicle'],
    ['front', '12:20:31', 19, 'ding', undefined],
    ['front', '13:41:10', 38, 'motion', 'human'],
    ['drive', '14:03:55', 42, 'motion', undefined],
  ]) {
    if (left && time.startsWith('13')) await fill(house, month);
    await house.event(camera, at('01', time), dur, kind, subType);
    await house.work();
    now += 10 * MINUTE;
    await house.ctx.backup.runDue();
  }
  now = at('01', '18:00:00');
  return house;
}
async function endPlan(house, ends) {
  house.ctx.fake.setSubscriptions(customer.accountId, []);
  now = ends + 48 * 60 * MINUTE;
  await house.ctx.maintain();
  await house.ctx.everkeepCloud.idle();
}
async function cloudEnded() {
  const ends = at('08', '09:00:00');
  const house = await cloudClips(12.4e9, false, { ends });
  await endPlan(house, ends);
  return house;
}
/** A clip that its owner deleted. `gone` is after the second look at the bucket. */
async function cloudDeleted(gone) {
  const house = await cloudClips(12.4e9);
  const [clip] = await house.ctx.stores.clips.listByAccount(customer.accountId, { limit: 1 });
  const path = (await house.post(`/api/clips/${clip.id}/delete`).expect(303)).headers.location;
  dateRequests(house);
  for (let looks = 0; gone && looks < 3; looks++) {
    await house.ctx.everkeepCloud.runDeletions();
    now += 11 * MINUTE;
  }
  return { ...house, path };
}
async function cloudIncident() {
  const house = await cloudClips(12.4e9);
  const path = (await house.post('/api/incidents', { title: 'Porch package missing', note: '' }).expect(303)).headers.location;
  const clips = await house.ctx.stores.clips.listByAccount(customer.accountId, { limit: 20 });
  for (const clip of clips.slice(0, 2)) await house.post(`/api${path}/clips`, { clipId: clip.id }).expect(303);
  return { ...house, path };
}

const scenes = {
  'off-01-clips': async () => ({ ...(await populatedHome()), path: '/clips' }),
  'off-02-clips-no-plan': async () => ({ ...(await linked(no)), path: '/clips' }),
  'off-03-clips-connect-drive': async () => ({ ...(await linked()), path: '/clips' }),
  'off-04-clips-first-wait': async () => ({ ...(await connected()), path: '/clips' }),
  'off-05-clips-first-saved': async () => ({ ...(await firstClip()), path: '/clips' }),
  'off-06-clips-no-match': async () => ({ ...(await populatedHome()), path: '/clips?camera=back' }),
  'off-07-clips-plan-ended': async () => ({ ...(await ended()), path: '/clips' }),
  'off-08-clips-drive-full': async () => ({ ...(await broken('full')), path: '/clips' }),
  'off-09-clips-drive-signed-out': async () => ({ ...(await broken('drive')), path: '/clips' }),
  'off-10-clips-ring-signed-out': async () => ({ ...(await broken('ring')), path: '/clips' }),
  'off-21-incidents-empty': async () => ({ ...(await populatedHome()), path: '/incidents' }),
  'off-22-incidents': async () => ({ ...(await withIncident()), path: '/incidents' }),
  'off-23-incident-new': () => withIncident(0),
  'off-24-incident': () => withIncident(),
  'off-31-settings': async () => ({ ...(await populatedHome()), path: '/settings' }),
  'off-32-settings-no-plan': async () => ({ ...(await linked(no)), path: '/settings' }),
  'off-33-settings-plan-ended': async () => ({ ...(await ended()), path: '/settings' }),
  'off-34-settings-drive-signed-out': async () => ({ ...(await broken('drive')), path: '/settings' }),
  'off-41-cameras': async () => ({ ...(await populatedHome()), path: '/ring/linked' }),
  'off-42-cameras-drive-signed-out': async () => ({ ...(await broken('drive')), path: '/ring/linked' }),
  'off-43-cameras-no-plan': async () => ({ ...(await linked(no)), path: '/ring/linked' }),
  'off-44-cameras-connect-drive': async () => ({ ...(await linked()), path: '/ring/linked' }),
  'off-45-cameras-plan-ended': async () => ({ ...(await ended()), path: '/ring/linked' }),
  'off-46-setup-list': async () => ({ ...(await linked()), path: '/onboarding' }),
  'off-47-setup-list-pc': async () => ({ ...(await linked(pc)), path: '/onboarding' }),
  'off-48-help': async () => ({ ...(await linked()), path: '/help' }),
  'off-49-pc-settings-start': async () => ({ ...(await linked(pc)), path: '/settings' }),
  'off-51-pc-setup': async () => ({ ...(await linked(pc)), path: '/ring/linked' }),
  'off-52-pc-connected': async () => ({
    ...(await withComputers(await populatedHome(pc), ['Home PC', 'Synology NAS'])),
    path: '/ring/linked',
  }),
  'off-53-pc-settings': async () => ({ ...(await withComputers(await populatedHome(pc), ['Home PC'])), path: '/settings' }),
  'off-54-pc-wrong-code': async () => answerTo(await linked(pc), '/api/companion/approve', { ...approve, code: 'AAAA-AAAA' }),
  'off-55-pc-done': async () => {
    const house = await linked(pc);
    const { body } = await request(house.ctx.app).post('/api/companion/pair/start').send({ name: 'Home PC' }).expect(201);
    return answerTo(house, '/api/companion/approve', { ...approve, code: body.code });
  },
  // ---- Everkeep cloud switched on ----
  '01-first-choice': async () => ({ ...(await withCloud()), path: '/ring/linked' }),
  '02-first-choice-computer-open': async () => ({ ...(await withCloud({ downloads: true })), path: '/ring/linked', open: 'details:has(> summary.place)' }),
  '03-first-choice-no-pc': async () => ({ ...(await withCloud({ pc: false })), path: '/ring/linked' }),
  '04-before-plan': async () => ({ ...(await withCloud({ plan: false })), path: '/ring/linked' }),
  '05-clips-asks': async () => ({ ...(await withCloud()), path: '/clips' }),
  '06-setup-list': async () => ({ ...(await withCloud()), path: '/onboarding' }),
  '11-chose-cloud-clips': async () => ({ ...(await withCloud({ choose: true })), path: '/clips' }),
  '12-chose-cloud-place': async () => ({ ...(await withCloud({ choose: true, month: 12.4e9 })), path: '/ring/linked' }),
  '13-chose-drive': async () => ({ ...(await withCloud({ make: connected })), path: '/ring/linked' }),
  '14-chose-computer': async () => ({ ...(await withComputers(await withCloud(), ['Home PC'])), path: '/ring/linked' }),
  '15-all-three': async () => ({
    ...(await withComputers(await withCloud({ make: connected, choose: true, month: 12.4e9 }), ['Home PC'])),
    path: '/ring/linked',
  }),
  '21-settings-choose': async () => ({ ...(await withCloud()), path: '/settings' }),
  '22-settings-change': async () => ({ ...(await withCloud({ choose: true, month: 12.4e9 })), path: '/settings' }),
  '31-high-place': async () => ({ ...(await withCloud({ choose: true, month: high })), path: '/ring/linked' }),
  '32-high-clips': async () => ({ ...(await cloudClips(high)), path: '/clips' }),
  '33-high-settings': async () => ({ ...(await withCloud({ choose: true, month: high })), path: '/settings' }),
  '41-used-place': async () => ({ ...(await withCloud({ choose: true, month: used })), path: '/ring/linked' }),
  '42-used-clips': async () => ({ ...(await cloudClips(used, true)), path: '/clips' }),
  '44-clip-menu': async () => ({ ...(await cloudClips(12.4e9)), path: '/clips', open: '.clip-more' }),
  '49-clip-menu-delete': async () => ({ ...(await cloudClips(12.4e9)), path: '/clips', open: '.clip-more, .clip-remove' }),
  '45-clip-menu-drive-too': async () => ({ ...(await cloudClips(12.4e9, false, { make: connected })), path: '/clips', open: '.clip-more' }),
  '46-deleting': () => cloudDeleted(false),
  '47-deleted': () => cloudDeleted(true),
  '48-incident': () => cloudIncident(),
  '43-used-settings': async () => ({ ...(await withCloud({ choose: true, month: used })), path: '/settings' }),
  '51-ended-place': async () => ({ ...(await cloudEnded()), path: '/ring/linked' }),
  '52-ended-clips': async () => ({ ...(await cloudEnded()), path: '/clips' }),
  '53-ended-settings': async () => ({ ...(await cloudEnded()), path: '/settings' }),
  '54-ended-download': async () => ({ ...(await cloudEnded()), path: '/cloud/download' }),
  '55-download-empty': async () => ({ ...(await withCloud({ choose: true })), path: '/cloud/download' }),
};

// Ids are random and the port changes, so they are left out.
const steady = (text) =>
  text
    .replaceAll(local, 'https://everkeep.test')
    .replace(/\b[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}\b/g, 'ID')
    .replace(/data-version="[^"]*"/g, 'data-version=""');
if (onlyHtml) {
  for (const [name, prepare] of Object.entries(scenes)) {
    if (wanted.length && !wanted.some((part) => name.includes(part))) continue;
    const { ctx, cookie, path } = await prepare();
    const { text } = await request(ctx.app).get(path).set('Cookie', cookie);
    writeFileSync(join(out, `${name}.html`), steady(text));
  }
  server.close();
  await vite.close();
  exit(0);
}

// ---- The bucket's address, answered here ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-clean-capture-'));
const bucketHost = createFakeS3().host;
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${bucketHost}`,
  '-keyout', join(profile, 'key.pem'), '-out', join(profile, 'cert.pem')], { stdio: 'ignore', env: { ...env, MSYS2_ARG_CONV_EXCL: '*' } });
const bucketCalls = [];
const bucketServer = createTlsServer(
  { key: readFileSync(join(profile, 'key.pem')), cert: readFileSync(join(profile, 'cert.pem')) },
  async (req, res) => {
    const url = new URL(req.url, `https://${bucketHost}`);
    bucketCalls.push(`${req.method} ${url.pathname}`);
    if (!url.searchParams.has('X-Amz-Signature')) return res.writeHead(403).end();
    const found = await current.s3.fetchImpl(new URL(url.pathname, url));
    if (!found.ok) return res.writeHead(found.status).end();
    const data = Buffer.from(await found.arrayBuffer());
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const [from, to] = range ? [Number(range[1]), Math.min(Number(range[2] || data.length - 1), data.length - 1)] : [0, data.length - 1];
    const disposition = url.searchParams.get('response-content-disposition');
    res.writeHead(range ? 206 : 200, {
      'content-type': url.searchParams.get('response-content-type') ?? 'binary/octet-stream',
      'accept-ranges': 'bytes',
      'content-length': to - from + 1,
      ...(range && { 'content-range': `bytes ${from}-${to}/${data.length}` }),
      ...(disposition && { 'content-disposition': disposition }),
    }).end(data.subarray(from, to + 1));
  },
);
await new Promise((done) => bucketServer.listen(0, '127.0.0.1', done));

// ---- Headless Chrome via CDP ----
const chrome = spawn(
  env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    // Only this app and its bucket, both on this computer. The certificate is the one made above.
    `--host-resolver-rules=MAP ${bucketHost}:443 127.0.0.1:${bucketServer.address().port},MAP * ~NOTFOUND,EXCLUDE 127.0.0.1`,
    '--ignore-certificate-errors',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port] = readFileSync(portFile, 'utf8').split('\n');
const target = (await (await globalThis.fetch(`http://127.0.0.1:${port}/json`)).json()).find(
  ({ type }) => type === 'page',
);
const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener('open', done));
let serial = 0;
const waiting = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  waiting.get(message.id)?.(message.result);
});
const call = (method, params = {}) =>
  new Promise((done) => {
    waiting.set((serial += 1), done);
    socket.send(JSON.stringify({ id: serial, method, params }));
  });
const evaluate = async (expression) =>
  (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result
    .value;

// ---- Pictures for the sample clips, stamped SAMPLE ----
async function drawSample(name, options) {
  const photo = drawScene(name, options).replace(/\.\.\/assets\/([\w-]+\.jpg)/, (_, file) =>
    `data:image/jpeg;base64,${readFileSync(new URL(`../pine-v4/assets/${file}`, import.meta.url)).toString('base64')}`);
  const html = `<!doctype html><style>body{margin:0;width:320px;height:180px;overflow:hidden;position:relative}.scene{display:block;width:320px;height:180px}
    b{position:absolute;left:0;right:0;top:0;background:#fff;color:#052a1c;font:800 32px/42px Arial;text-align:center}</style>${photo}<b>SAMPLE</b>`;
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 180, deviceScaleFactor: 1, mobile: false });
  const { frameTree } = await call('Page.getFrameTree');
  await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(300);
  return Buffer.from((await call('Page.captureScreenshot', { format: 'jpeg', quality: 86 })).data, 'base64');
}
const pictures = { front: await drawSample('porch', { parcel: true }), drive: await drawSample('driveCar') };
/** Eight seconds of the sample picture with a quiet tone, as a phone would play it. */
function film(name) {
  const [picture, video] = [join(profile, `${name}.jpg`), join(profile, `${name}.mp4`)];
  writeFileSync(picture, pictures[name]);
  execFileSync('ffmpeg', ['-v', 'error', '-loop', '1', '-framerate', '10', '-i', picture, '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100',
    '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', video]);
  return readFileSync(video);
}
const films = { front: film('front'), drive: film('drive') };
function withPictures(fake) {
  if (onlyHtml) return; // The HTML has no pictures in it, and Chrome did not draw any.
  const answer = fake.fetch;
  fake.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname !== 'media.ring.test') return answer(input, init);
    const [camera] = (url.searchParams.get('label') ?? '').split('|');
    if (url.pathname === '/clip') return new globalThis.Response(new Uint8Array(films[camera] ?? films.front));
    if (url.pathname !== '/image') return answer(input, init);
    return new globalThis.Response(new Uint8Array(pictures[camera] ?? pictures.front), { headers: { 'content-type': 'image/jpeg' } });
  };
}

const measure = (width) => `(async () => {
  await document.fonts.ready;
  const faults = [];
  const scrollWidth = document.documentElement.scrollWidth;
  const scrollHeight = document.documentElement.scrollHeight;
  const visibleWords = (document.body.innerText || '').trim().split(/\\s+/).filter(Boolean).length;
  if (scrollWidth > ${width}) faults.push('overflow: scrollWidth=' + scrollWidth + ' > ' + ${width});
  const numbers = (c) => { const n = (c.match(/[\\d.]+/g) ?? []).map(Number); return [n[0], n[1], n[2], n[3] ?? 1]; };
  const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.data.trim();
    const el = walker.currentNode.parentElement;
    if (!text || el.closest('script, style, .sr-only, .skip') || !el.checkVisibility({ opacityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const box = range.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    if (box.right > ${width} + 0.5 || box.left < -0.5) faults.push('"' + text.slice(0, 40) + '" clips outside viewport');
    const style = getComputedStyle(el);
    let behind = el, picture = false;
    while (behind && numbers(getComputedStyle(behind).backgroundColor)[3] === 0) {
      if (getComputedStyle(behind).backgroundImage !== 'none') picture = true;
      behind = behind.parentElement;
    }
    if (el.closest('.vault, .solo-hero') || picture || (behind && getComputedStyle(behind).backgroundImage !== 'none')) continue;
    const [a, b] = [light(numbers(style.color)), light(behind ? numbers(getComputedStyle(behind).backgroundColor) : [255, 255, 255])];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const need = size >= 24 || (size >= 18.66 && style.fontWeight >= 700) ? 3 : 4.5;
    if (ratio < need) faults.push('"' + text.slice(0, 40) + '" contrast ' + ratio.toFixed(2));
  }
  for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.matches('.skip') || el.closest('[inert]')) continue;
    const { height, width: w } = el.getBoundingClientRect();
    if (w < 44 || height < 44) faults.push('"' + (el.innerText || el.name || el.getAttribute('aria-label') || '').trim().slice(0, 40) + '" size ' + Math.round(w) + 'x' + Math.round(height) + 'px');
  }
  for (const track of document.querySelectorAll('.lane-track')) {
    const lane = track.getBoundingClientRect();
    const boxes = [...track.querySelectorAll('.lane-seg')].map((seg) => seg.getBoundingClientRect());
    boxes.forEach((a, i) => {
      if (a.left < lane.left - 0.5 || a.right > lane.right + 0.5) faults.push('timeline block outside its lane');
      if (boxes.slice(i + 1).some((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5)) faults.push('timeline blocks overlap');
    });
  }
  return { faults: [...new Set(faults)], scrollHeight, visibleWords };
})()`;

const SIZES = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
};
const problems = [];
// A run of some scenes keeps the numbers of the others.
const metricsFile = join(out, 'metrics.json');
const metrics = existsSync(metricsFile) ? JSON.parse(readFileSync(metricsFile, 'utf8')) : {};

/** Tab, Enter and Space as a person presses them. */
async function keys() {
  const press = async (key, code, text) => {
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, text });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code });
    await sleep(80);
  };
  const focused = () => evaluate(`(() => {
    const el = document.activeElement;
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const bar = document.querySelector('.tabs, nav.tabbar, .tabbar')?.getBoundingClientRect();
    return { text: (el.innerText || el.name || '').replace(/\\s+/g, ' ').trim().slice(0, 90), tag: el.tagName, ring: (outlineStyle !== 'none' && parseFloat(outlineWidth) > 0) || boxShadow !== 'none', seen: box.top >= 0 && box.bottom <= innerHeight };
  })()`);
  for (const [name, choose] of [['01-first-choice', 'Everkeep cloud'], ['12-chose-cloud-place', 'Stop'], ['42-used-clips', 'Save'], ['01-first-choice', 'computer']]) {
    current = await scenes[name]();
    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: `${local}${current.path}` });
    await sleep(600);
    log(`\n${name}: ${choose}`);
    for (let tabs = 0; tabs < 30; tabs++) {
      await press('Tab', 9);
      const on = await focused();
      log(`  ${on.tag} "${on.text}"${on.ring ? '' : '  NO RING'}${on.seen ? '' : '  OUT OF VIEW'}`);
      if (on.tag === 'BODY') break;
      if (!on.text.includes(choose) || (choose === 'Save' && on.tag !== 'BUTTON')) continue;
      await press(...(on.tag === 'SUMMARY' ? [' ', 32, ' '] : ['Enter', 13, '\r']));
      await sleep(600);
      log(`  -> ${await evaluate('location.pathname')}, open: ${await evaluate("document.activeElement.parentElement?.open ?? false")}, saving: ${(await current.ctx.stores.cloud.get(customer.accountId))?.saving ?? false}`);
      if (on.tag !== 'SUMMARY') break;
    }
    await call('Page.navigate', { url: `${local}${current.path}` });
    await sleep(500);
    const { nodes } = await call('Accessibility.getFullAXTree');
    log('  read aloud: ' + nodes.filter(({ ignored, role }) => !ignored && ['heading', 'button', 'link', 'listitem', 'list', 'DisclosureTriangle', 'textbox', 'image'].includes(role?.value)).map(({ role, name: said }) => `${role.value} "${said?.value ?? ''}"`).join(' | '));
  }
}

/** The whole way with taps on a phone and clicks on a desktop, checked in the storage after each. */
async function live(size, { width, height }) {
  const done = (what, ok, more = '') => {
    log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `: ${more}` : ''}`);
    if (!ok) problems.push(`live ${size}: ${what} ${more}`);
  };
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-downloads-'));
  await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  let shots = 0;
  const shot = async (name) => {
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `live-${size}-${String((shots += 1)).padStart(2, '0')}-${name}.png`), data, 'base64');
  };
  const open = async (path) => {
    await call('Page.navigate', { url: `${local}${path}` });
    await sleep(500);
  };
  /** A real press in the middle of what is found, only when it is what lies there. */
  let lastTap;
  const tap = async (what, find) => {
    const spot = await evaluate(`(() => {
      const el = ${find};
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      const box = el.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      const top = document.elementFromPoint(x, y);
      return { x, y, hit: el.contains(top) || top?.contains(el) };
    })()`);
    if (!spot?.hit) return done(`tap ${what}`, false, spot ? 'something covers it' : 'not on the page');
    lastTap = spot;
    for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
    await sleep(700);
  };
  const named = (tags, words, inside = 'document') => `[...${inside}.querySelectorAll('${tags}')].find((el) => el.checkVisibility() && el.innerText.replace(/\\s+/g, ' ').trim().startsWith('${words}'))`;
  const row = (id) => `document.querySelector('[data-clip="${id}"]')`;
  const read = (what = 'document.body') => evaluate(`(${what})?.innerText.replace(/\\s+/g, ' ') ?? ''`);
  const at_ = () => evaluate('location.pathname');
  const place = () => current.ctx.stores.cloud.get(customer.accountId);
  const clipOf = async (time) => (await current.ctx.stores.clips.listByAccount(customer.accountId, { limit: 20 })).find((clip) => Math.abs(clip.eventTime - at('01', time)) < 5 * SECOND);
  const record = async (camera, time, dur, kind, subType) => {
    await current.event(camera, at('01', time), dur, kind, subType);
    await current.work();
    return clipOf(time);
  };
  /** The file that Chrome wrote, against the one in the bucket. */
  const downloaded = async (what, clip) => {
    const want = createHash('sha256').update(current.s3.files().get(clip.cloud.fileIds[0]).data).digest('hex');
    for (let i = 0; i < 30; i++) {
      const same = readdirSync(folder).find((name) => name.endsWith('.mp4') && createHash('sha256').update(readFileSync(join(folder, name))).digest('hex') === want);
      if (same) return done(what, true, same);
      await sleep(100);
    }
    done(what, false, readdirSync(folder).join(', ') || 'no file');
  };

  log(`\n${size}, ${width} px`);
  current = await withCloud({ ends: at('08', '09:00:00') });
  await open('/ring/linked');
  done('nothing goes to the bucket before the tap', current.s3.calls.length === 0 && (await place()) === undefined);
  await shot('choice');
  await tap('Choose Everkeep cloud', `document.querySelector('form[action="/api/cloud/start"] button')`);
  done('one tap chooses it and opens Clips', (await at_()) === '/clips' && (await place())?.saving === true);
  await shot('chosen');

  const first = await record('front', '09:12:04', 24, 'ding');
  await open('/clips');
  done('first clip saved', first.status === 'saved' && (await read(row(first.id))) !== '', await read(row(first.id)));
  await shot('first-clip');

  await tap('the clip', `${row(first.id)}?.querySelector('a')`);
  const playing = `(async () => { const v = document.querySelector('video'); if (!v) return; await v.play().catch(() => {}); await new Promise((r) => setTimeout(r, 900)); return { host: location.host, at: v.currentTime, long: v.duration, wide: v.videoWidth, error: v.error?.message }; })()`;
  const video = await evaluate(playing);
  done('it plays from the bucket by a signed link', video?.host === bucketHost && video.at > 0.3 && video.wide === 320, JSON.stringify(video));
  await shot('playing');
  await evaluate('history.back()');
  await sleep(600);
  done('Back returns to Clips', (await at_()) === '/clips');

  await tap('More options', `${row(first.id)}?.querySelector('.clip-more > summary')`);
  await shot('menu');
  await tap('Download', named('.clip-menu a', 'Download', row(first.id)));
  await downloaded('the menu downloads the same file', first);

  await fill(current, used);
  const left = await record('drive', '12:20:31', 38, 'motion', 'vehicle');
  const ding = await record('front', '13:41:10', 19, 'ding');
  await open('/clips');
  done('over the month, motion is left out and a doorbell press is saved', left.reason === 'month_used' && ding.status === 'saved', `${left.status}, ${ding.status}`);
  await shot('month-used');
  await tap('Save', `${row(left.id)}?.querySelector('form[action="/api/cloud/save"] button')`);
  done('Save returns to Clips, and the clip is on its way', (await at_()) === '/clips' && !['saved', 'skipped'].includes((await clipOf('12:20:31')).status), await read(row(left.id)));
  await shot('saving-by-hand');
  await current.work();
  await open('/clips');
  const kept = await clipOf('12:20:31');
  done('the clip saved by hand is in the bucket', left.status !== 'saved' && kept.status === 'saved' && current.s3.files().has(kept.cloud?.fileIds[0]), await read(row(left.id)));
  await shot('saved-by-hand');

  await tap('More options', `${row(ding.id)}?.querySelector('.clip-more > summary')`);
  await tap('Delete', named('.clip-menu summary', 'Delete', row(ding.id)));
  done('one tap on Delete deletes nothing yet', (await at_()) === '/clips' && current.s3.files().has(ding.cloud.fileIds[0]));
  await shot('delete-asks');
  const { x, y } = lastTap;
  for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  await sleep(700);
  done('a second tap in the same spot deletes nothing either', (await at_()) === '/clips' && current.s3.files().has(ding.cloud.fileIds[0]));
  await tap('Delete', named('.clip-menu summary', 'Delete', row(ding.id)));
  await tap('Yes, delete clip', named('.clip-menu button', 'Yes', row(ding.id)));
  const receipt = await at_();
  dateRequests(current);
  await open(receipt);
  done('Delete opens its receipt', receipt.startsWith('/deletions/'), await read('document.querySelector("main")'));
  await shot('deleting');
  for (let looks = 0; looks < 3; looks++) {
    await current.ctx.everkeepCloud.runDeletions();
    now += 11 * MINUTE;
  }
  await open(receipt);
  done('the receipt says it is gone, and it is', (await read()).includes('is deleted') && !current.s3.files().has(ding.cloud.fileIds[0]));
  await shot('deleted');

  await endPlan(current, at('08', '09:00:00'));
  await open('/clips');
  await shot('plan-ended');
  await tap('Download in the bar', named('.slim-bar a', 'Download'));
  done('the bar opens the download page', (await at_()) === '/cloud/download', await read('document.querySelector("main")'));
  await shot('download-page');
  await tap('Download on that page', named('main a', 'Download'));
  await downloaded('a clip downloads after the plan ended', kept);
  done('the owner got one email about it', current.mail.filter(({ to }) => to === customer.email).length > 0, current.mail.map(({ subject }) => subject).join(' | '));

  now += 31 * 24 * 60 * MINUTE;
  await current.ctx.maintain();
  await current.ctx.everkeepCloud.idle();
  // A session lasts 30 days, so the customer signs in again.
  const { users } = current.ctx.stores;
  current.ctx.sessions.start({ cookie: (name, value) => (current.cookie = `${name}=${encodeURIComponent(value)}`) }, (await users.findByEmail(customer.email)).id);
  for (let looks = 0; looks < 3; looks++) {
    await current.ctx.everkeepCloud.runDeletions();
    now += 11 * MINUTE;
  }
  await open('/cloud/download');
  done('after the last day nothing is left, on the page or in the bucket', (await read()).includes('No clips in Everkeep cloud') && current.s3.files().size === 0, `${await read('document.querySelector("main")')} ${current.s3.files().size} files`);
  await shot('after-last-day');
  await open('/clips');
  await shot('after-last-day-clips');
}

try {
  if (onlyKeys) await keys();
  else if (onlyLive) for (const [size, box] of Object.entries(SIZES)) {
    if (!wanted.length || wanted.includes(size)) await live(size, box);
  }
  else for (const [name, prepare] of Object.entries(scenes)) {
    if (wanted.length && !wanted.some((part) => name.startsWith(part))) continue;
    for (const [size, { width, height }] of Object.entries(SIZES)) {
      current = await prepare();
      const { path } = current;
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 2,
        mobile: width < 700,
      });
      await call('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${path}` });
      await sleep(450);
      for (const part of current.open?.split(', ') ?? []) await evaluate(`document.querySelector('${part}').open = true`);
      const res = await evaluate(measure(width));
      metrics[`${name}-${size}`] = { words: res.visibleWords, height: res.scrollHeight };
      for (const fault of res.faults) problems.push(`${name}-${size}: ${fault}`);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-${size}.png`), data, 'base64');
      // The whole page too, to read what is under the fold.
      if (size === 'mobile') {
        const full = await call('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width, height: res.scrollHeight, scale: 0.5 },
        });
        writeFileSync(join(out, `${name}-full.png`), full.data, 'base64');
      }
    }

    // The narrowest phone.
    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
    await call('Page.reload');
    await sleep(450);
    for (const fault of (await evaluate(measure(320))).faults) problems.push(`${name}-320: ${fault}`);
    const small = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `${name}-320.png`), small.data, 'base64');

    log(
      `captured ${name} (mobile: ${metrics[`${name}-mobile`].words}w / ${metrics[`${name}-mobile`].height}px, desktop: ${metrics[`${name}-desktop`].words}w / ${metrics[`${name}-desktop`].height}px)`,
    );
  }
  if (!onlyLive && !onlyKeys) writeFileSync(metricsFile, JSON.stringify(metrics, null, 2));
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  server.close();
  bucketServer.close();
  // Chrome can start itself again on Windows, and then the kill reaches only the first process.
  await Promise.race([call('Browser.close').catch(() => {}), sleep(2000)]);
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
