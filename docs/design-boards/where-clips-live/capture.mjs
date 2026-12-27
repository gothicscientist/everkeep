// Pictures of the choice where clips live, at 390 and 1280 px (and 320 px as a check).
// Uses the real Express app with in-process Ring/Google fakes from test/helpers. The clip pictures say SAMPLE.
// Everkeep cloud is the stand-in from test/helpers/fakeCloud.ts.
// Run: node capture.mjs <app checkout with node_modules> <output folder> [scene ...]
// Add --html to write only the HTML the server sends. Two checkouts can then be compared:
// with the cloud switched off, every "off-" scene has to be the same before and after.
// Add --keys to answer the question with the keyboard and list what a screen reader is told.

import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
import { scene as drawScene } from '../pine-v4/parts.mjs';

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [scene ...]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const onlyHtml = argv.includes('--html');
const onlyKeys = argv.includes('--keys');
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
// An older checkout has no cloud. Its "off-" scenes still work.
const { createFakeCloud } = existsSync(join(app, 'test/helpers/fakeCloud.ts'))
  ? await vite.ssrLoadModule('/test/helpers/fakeCloud.ts')
  : {};
const { withSaveChoices } = existsSync(join(app, 'test/helpers/fakeSaveChoices.ts'))
  ? await vite.ssrLoadModule('/test/helpers/fakeSaveChoices.ts')
  : {};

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

