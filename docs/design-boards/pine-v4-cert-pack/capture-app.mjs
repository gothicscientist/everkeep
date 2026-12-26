// Captures the REAL Everkeep pages for listing frames 1 to 4 and the swaps (DEC-011). Frame 5 is only the price. Nothing on these pages is drawn by hand.
// It runs the app from a checkout, sends it Ring-shaped events through the same webhook, backup and
// incident code customers use, and photographs parts of the pages with headless Chrome.
// Ring and Google are the in-process fakes from test/helpers, so the household and its clips are sample data.
// Run: node capture-app.mjs <path to an app checkout with node_modules> [--pictures <folder>] [--out <folder>]
// --out writes somewhere else than captures/, for example to compare another branch before it merges.
//
// The app fetches clip pictures from Ring. Without --pictures the fake Ring answers with licensed sample
// photos, each marked SAMPLE, so a frame made from them cannot be submitted by mistake.
// For the frames we submit, pass a folder with stills from our own test cameras, with Ring's watermark:
// JPEGs of 320 x 180 whose names start with front, drive or garage. Each camera uses its files in turn.

import { execFileSync, spawn } from 'node:child_process';
import { log } from 'node:console';
import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
import { scene } from '../pine-v4/parts.mjs';

const usage = 'Usage: node capture-app.mjs <app checkout> [--pictures <folder>] [--out <folder>]';
const [, , checkout, ...rest] = argv;
const options = {};
for (let i = 0; i < rest.length; i += 2) {
  if (!['--pictures', '--out'].includes(rest[i]) || !rest[i + 1]) throw new Error(usage);
  options[rest[i].slice(2)] = resolve(rest[i + 1]);
}
if (!checkout || checkout.startsWith('--')) throw new Error(usage);
const pictureFolder = options.pictures;
const app = resolve(checkout);
const out = options.out ?? join(import.meta.dirname, 'captures');
mkdirSync(out, { recursive: true });

// ---- The app's clock, so dates and "Paid through" are the same on every run ----
const RealDate = Date;
let now = RealDate.parse('2026-11-25T14:00:00Z');
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return now;
  }
};

