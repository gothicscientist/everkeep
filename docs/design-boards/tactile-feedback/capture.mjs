// Holds the small moments of the real app still, to look at them one frame at a time: the first
// saved clip, a later save, the case downloads, and the clip line on a 320 px phone.
// The app, its script and the bytes are real. Ring, Google and the slow network are stand-ins.
// Run: node capture.mjs <app checkout with node_modules> <output folder> [phone | desktop]

import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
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

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [phone | desktop]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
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

async function linked({ plan = true, cameras = CAMERAS.slice(0, 2), ends = planEnds, tour = false } = {}) {
  now = at('01', '09:00:00');
  const ctx = setup();
  ctx.fake.setDevices(customer.accountId, cameras);
  if (plan) {
    ctx.fake.setSubscriptions(customer.accountId, [
      { devices: ['front', 'drive'], expiresAt: ends },
    ]);
  }
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  if (!tour) await ctx.stores.users.setTourSeen((await ctx.stores.users.findByEmail(customer.email)).id);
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
function withPictures(house) {
  const { fake } = house.ctx;
  const answer = fake.fetch;
  fake.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname !== 'media.ring.test' || url.pathname !== '/image') return answer(input, init);
    const [camera] = (url.searchParams.get('label') ?? '').split('|');
    return new globalThis.Response(new Uint8Array(pictures[camera] ?? pictures.front), { headers: { 'content-type': 'image/jpeg' } });
  };
  return house;
}

