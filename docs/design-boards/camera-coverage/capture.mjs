// Photographs how the REAL Everkeep app says which cameras are saving and which are not:
// Cameras, Clips, Settings and the monthly email, in mixed households.
// Ring and Google are the in-process fakes from test/helpers, so names and clips are sample data.
// Run: node capture.mjs <app checkout with node_modules> <folder for the pictures> [scene ...]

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

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [scene ...]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const wanted = argv.slice(4);
mkdirSync(out, { recursive: true });

// The app's clock, so dates are the same on every run.
const RealDate = Date;
let now = RealDate.parse('2026-11-10T14:00:00Z');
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

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const DOOR = { id: 'front', name: 'Front Door' };
const DRIVE = { id: 'drive', name: 'Driveway' };
const GARAGE = { id: 'garage', name: 'Garage' };
const SHED = { id: 'shed', name: 'Shed', encrypted: true };
const NURSERY = { id: 'nursery', name: 'Nursery', encrypted: true };
const LONG = { id: 'long', name: 'BackyardGateCameraNextToTheOldGardenShed1234' };

/** A linked household. `plan` lists the paid cameras; `clips` are the saved ones per camera. */
async function home({ cameras, plan, drive = true, clips = 6, missed = {} }) {
  now = RealDate.parse('2026-11-10T14:00:00Z');
  const mail = [];
  const ctx = setup({
    emailTransport: { send: async (message) => { mail.push(message); return { messageId: `m-${mail.length}` }; } },
  });
  ctx.fake.setDevices(customer.accountId, cameras);
  ctx.fake.setSubscriptions(customer.accountId, [{ devices: plan, expiresAt: now + 45 * DAY }]);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  const user = await ctx.stores.users.findByEmail(customer.email);
  await ctx.stores.users.setTourSeen(user.id);
  await ctx.stores.users.setTimeZone(user.id, 'America/New_York');
  if (drive) {
    const connect = await request(ctx.app).post('/api/drive/connect').set('Cookie', cookie).set('Origin', ORIGIN)
      .type('form').send({ accountId: customer.accountId, timeZone: 'America/New_York' }).expect(303);
    ctx.google.addCode('google-code');
    await request(ctx.app).get('/api/drive/callback').set('Cookie', cookie)
      .query({ state: new URL(connect.headers.location).searchParams.get('state'), code: 'google-code' }).expect(303);
  }
  let serial = 0;
  const add = (camera, status, eventTime, reason) => ctx.stores.clips.add({
    id: `clip-${(serial += 1)}`, accountId: customer.accountId, deviceId: camera.id, deviceName: camera.name,
    kind: 'motion', eventTime, createdAt: eventTime, status, attempts: 1, ...(reason && { reason }),
    ...(status === 'saved' && { saved: { start: eventTime, end: eventTime + 24_000, prerollOffset: null, fileIds: [`file-${serial}`] } }),
  });
  const readable = cameras.filter(({ id, encrypted }) => plan.includes(id) && !encrypted);
  for (let i = 0; drive && i < clips; i++) await add(readable[i % readable.length], 'saved', now + i * 3 * DAY + 5 * MINUTE);
  now = RealDate.parse('2026-11-28T15:20:00Z');
  for (const camera of cameras) {
    for (let i = 0; i < (missed[camera.id] ?? 0); i++) await add(camera, 'not_saved', now - (i + 1) * 90 * MINUTE, 'not_subscribed');
  }
  await ctx.maintain();
  /** The email that the real alert engine sends on the 2nd of December. */
  const monthly = async () => {
    ctx.fake.setSubscriptions(customer.accountId, [{ devices: plan, expiresAt: RealDate.parse('2026-12-31T12:00:00Z') }]);
    for (const day of ['2026-12-02T15:00:00Z', '2026-12-03T16:00:00Z']) {
      now = RealDate.parse(day);
      await ctx.maintain();
      await ctx.alerts.runDue();
    }
    const found = mail.find(({ subject }) => subject.includes('saved in November'));
    if (!found) throw new Error(`No monthly email, only: ${mail.map(({ subject }) => subject).join(' | ')}`);
    writeFileSync(join(out, 'monthly.txt'), `${found.subject}\n\n${found.text}\n`);
    return { ctx: { app: (_req, res) => res.setHeader('content-type', 'text/html; charset=utf-8').end(found.html) }, cookie: '', path: '/' };
  };
  return { ctx, cookie, monthly, at: (path) => ({ ctx, cookie, path }) };
}

const allSaving = { cameras: [DOOR, DRIVE], plan: ['front', 'drive'] };
const oneOut = { cameras: [DOOR, DRIVE, GARAGE], plan: ['front', 'drive'], missed: { garage: 9 } };
const mixed = {
  cameras: [DOOR, { ...DRIVE, offline: true }, GARAGE, NURSERY, SHED], plan: ['front', 'drive', 'nursery'], missed: { garage: 9 },
};
const long = { cameras: [DOOR, LONG, { ...LONG, id: 'long2', name: `${LONG.name}Two` }, GARAGE], plan: ['front'], missed: { long: 1 } };
const unsure = { cameras: [{ ...DOOR, missing: ['configurations'] }, DRIVE], plan: ['front', 'drive'] };