async function linked({ plan = true, cameras = CAMERAS.slice(0, 2), ends = planEnds, pc = false, cloud, downloads = false } = {}) {
  now = at('01', '09:00:00');
  const ctx = setup({ companion: pc, cloud, ...(downloads && { companionPackagesDir: packages() }) });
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
  return { ctx, cookie, cameras, post, send, event, work };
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

const high = { month: 'high', monthBytes: 34.9e9, hasClips: true };
const used = { month: 'used', monthBytes: 40.3e9, hasClips: true };
/** `choose` taps "Choose" for Everkeep cloud, as the customer does. */
async function withCloud({ make = linked, choose = false, month, ...options } = {}) {
  const stand = createFakeCloud();
  const house = await make({ pc: true, ...options, cloud: stand.cloud });
  if (choose) await house.post('/api/cloud/start', approve).expect(303);
  if (month) stand.set(customer.accountId, month);
  return { ...house, stand };
}
/** Saved clips, as the storage behind the cloud will write them. `left` adds what the month left out. */
async function cloudClips(month, left = false, ends = planEnds) {
  const house = await withCloud({ choose: true, month, ends });
  for (const [camera, time, dur, kind, subType] of [
    ['drive', '09:12:04', 24, 'motion', 'vehicle'],
    ['front', '12:20:31', 19, 'ding', undefined],
    ['front', '13:41:10', 38, 'motion', 'human'],
    ['drive', '14:03:55', 42, 'motion', undefined],
  ]) await house.event(camera, at('01', time), dur, kind, subType);
  const { clips } = house.ctx.stores;
  for (const clip of await clips.listByAccount(customer.accountId, { limit: 20 })) {
    const out = left && clip.kind === 'motion' && clip.eventTime > at('01', '13:00:00');
    await clips.update({ ...clip, nextAttemptAt: undefined, ...(out ? { status: 'not_saved', reason: 'month_used' } : { status: 'saved' }) });
  }
  now = at('01', '18:00:00');
  return house;
}
async function cloudEnded() {
  const house = await cloudClips({ monthBytes: 12.4e9, hasClips: true }, false, at('08', '09:00:00'));
  house.ctx.fake.setSubscriptions(customer.accountId, []);
  const ends = at('08', '09:00:00');
  now = ends + 48 * 60 * MINUTE;
  house.stand.set(customer.accountId, { downloadUntil: ends + 30 * 24 * 60 * MINUTE });
  await house.ctx.maintain();
  return house;
}

/** "What to save" for each camera. `skipped` leaves out one passing car, as the owner chose. */
async function choosing({ front, drive, skipped = false, saved = false } = {}) {
  const house = await populatedHome();
  const { stores } = house.ctx;
  const stand = withSaveChoices(house.ctx.app, stores);
  if (front) stand.set('front', front);
  if (drive) stand.set('drive', drive);
  if (skipped) {
    now = at('02', '17:30:00');
    await house.event('front', at('02', '17:31:08'), 21, 'motion', 'vehicle');
    const [clip] = await stores.clips.listByAccount(customer.accountId, { limit: 1 });
    await stand.skip(clip);
    now = at('02', '18:00:00');
    if (saved) {
      await request(stand.app).post('/api/clips/save-anyway').type('form').send({ clipId: clip.id }).expect(303);
      await house.work();
      now += 10 * MINUTE;
      await house.ctx.backup.runDue();
    }
  }
  return { ...house, stand, ctx: { ...house.ctx, app: stand.app } };
}
const peopleOnly = { kinds: ['human', 'package_delivery'] };
const settings = { path: '/settings', show: '#save-front' };
const open = { ...settings, open: '#save-front details' };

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
  '12-chose-cloud-place': async () => ({ ...(await withCloud({ choose: true, month: { monthBytes: 12.4e9 } })), path: '/ring/linked' }),
  '13-chose-drive': async () => ({ ...(await withCloud({ make: connected })), path: '/ring/linked' }),
  '14-chose-computer': async () => ({ ...(await withComputers(await withCloud(), ['Home PC'])), path: '/ring/linked' }),
  '15-all-three': async () => ({
    ...(await withComputers(await withCloud({ make: connected, choose: true, month: { monthBytes: 12.4e9 } }), ['Home PC'])),
    path: '/ring/linked',
  }),
  '21-settings-choose': async () => ({ ...(await withCloud()), path: '/settings' }),
  '22-settings-change': async () => ({ ...(await withCloud({ choose: true, month: { monthBytes: 12.4e9 } })), path: '/settings' }),
  '31-high-place': async () => ({ ...(await withCloud({ choose: true, month: high })), path: '/ring/linked' }),
  '32-high-clips': async () => ({ ...(await cloudClips(high)), path: '/clips' }),
  '33-high-settings': async () => ({ ...(await withCloud({ choose: true, month: high })), path: '/settings' }),
  '41-used-place': async () => ({ ...(await withCloud({ choose: true, month: used })), path: '/ring/linked' }),
  '42-used-clips': async () => ({ ...(await cloudClips(used, true)), path: '/clips' }),
  '43-used-settings': async () => ({ ...(await withCloud({ choose: true, month: used })), path: '/settings' }),
  '51-ended-place': async () => ({ ...(await cloudEnded()), path: '/ring/linked' }),
  '52-ended-clips': async () => ({ ...(await cloudEnded()), path: '/clips' }),
  '53-ended-settings': async () => ({ ...(await cloudEnded()), path: '/settings' }),
  // ---- What to save ----
  'save-01-default': async () => ({ ...(await choosing()), ...settings }),
  'save-02-default-open': async () => ({ ...(await choosing()), ...open }),
  'save-03-chosen': async () => ({ ...(await choosing({ front: peopleOnly })), ...settings }),
  'save-04-chosen-open': async () => ({ ...(await choosing({ front: peopleOnly })), ...open }),
  'save-05-labels-missing': async () => ({ ...(await choosing({ front: { ...peopleOnly, labelsMissing: true } })), ...open }),
  // Tapped, before "Save changes".
  'save-09-choosing': async () => ({ ...(await choosing()), ...open, tap: ['choose', 'vehicle', 'other_motion'] }),
  'save-10-none-ticked': async () => ({ ...(await choosing()), ...open, tap: ['choose', 'human', 'vehicle', 'package_delivery', 'other_motion'] }),
  'save-06-skipped': async () => ({ ...(await choosing({ front: peopleOnly, skipped: true })), path: '/clips', show: '.save-anyway' }),
  'save-07-saved-anyway': async () => ({ ...(await choosing({ front: peopleOnly, skipped: true, saved: true })), path: '/clips', show: '.clip-row' }),
  'save-08-clips-everything': async () => ({ ...(await choosing()), path: '/clips' }),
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

// ---- Headless Chrome via CDP ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-clean-capture-'));
const chrome = spawn(
  env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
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
function withPictures(fake) {
  const answer = fake.fetch;
  fake.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname !== 'media.ring.test' || url.pathname !== '/image') return answer(input, init);
    const [camera] = (url.searchParams.get('label') ?? '').split('|');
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
  const visit = async (scene) => {
    current = await scene();
    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: `${local}${current.path}` });
    await sleep(600);
  };
  const tabTo = async (words) => {
    for (let tabs = 0; tabs < 40; tabs++) {
      await press('Tab', 9);
      if ((await evaluate(`(document.activeElement.closest('label') ?? document.activeElement).innerText ?? ''`)).includes(words)) {
        const { tag, ring, seen } = await focused();
        log(`  ${tag} "${words}"${ring ? '' : '  NO RING'}${seen ? '' : '  OUT OF VIEW'}`);
        return;
      }
    }
    throw new Error(`Tab never reached "${words}"`);
  };
  if (!wanted.length || wanted.includes('save')) {
    log('\nWhat to save, by keyboard');
    await visit(scenes['save-01-default']);
    await tabTo('Front Door');
    await press('Enter', 13, '\r');
    await tabTo('Everything');
    await press('ArrowRight', 39);
    await tabTo('Vehicles');
    await press(' ', 32, ' ');
    writeFileSync(join(out, 'save-11-keyboard-focus.png'), (await call('Page.captureScreenshot', { format: 'png' })).data, 'base64');
    await tabTo('Other motion');
    await press(' ', 32, ' ');
    await tabTo('Save changes');
    await press('Enter', 13, '\r');
    await sleep(600);
    log(`  -> ${await evaluate('location.pathname + location.hash')}, ${current.stand.calls.at(-1)}, row: ${await evaluate("document.querySelector('#save-front summary').innerText.replace(/\\s+/g, ' ')")}`);
    await visit(scenes['save-06-skipped']);
    await tabTo('Save it anyway');
    await press('Enter', 13, '\r');
    await sleep(600);
    log(`  -> ${await evaluate('location.pathname')}, ${current.stand.calls.at(-1)?.split(' ')[0]}, row: ${await evaluate("document.querySelector('.clip-row').innerText.replace(/\\s+/g, ' ')")}`);
    await visit(scenes['save-04-chosen-open']);
    await evaluate("document.querySelector('#save-front details').open = true");
    const { nodes } = await call('Accessibility.getFullAXTree');
    log('  read aloud: ' + nodes.filter(({ ignored, role }) => !ignored && ['group', 'radio', 'checkbox', 'DisclosureTriangle'].includes(role?.value)).map(({ role, name: said, properties }) => `${role.value} "${said?.value ?? ''}"${properties?.some(({ name: is, value }) => is === 'checked' && value.value === 'true') ? ' checked' : ''}`).join(' | '));
    if (wanted.length) return;
  }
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
      log(`  -> ${await evaluate('location.pathname')}, open: ${await evaluate("document.activeElement.parentElement?.open ?? false")}, tapped: ${current.stand.calls.at(-1)}`);
      if (on.tag !== 'SUMMARY') break;
    }
    await call('Page.navigate', { url: `${local}${current.path}` });
    await sleep(500);
    const { nodes } = await call('Accessibility.getFullAXTree');
    log('  read aloud: ' + nodes.filter(({ ignored, role }) => !ignored && ['heading', 'button', 'link', 'listitem', 'list', 'DisclosureTriangle', 'textbox', 'image'].includes(role?.value)).map(({ role, name: said }) => `${role.value} "${said?.value ?? ''}"`).join(' | '));
  }
}

try {
  if (onlyKeys) await keys();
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
      if (current.open) await evaluate(`document.querySelector('${current.open}').open = true`);
      for (const value of current.tap ?? []) await evaluate(`document.querySelector('#save-front [value="${value}"]').click()`);
      if (current.show) await evaluate(`document.querySelector('${current.show}').scrollIntoView({ block: 'center' })`);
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
  writeFileSync(metricsFile, JSON.stringify(metrics, null, 2));
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  server.close();
  // Chrome can start itself again on Windows, and then the kill reaches only the first process.
  await Promise.race([call('Browser.close').catch(() => {}), sleep(2000)]);
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