const require = createRequire(join(app, 'package.json'));
const { createServer: createVite } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')));
const request = require('supertest');
const vite = await createVite({
  root: app, configFile: false, logLevel: 'error', appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
});
const { setup, link, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { deliver, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');
const { pair, syncOnce } = await vite.ssrLoadModule('/src/companion/sync.ts');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const CAMERAS = [{ id: 'front', name: 'Front Door' }, { id: 'drive', name: 'Driveway' }, { id: 'garage', name: 'Garage' }];
const servers = [];
/** New York wall time. November and December are UTC-5. Dates are in the past so no frame shows a future day. */
const at = (day, time) => RealDate.parse(`2026-${day}T${time}-05:00`);

/** Pairs a PC the way a customer does. The returned function copies waiting clips to its folder. */
async function pairPc(ctx, post) {
  const server = ctx.app.listen(0);
  servers.push(server);
  await new Promise((done) => server.once('listening', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  let code = '';
  const token = await pair({
    server: url, name: 'Home PC', show: (start) => (code = start.code),
    sleep: () => post('/api/companion/approve', { accountId: customer.accountId, timeZone: 'America/New_York', code }).expect(200),
  });
  const options = { server: url, token, folder: mkdtempSync(join(tmpdir(), 'everkeep-pc-')), state: { clips: {} }, saveState: async () => {} };
  return () => syncOnce(options);
}

async function household(companion) {
  now = at('11-25', '09:00:00');
  const ctx = setup({ companion });
  answerPictures(ctx.fake);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  // Keep any first-visit tour out of listing captures.
  await ctx.stores.users.setTourSeen((await ctx.stores.users.findByEmail(customer.email)).id);
  const post = (path, body = {}) => request(ctx.app).post(path).set('Cookie', cookie).set('Origin', ORIGIN).type('form').send(body);
  ctx.fake.setDevices(customer.accountId, CAMERAS);
  ctx.fake.setSubscriptions(customer.accountId, [{ devices: CAMERAS.map(({ id }) => id), expiresAt: at('12-25', '09:00:00') }]);
  await ctx.maintain();
  const connect = await post('/api/drive/connect', { accountId: customer.accountId, timeZone: 'America/New_York' }).expect(303);
  ctx.google.addCode('google-code');
  await request(ctx.app).get('/api/drive/callback').set('Cookie', cookie)
    .query({ state: new URL(connect.headers.location).searchParams.get('state'), code: 'google-code' }).expect(303);

  const send = (type, attributes) => deliver(ctx.app, ringPayload({ accountId: customer.accountId, type, attributes })).expect(200);
  const syncPc = companion ? await pairPc(ctx, post) : async () => {};
  let serial = 0;
  const saveClip = async (camera, start, seconds, kind = 'motion', subType) => {
    now = start + seconds * SECOND + 20 * SECOND;
    const end = start + seconds * SECOND;
    ctx.fake.setEvents(camera, [{ id: `event-${(serial += 1)}`, type: kind, start, end, preroll: 0 }]);
    await (kind === 'ding'
      ? send('button_press', { source: camera, timestamp: start + 2 * SECOND })
      : send('motion_detected', { source: camera, timestamp: start + 2 * SECOND, ...(subType && { sub_type: subType }) }));
    await ctx.queue.idle();
    now += 2 * MINUTE;
    await ctx.backup.runDue();
    await syncPc();
  };
  return { ctx, cookie, post, send, saveClip };
}

/** Twenty-three ordinary days: a few clips a day, more on some, from a repeatable sequence. */
async function ordinaryDays({ saveClip, ctx }) {
  let seed = 7;
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let day = at('11-25', '00:00:00'); day < at('12-18', '00:00:00'); day += DAY) {
    const times = Array.from({ length: 5 + next(6) }, () => day + (7 * 60 + next(14 * 60)) * MINUTE + next(60) * SECOND)
      .filter((time) => time > at('11-25', '10:00:00')).sort((a, b) => a - b);
    for (const time of times) {
      const { id } = CAMERAS[next(3)];
      const kind = id === 'front' && next(4) === 0 ? 'ding' : 'motion';
      await saveClip(id, time, 18 + next(40), kind, [undefined, 'human', 'vehicle'][next(3)]);
    }
    await ctx.maintain();
  }
}

async function theDay(house) {
  const { saveClip, send, ctx } = house;
  await saveClip('drive', at('12-18', '08:07:31'), 34, 'motion', 'vehicle');
  await saveClip('front', at('12-18', '11:20:12'), 26, 'motion', 'human');
  now = at('12-18', '13:40:05');
  await send('device_offline', { source: 'garage', source_type: 'devices', timestamp: at('12-18', '13:40:00') });
  await ctx.queue.idle();
  await saveClip('drive', at('12-18', '13:46:18'), 41, 'motion', 'vehicle');
  await saveClip('front', at('12-18', '13:47:02'), 48, 'motion', 'package_delivery');
  now = at('12-18', '13:55:04');
  await send('device_online', { source: 'garage', source_type: 'devices', timestamp: at('12-18', '13:55:00') });
  await ctx.queue.idle();
  await saveClip('front', at('12-18', '13:58:40'), 37, 'motion', 'human');
  await saveClip('drive', at('12-18', '13:59:26'), 29, 'motion', 'human');
  now = at('12-18', '14:21:00');
  await ctx.maintain();
}

async function missingPackage({ ctx, post }) {
  const created = await post('/api/incidents', { title: 'Missing package', note: 'Left on the porch at 1:47 PM. Gone when I got home.' }).expect(303);
  const id = created.headers.location.split('/').pop();
  const clips = (await ctx.stores.clips.listByAccount(customer.accountId)).filter((clip) => clip.eventTime > at('12-18', '13:30:00'));
  for (const clip of clips) await post(`/api/incidents/${id}/clips`, { clipId: clip.id }).expect(303);
  return { id };
}

// ---- Chrome ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-capture-'));
const chrome = spawn(env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port] = readFileSync(portFile, 'utf8').split('\n');
const target = (await (await globalThis.fetch(`http://127.0.0.1:${port}/json`)).json()).find(({ type }) => type === 'page');
const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener('open', done));
let serial = 0;
const waiting = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  waiting.get(message.id)?.(message.result);
});
const call = (method, params = {}) => new Promise((done) => {
  waiting.set((serial += 1), done);
  socket.send(JSON.stringify({ id: serial, method, params }));
});