const scenes = {
  'cameras-all': async () => (await home(allSaving)).at('/ring/linked'),
  'cameras-one-out': async () => (await home(oneOut)).at('/ring/linked'),
  'cameras-mixed': async () => (await home(mixed)).at('/ring/linked'),
  'cameras-no-drive': async () => (await home({ ...oneOut, drive: false })).at('/ring/linked'),
  'cameras-unsure': async () => (await home(unsure)).at('/ring/linked'),
  'cameras-long': async () => (await home(long)).at('/ring/linked'),
  'cameras-motion-off': async () => (await home({ cameras: [DOOR, { ...DRIVE, motion: 'off' }], plan: ['front', 'drive'] })).at('/ring/linked'),
  'clips-all': async () => (await home(allSaving)).at('/clips'),
  'clips-one-out': async () => (await home(oneOut)).at('/clips'),
  'clips-mixed': async () => (await home(mixed)).at('/clips'),
  'clips-long': async () => (await home(long)).at('/clips'),
  'clips-search-out': async () => (await home(oneOut)).at('/clips?camera=garage'),
  'clips-search-encrypted': async () => (await home(mixed)).at('/clips?camera=shed'),
  'settings-mixed': async () => (await home(mixed)).at('/settings'),
  'email-all': async () => (await home(allSaving)).monthly(),
  'email-one-out': async () => (await home(oneOut)).monthly(),
  'email-mixed': async () => (await home(mixed)).monthly(),
  'email-long': async () => (await home(long)).monthly(),
  'email-drive-out': async () => {
    const context = await home(oneOut);
    const record = await context.ctx.stores.drive.get(customer.accountId);
    await context.ctx.stores.drive.put({ ...record, status: 'needs_reconnect', connectedAt: now });
    return context.monthly();
  },
};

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
const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

/** Runs in the page: width, contrast and finger size. */
const measure = `(async () => {
  await document.fonts.ready;
  const faults = [];
  if (document.documentElement.scrollWidth > innerWidth) faults.push('wider than the screen');
  const numbers = (c) => { const n = (c.match(/[\\d.]+/g) ?? []).map(Number); return [n[0], n[1], n[2], n[3] ?? 1]; };
  const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const text = words.currentNode.data.trim();
    const el = words.currentNode.parentElement;
    if (!text || el.closest('script, style, .sr-only, .skip') || !el.checkVisibility({ opacityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(words.currentNode);
    const box = range.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    if (box.right > innerWidth + 0.5 || box.left < -0.5) faults.push('"' + text.slice(0, 40) + '" leaves the screen');
    // Words that stick out of their own cell run into the next one.
    const cell = el.closest('td');
    if (cell && box.right > cell.getBoundingClientRect().right + 0.5) faults.push('"' + text.slice(0, 40) + '" leaves its column');
    const style = getComputedStyle(el);
    let behind = el, picture = false;
    while (behind && numbers(getComputedStyle(behind).backgroundColor)[3] === 0) {
      if (getComputedStyle(behind).backgroundImage !== 'none') picture = true;
      behind = behind.parentElement;
    }
    // A color over a gradient or the drawn night sky cannot be read from the styles.
    if (el.closest('.vault, .solo-hero') || picture || (behind && getComputedStyle(behind).backgroundImage !== 'none')) continue;
    const [a, b] = [light(numbers(style.color)), light(behind ? numbers(getComputedStyle(behind).backgroundColor) : [255, 255, 255])];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const need = size >= 24 || (size >= 18.66 && style.fontWeight >= 700) ? 3 : 4.5;
    if (ratio < need) faults.push('"' + text.slice(0, 40) + '" has contrast ' + ratio.toFixed(2));
    // The chart uses 11 px at 320 px, to leave room for four digits.
    if (size < (el.closest('.bars') ? 11 : 12)) faults.push('"' + text.slice(0, 40) + '" is ' + size + ' px');
  }
  for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.matches('.skip') || el.closest('[inert]')) continue;
    if (getComputedStyle(el).display === 'inline') continue;
    const { height, width } = el.getBoundingClientRect();
    if (width && height < 43.9) faults.push('"' + (el.innerText || el.name).trim().slice(0, 40) + '" is ' + Math.round(height) + ' px tall');
  }
  return [...new Set(faults)];
})()`;

const SIZES = { small: { width: 320, height: 640 }, phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const problems = [];

try {
  for (const [name, prepare] of Object.entries(scenes)) {
    if (wanted.length && !wanted.some((part) => name.includes(part))) continue;
    const { ctx, cookie, path } = await prepare();
    const server = createServer((req, res) => {
      req.headers.cookie = cookie;
      ctx.app(req, res);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    for (const [size, { width, height }] of Object.entries(SIZES)) {
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: width < 700 });
      await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${path}` });
      await sleep(500);
      for (const fault of await evaluate(measure)) problems.push(`${name}-${size}: ${fault}`);
      const tall = Math.min(await evaluate('document.documentElement.scrollHeight'), 2600);
      const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: tall, scale: 1 } });
      writeFileSync(join(out, `${name}-${size}.png`), Buffer.from(data, 'base64'));
    }
    server.close();
    log(`captured ${name}`);
  }
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
