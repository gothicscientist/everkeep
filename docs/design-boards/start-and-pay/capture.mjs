// Captures before/after screenshots of all primary Everkeep screens at 390px mobile and 1280px desktop.
// Uses the real Express app with in-process Ring/Google fakes from test/helpers.
// Run: node capture.mjs <app checkout with node_modules> <output folder> [scene ...]

import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL, URL, URLSearchParams } from 'node:url';
import { scene } from '../front-door/scenes.mjs';

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [scene ...]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const wanted = argv.slice(4);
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
const server = createServer(async (req, res) => {
  req.headers.cookie = current.cookie;
  // Stands in for Ring's small pictures, with drawings.
  const id = current.drawn && /^\/clips\/([^/]+)\/picture\.jpg$/.exec(req.url)?.[1];
  if (id) {
    const clip = await current.ctx.stores.clips.get(decodeURIComponent(id));
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(scene({
      camera: clip.deviceId,
      package: clip.subType === 'package_delivery',
      hour: new RealDate(clip.eventTime - 5 * 60 * MINUTE).getUTCHours(),
    }));
    return;
  }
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

const { setup, link, linkParams, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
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

const MOTION_OFF = [{ ...CAMERAS[0], motion: 'off' }, CAMERAS[1]];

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
const no = { plan: false };

/** An ordinary week with nothing wrong, for the pictures of the app on the front page. */
async function calmWeek() {
  const house = await connected();
  const clips = [];
  for (let day = 1; day <= 6; day++) {
    for (const [camera, time, seconds, kind, subType] of [
      ['drive', '07:48:12', 31, 'motion', 'vehicle'],
      ['front', '12:06:40', 26, 'motion', 'package_delivery'],
      ['front', '15:22:08', 24, 'ding'],
      ['drive', '17:41:10', 38, 'motion', 'vehicle'],
    ]) clips.push([camera, at(`0${day}`, time), seconds, kind, subType]);
  }
  for (const clip of clips.filter(([, start]) => start > now)) {
    await house.event(...clip);
    await house.work();
    now += 10 * MINUTE;
    await house.ctx.backup.runDue();
    await house.ctx.maintain();
  }
  now = at('06', '18:00:00');
  await house.ctx.maintain();
  return house;
}

/** The server without Ring keys: only the public pages. */
async function beforeKeys() {
  const { createApp } = await vite.ssrLoadModule('/src/app.ts');
  const { publicPagesRouter } = await vite.ssrLoadModule('/src/routes/publicPages.ts');
  const company = { name: 'Sample Company', address: '1 Sample Street', state: 'Delaware', since: '2026', emailDomain: 'example.com', effectiveDate: '2026-12-01' };
  return { ctx: { app: createApp({ notReady: () => 'not_configured', routers: [publicPagesRouter({ company, pc: false, app: false })] }) }, cookie: '' };
}

const scenes = {
  '01-link-ring': async () => ({
    ...(await linked(no)),
    cookie: '',
    path: `/ring/link?${new URLSearchParams(linkParams(customer))}`,
  }),
  '00-first-visit': async () => ({ ...(await linked({ ...no, tour: true })), path: '/ring/linked' }),
  '02-start-plan': async () => ({ ...(await linked(no)), path: '/ring/linked' }),
  '03-start-plan-checked': async () => ({ ...(await linked(no)), path: '/ring/linked?checked=1' }),
  '04-connect-drive': async () => ({ ...(await linked()), path: '/ring/linked' }),
  '05-first-clip-cameras': async () => ({ ...(await connected()), path: '/ring/linked' }),
  '06-plan-ended': async () => ({ ...(await ended()), path: '/ring/linked' }),
  '11-clips-no-plan': async () => ({ ...(await linked(no)), path: '/clips' }),
  '12-clips-connect-drive': async () => ({ ...(await linked()), path: '/clips' }),
  '13-clips-first-clip': async () => ({ ...(await connected()), path: '/clips' }),
  '14-clips-plan-ended': async () => ({ ...(await ended()), path: '/clips' }),
  '21-setup-no-plan': async () => ({ ...(await linked(no)), path: '/onboarding' }),
  '22-setup-connect-drive': async () => ({ ...(await linked()), path: '/onboarding' }),
  '23-setup-first-clip': async () => ({ ...(await connected()), path: '/onboarding' }),
  '24-setup-one-motion-off': async () => ({ ...(await connected({ cameras: MOTION_OFF })), path: '/onboarding' }),
  '25-setup-all-motion-off': async () => ({
    ...(await connected({ cameras: MOTION_OFF.map((camera) => ({ ...camera, motion: 'off' })) })),
    path: '/onboarding',
  }),
  '15-clips-one-motion-off': async () => ({ ...(await connected({ cameras: MOTION_OFF })), path: '/clips' }),
  '31-settings-no-plan': async () => ({ ...(await linked(no)), path: '/settings' }),
  '41-front': async () => ({ ...(await linked(no)), cookie: '', path: '/', wide: true }),
  '42-how-it-works': async () => ({ ...(await linked(no)), cookie: '', path: '/how-it-works', wide: true }),
  '43-how-signed-in': async () => ({ ...(await connected()), path: '/how-it-works' }),
  '44-front-before-keys': async () => ({ ...(await beforeKeys()), path: '/' }),
  '51-app-clips': async () => ({ ...(await calmWeek()), path: '/clips', picture: 'clips', drawn: true }),
  '52-app-plan': async () => ({ ...(await linked(no)), path: '/ring/linked', picture: 'plan' }),
  '53-app-drive': async () => ({ ...(await linked()), path: '/ring/linked', picture: 'drive' }),
  '32-settings-plan-ended': async () => ({ ...(await ended()), path: '/settings' }),
};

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
    if (el.closest('.front-words, .how')) {
      const moon = document.querySelector('.night-moon')?.getBoundingClientRect();
      if (moon) {
        const dx = Math.max(0, Math.abs(box.x + box.width / 2 - moon.x - moon.width / 2) - box.width / 2);
        const dy = Math.max(0, Math.abs(box.y + box.height / 2 - moon.y - moon.height / 2) - box.height / 2);
        if (Math.hypot(dx, dy) < moon.width * 35 / 120) faults.push('moon behind ' + text.slice(0, 40));
      }
    }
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
  if (document.body.matches('.night-front, .night-how')) {
    for (const el of document.querySelectorAll('.front-price, .how-start h2')) {
      if (el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) + 1) faults.push(el.innerText + ' wraps');
    }
    for (const landscape of document.querySelectorAll('.night-hills, .night-floor')) {
      const bounds = landscape.getBoundingClientRect();
      const art = landscape.querySelector('path').getBoundingClientRect();
      if (art.top <= bounds.top || art.bottom > bounds.bottom + 1) faults.push('clipped ' + landscape.getAttribute('class'));
    }
    const phone = document.querySelector('.front .phone')?.getBoundingClientRect();
    if (phone && phone.bottom < document.querySelector('.night-foot').getBoundingClientRect().top) faults.push('phone above ground');
    for (const el of document.querySelectorAll('.night-pine, .night-moon')) {
      const box = el.getBoundingClientRect();
      if (box.left < 0 || box.right > scrollWidth) faults.push('clipped ' + el.getAttribute('class'));
      if (phone && box.right > phone.left + 1 && box.left < phone.right - 1 && box.bottom > phone.top) {
        faults.push(el.getAttribute('class') + ' overlaps phone');
      }
    }
    if ([...document.images].some(img => !img.naturalWidth)) faults.push('missing phone picture');
  }
  return { faults: [...new Set(faults)], scrollHeight, visibleWords };
})()`;

const SIZES = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
};
const MORE_SIZES = [
  [375, 812], [430, 932], [560, 480], [600, 900], [768, 1024], [844, 390], [900, 700],
  [900, 1200], [1024, 768], [1100, 800], [1440, 900], [1920, 1080], [2560, 1440],
];
const wholePage = async (width) => {
  const height = await evaluate('document.documentElement.scrollHeight');
  return call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
};
const problems = [];
// A run of some scenes keeps the numbers of the others.
const metricsFile = join(out, 'metrics.json');
const metrics = existsSync(metricsFile) ? JSON.parse(readFileSync(metricsFile, 'utf8')) : {};

try {
  for (const [name, prepare] of Object.entries(scenes)) {
    if (wanted.length && !wanted.some((part) => name.includes(part))) continue;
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
      const res = await evaluate(measure(width));
      metrics[`${name}-${size}`] = { words: res.visibleWords, height: res.scrollHeight };
      for (const fault of res.faults) problems.push(`${name}-${size}: ${fault}`);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-${size}.png`), data, 'base64');
      // The app inside the phone on the public pages: copy these to assets/ui/front.
      if (current.picture && size === 'mobile') {
        const webp = await call('Page.captureScreenshot', {
          format: 'webp', quality: 90, clip: { x: 0, y: 0, width, height, scale: 0.75 },
        });
        writeFileSync(join(out, `${current.picture}.webp`), webp.data, 'base64');
      }
      // The whole page too, to read what is under the fold.
      if (size === 'mobile' || current.wide) {
        const full = await call('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width, height: res.scrollHeight, scale: 0.5 },
        });
        const suffix = size === 'mobile' ? 'full' : 'desktop-full';
        writeFileSync(join(out, `${name}-${suffix}.png`), full.data, 'base64');
      }
    }

    // The narrowest phone.
    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
    await call('Page.reload');
    await sleep(450);
    for (const fault of (await evaluate(measure(320))).faults) problems.push(`${name}-320: ${fault}`);
    const small = current.wide ? await wholePage(320) : await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `${name}-320.png`), small.data, 'base64');

    // The public pages fill any window, so they are checked between and above the usual sizes too.
    for (const [width, height] of current.wide ? MORE_SIZES : []) {
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await call('Page.reload');
      await sleep(450);
      for (const fault of (await evaluate(measure(width))).faults) problems.push(`${name}-${width}x${height}: ${fault}`);
      const more = await wholePage(width);
      writeFileSync(join(out, `${name}-${width}x${height}.png`), more.data, 'base64');
    }

    log(
      `captured ${name} (mobile: ${metrics[`${name}-mobile`].words}w / ${metrics[`${name}-mobile`].height}px, desktop: ${metrics[`${name}-desktop`].words}w / ${metrics[`${name}-desktop`].height}px)`,
    );
  }
  writeFileSync(metricsFile, JSON.stringify(metrics, null, 2));
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  server.close();
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