// ---- What the fake Ring answers when the app asks for a clip's picture ----
/** One JPEG of 320 x 180, the size the app asks Ring for. */
async function drawSample(name, options) {
  const photo = scene(name, options).replace(/\.\.\/assets\/([\w-]+\.jpg)/, (_, file) =>
    `data:image/jpeg;base64,${readFileSync(new URL(`../pine-v4/assets/${file}`, import.meta.url)).toString('base64')}`);
  const html = `<!doctype html><style>body{margin:0;width:320px;height:180px;overflow:hidden;position:relative}.scene{display:block;width:320px;height:180px}
    .night{filter:grayscale(1) brightness(.62) contrast(1.15)}b{position:absolute;left:0;right:0;top:0;background:#fff;color:#000;font:800 46px/56px Arial;text-align:center}</style>${photo}<b>SAMPLE</b>`;
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 180, deviceScaleFactor: 1, mobile: false });
  const { frameTree } = await call('Page.getFrameTree');
  await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(400);
  const { data } = await call('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  return Buffer.from(data, 'base64');
}

async function samplePictures() {
  const day = { front: await drawSample('porch'), drive: await drawSample('drive'), garage: await drawSample('driveCar') };
  const night = { front: await drawSample('porch', { night: true }), drive: await drawSample('drive', { night: true }), garage: await drawSample('driveCar', { night: true }) };
  const parcel = await drawSample('porch', { parcel: true });
  return (camera, time) => {
    if (camera === 'front' && time > at('12-18', '13:47:00') && time < at('12-18', '13:58:00')) return parcel;
    const hour = new RealDate(time - 5 * 60 * MINUTE).getUTCHours();
    return (hour >= 7 && hour < 17 ? day : night)[camera];
  };
}

function testCameraPictures(folder) {
  const files = readdirSync(folder).filter((name) => /\.jpe?g$/i.test(name)).sort();
  const byCamera = Object.fromEntries(CAMERAS.map(({ id }) => [id, files.filter((name) => name.toLowerCase().startsWith(id)).map((name) => readFileSync(join(folder, name)))]));
  for (const { id } of CAMERAS) if (!byCamera[id].length) throw new Error(`${folder} has no JPEG whose name starts with "${id}"`);
  const chosen = new Map();
  return (camera, time) => {
    const key = `${camera} ${time}`;
    if (!chosen.has(key)) chosen.set(key, byCamera[camera][[...chosen.keys()].filter((other) => other.startsWith(`${camera} `)).length % byCamera[camera].length]);
    return chosen.get(key);
  };
}

const pictureOf = pictureFolder ? testCameraPictures(pictureFolder) : await samplePictures();
function answerPictures(fake) {
  const answer = fake.fetch;
  fake.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname !== 'media.ring.test' || url.pathname !== '/image') return answer(input, init);
    const [camera, time] = url.searchParams.get('label').split('|');
    return new globalThis.Response(new Uint8Array(pictureOf(camera, Number(time))));
  };
}