// ---- One moment, held still ----
const problems = [];
let size;
async function open(house, path, { width, height, reduced = false }) {
  current = house;
  size = { width, height };
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }],
  });
  await call('Page.navigate', { url: `${local}${path}` });
  await sleep(600);
}
/** Holds every animation at `ms` after its start, so a frame is the same on each run. */
const hold = (ms) => evaluate(`(() => {
  for (const a of document.getAnimations()) { a.pause(); a.currentTime = ${ms}; }
})()`);
async function shoot(name, { check = false, part } = {}) {
  await sleep(60);
  if (check) for (const fault of (await evaluate(measure(size.width))).faults) problems.push(`${name}: ${fault}`);
  let clip;
  if (part) {
    const box = await evaluate(`(() => { const { x, y, width, height } = document.querySelector('${part}').getBoundingClientRect(); return { x: x + scrollX - 12, y: y + scrollY - 12, width: width + 24, height: height + 24 }; })()`);
    clip = { ...box, scale: 1 };
  }
  const { data } = await call('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) });
  writeFileSync(join(out, `${name}.png`), data, 'base64');
  log(`captured ${name}`);
}
/** The page asks the server again, as it does when somebody comes back to it. */
const look = async () => {
  await evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
  await sleep(350);
};

/** One clip that is still copying: the next house.work() saves it. */
const arrives = (house, camera, day, time, seconds, kind, subType) =>
  house.event(camera, at(day, time), seconds, kind, subType);
async function save(house) {
  await house.work();
  now += 10 * MINUTE;
  await house.ctx.backup.runDue();
}

async function firstClip(where, view) {
  for (const reduced of [false, true]) {
    const house = withPictures(await connected());
    await arrives(house, 'front', '01', '16:47:02', 27, 'motion', 'package_delivery');
    await open(house, '/clips', { ...view, reduced });
    if (!reduced) await shoot(`first-0-waiting-${where}`, { check: true });
    await save(house);
    await look();
    if (reduced) {
      await shoot(`first-9-reduced-${where}`, { check: true });
      continue;
    }
    for (const ms of [120, 480, 900, 1300]) {
      await hold(ms);
      await shoot(`first-${String(ms).padStart(4, '0')}ms-${where}`);
    }
    await hold(4000);
    await shoot(`first-5-after-${where}`, { check: true });
  }
}

async function laterSave(where, view) {
  const house = withPictures(await connected());
  for (const [camera, time, kind, subType] of [['drive', '09:41:10', 'motion', 'vehicle'], ['front', '12:20:31', 'ding'], ['drive', '14:05:00', 'motion', 'vehicle']]) {
    await arrives(house, camera, '02', time, 34, kind, subType);
    await save(house);
  }
  await arrives(house, 'front', '02', '16:47:02', 27, 'motion', 'package_delivery');
  await open(house, '/clips', view);
  await save(house);
  await look();
  for (const ms of [250, 950]) {
    await hold(ms);
    await shoot(`later-${String(ms).padStart(4, '0')}ms-${where}`);
  }
  await hold(4000);
  await shoot(`later-5-after-${where}`, { check: true });
}

/** The real bytes of the real answer, let through one share at a time. */
const slowNetwork = `(() => {
  const real = window.fetch;
  window.fetch = async (...args) => {
    const answer = await real(...args);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    let sent = 0;
    await new Promise((go) => (window.first = go));
    const body = new ReadableStream({ start(c) {
      window.upTo = (share) => { const end = Math.ceil(bytes.length * share); c.enqueue(bytes.slice(sent, end)); sent = end; if (share === 1) c.close(); };
      window.cut = () => c.error(new Error('cut off'));
    } });
    const headers = new Headers(answer.headers);
    headers.set('content-length', bytes.length);
    return new Response(body, { status: answer.status, headers });
  };
})()`;

async function downloads(where, view) {
  const house = withPictures(await connected());
  for (const [camera, time, kind, subType] of [['drive', '16:41:10', 'motion', 'vehicle'], ['front', '16:47:02', 'motion', 'package_delivery']]) {
    await arrives(house, camera, '02', time, 34, kind, subType);
    await save(house);
  }
  const created = await house.post('/api/incidents', { title: 'Missing package', note: 'Left on the porch at 4:47 PM.' }).expect(303);
  const incident = new URL(created.headers.location, ORIGIN).pathname;
  for (const clip of await house.ctx.stores.clips.listByAccount(customer.accountId)) {
    await house.post(`/api${incident}/clips`, { clipId: clip.id }).expect(303);
  }
  const part = '.m-case';
  const press = async (selector) => {
    await evaluate(`document.querySelector('${selector}').click()`);
    await sleep(500);
  };
  const letIn = async (share) => {
    await evaluate(`(async () => { window.first?.(); await new Promise((r) => setTimeout(r, 60)); window.upTo(${share}); })()`);
    await sleep(share === 1 ? 120 : 400);
  };
  await call('Browser.setDownloadBehavior', { behavior: 'deny' });
  for (const [kind, selector] of [['zip', '[data-export-trigger]'], ['pdf', '.m-case a[href$="summary.pdf"]']]) {
    await open(house, incident, view);
    await evaluate(slowNetwork);
    if (kind === 'zip') await shoot(`zip-0-start-${where}`, { check: true });
    await press(selector);
    if (kind === 'pdf' && !(await evaluate(`Boolean(document.querySelector('[data-pdf]'))`))) continue; // before: a plain link
    await shoot(`${kind}-1-preparing-${where}`, { part });
    await letIn(0.42);
    await shoot(`${kind}-2-42-${where}`, { part });
    if (kind === 'zip') await shoot(`zip-2-page-${where}`, { check: true });
    await letIn(1);
    await hold(430);
    await shoot(`${kind}-3-check-${where}`, { part });
    await hold(4000);
    await shoot(`${kind}-4-done-${where}`, { part });
    if (kind === 'zip') await shoot(`zip-4-page-${where}`, { check: true });
    await sleep(3000);
    await shoot(`${kind}-5-later-${where}`, { part });
    if (kind === 'zip') {
      // Then a PDF that fails: its red words must not sit inside the green ring of the ZIP.
      await press('[data-pdf]');
      await letIn(0.42);
      await evaluate('window.cut()');
      await sleep(200);
      await shoot(`zip-6-then-pdf-cut-${where}`, { part, check: true });
      continue;
    }
    // The connection breaks half way: no check.
    await press(selector);
    await letIn(0.42);
    await evaluate('window.cut()');
    await sleep(200);
    await shoot(`pdf-6-cut-${where}`, { part, check: true });
  }
}

/** The longest line on the narrowest phone. */
async function narrow() {
  const house = withPictures(await connected());
  for (const [camera, time, seconds] of [['front', '11:20:00', 26], ['drive', '12:34:56', 95]]) {
    await arrives(house, camera, '02', time, seconds, 'motion', 'human');
    await save(house);
  }
  await arrives(house, 'front', '02', '12:47:02', 154, 'motion', 'package_delivery');
  for (const [width, zoom] of [[320, 1], [320, 1.3], [390, 1]]) {
    await open(house, '/clips', { width, height: 844, reduced: true });
    // Larger text, as some people set it in their phone.
    if (zoom !== 1) await evaluate(`for (const el of document.querySelectorAll('.clip-meta, .clip-title')) el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) * ${zoom} + 'px'`);
    await shoot(`dot-${width}-${zoom}`, { check: zoom === 1, part: '.clip-list' });
  }
}

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const jobs = { phone: [[firstClip, 'phone', PHONE], [laterSave, 'phone', PHONE], [downloads, 'phone', PHONE], [narrow]], desktop: [[firstClip, 'desktop', DESKTOP], [laterSave, 'desktop', DESKTOP], [downloads, 'desktop', DESKTOP]] };
try {
  for (const [job, ...rest] of jobs[argv[4]] ?? [...jobs.phone, ...jobs.desktop]) await job(...rest);
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  server.close();
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