/** Serves the app to Chrome as the signed-in sample customer, and photographs one region of each page. */
async function photograph({ ctx, cookie }, shots) {
  const server = createServer((req, res) => {
    req.headers.cookie = cookie;
    ctx.app(req, res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  for (const { name, path, width, height, parts, pad: [side, top, bottom] } of shots) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${path}` });
    await sleep(900);
    // The region is the box around `parts`, so a page that moves things keeps the same picture, and one that drops them stops here.
    const { result } = await call('Runtime.evaluate', { returnByValue: true, expression: `(() => {
      // "h2:Plan" is the card or section with that heading. "h2:Plan > p" is the first paragraph in it,
      const find = (part) => {
        const [, title, rest] = part.match(/^h2:([^>]+?)(?: > (.+))?$/) ?? [];
        if (!title) return document.querySelector(part);
        const box = [...document.querySelectorAll('main .panel, main section')].find((box) => box.querySelector('h2')?.textContent.trim() === title);
        return rest ? box?.querySelector(rest) : box;
      };
      const boxes = ${JSON.stringify(parts)}.map((part) => find(part)?.getBoundingClientRect());
      if (!boxes.every((box) => box?.width)) return null;
      const x = Math.min(...boxes.map((box) => box.left)), y = Math.min(...boxes.map((box) => box.top));
      return { x, y, width: Math.max(...boxes.map((box) => box.right)) - x, height: Math.max(...boxes.map((box) => box.bottom)) - y };
    })()` });
    const box = result.value;
    if (!box) throw new Error(`${name}: ${path} does not show all of ${parts.join(', ')}`);
    const clip = { x: box.x - side, y: box.y - top, width: box.width + 2 * side, height: box.height + top + bottom, scale: 2 };
    const { data } = await call('Page.captureScreenshot', { format: 'png', clip });
    writeFileSync(join(out, `${name}.png`), data, 'base64');
    log(`captured ${name}, ${Math.round(clip.width)} x ${Math.round(clip.height)} on the page`);
  }
  server.close();
}

try {
  // A merge made only for this capture is not on GitHub, so the merged commits are recorded instead.
  const commits = execFileSync('git', ['-C', app, 'log', '-1', '--format=%H %P'], { encoding: 'utf8' }).trim().split(' ');
  const appCommits = commits.length > 2 ? commits.slice(1) : commits.slice(0, 1);

  // The narrowest phone the app supports: fewer pixels across, so the same words are larger in a frame.
  const phone = { width: 320, height: 2400 };
  // One pixel inside the card, so the page around it never shows at an edge.
  const flush = [-1, -1, -1];
  // A common phone width, where a clip's kind and camera share one line and two rows fit in a frame.
  const usualPhone = { width: 390, height: 2400 };
  const house = await household(false);
  await ordinaryDays(house);
  await theDay(house);
  const { id } = await missingPackage(house);
  const incident = `/incidents/${id}`;
  await photograph(house, [
    { name: 'drive', path: '/settings', ...phone, parts: ['h2:Storage > li:first-child .tick', 'h2:Storage > li:first-child strong'], pad: [11, 8, 17] },
    { name: 'clips', path: '/clips', ...usualPhone, parts: ['.clip-row:nth-child(3) .thumb', '.clip-row:nth-child(3) .clip-body', '.clip-row:nth-child(4) .thumb'], pad: [15, 9, 9] },
    { name: 'vault', path: '/clips', ...phone, parts: ['.vault'], pad: flush },
    { name: 'incident', path: incident, ...phone, parts: ['.m-case .inc-facts .chip:last-child', '.m-case .btn.gold'], pad: [18, 18, 7] },
  ]);
  // The PC and NAS swaps need the companion program switched on.
  const pcHouse = await household(true);
  await ordinaryDays(pcHouse);
  await theDay(pcHouse);
  await photograph(pcHouse, [
    { name: 'pc-vault', path: '/clips', ...phone, parts: ['.vault'], pad: flush },
    { name: 'pc-storage', path: '/settings', ...phone, parts: ['h2:Storage > .rows'], pad: flush },
  ]);
  writeFileSync(join(out, 'source.json'), `${JSON.stringify({ appCommits, pictures: pictureFolder ? 'test cameras' : 'sample' }, null, 2)}\n`);
} finally {
  chrome.kill();
  for (const server of servers) server.closeAllConnections();
  await vite.close();
}
exit(0);
