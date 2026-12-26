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
let current, posted;
const server = createServer((req, res) => {
  req.headers.cookie = current.cookie;
  if (req.method === 'POST') {
    res.on('finish', () => { posted = { origin: req.headers.origin, status: res.statusCode }; });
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

async function linked({ plan = true, cameras = CAMERAS.slice(0, 2) } = {}) {
  now = at('01', '09:00:00');
  const ctx = setup();
  ctx.fake.setDevices(customer.accountId, cameras);
  if (plan) {
    ctx.fake.setSubscriptions(customer.accountId, [
      { devices: ['front', 'drive'], expiresAt: planEnds },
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

async function populatedHome(more = []) {
  const house = await connected({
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
    ...more,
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

async function withIncident(more, count = 3) {
  const house = await populatedHome(more);
  const create = await house
    .post('/api/incidents', {
      title: 'Porch package missing',
      note: 'Delivery left at 4:47 PM, gone before 6:00 PM.',
    })
    .expect(303);
  const incidentPath = create.headers.location;
  const incidentId = incidentPath.split('/').pop();
  const clips = await house.ctx.stores.clips.listByAccount(customer.accountId, { limit: 20 });
  for (const clip of clips.slice(0, count)) {
    await house.post(`/api/incidents/${incidentId}/clips`, { clipId: clip.id }).expect(303);
  }
  return { ...house, incidentPath };
}

const scenes = {
  '01-landing': async () => ({ ...(await linked()), cookie: '', path: '/' }),
  '02-link-ring': async () => ({
    ...(await linked()),
    cookie: '',
    path: `/ring/link?${new URLSearchParams(linkParams(customer))}`,
  }),
  '03-setup-connect': async () => ({ ...(await linked()), path: '/ring/linked' }),
  '04-setup-finished': async () => ({ ...(await populatedHome()), path: '/onboarding' }),
  '05-clips-saving': async () => ({ ...(await populatedHome()), path: '/clips' }),
  '06-clips-ready': async () => ({ ...(await connected()), path: '/clips' }),
  '07-cameras': async () => ({ ...(await populatedHome()), path: '/ring/linked' }),
  '08-settings': async () => ({ ...(await populatedHome()), path: '/settings' }),
  '09-incidents': async () => ({ ...(await withIncident()), path: '/incidents' }),
  '10-incident-detail': async () => {
    const house = await withIncident();
    return { ...house, path: house.incidentPath };
  },
  '16-two-day-incident': async () => {
    const house = await withIncident(
      [
        ['front', '01', '12:40:00', 21, 'motion', 'human'],
        ['front', '01', '16:05:00', 33, 'motion', undefined],
        ['front', '01', '21:30:00', 18, 'motion', 'human'],
      ],
      8,
    );
    return { ...house, path: house.incidentPath };
  },
  '12-last-menu': async () => ({ ...(await withIncident()), path: '/clips' }),
  '13-offline': async () => ({
    ...(await connected({ cameras: CAMERAS.slice(0, 2).map(c => ({ ...c, offline: true })) })),
    path: '/ring/linked',
  }),
  '14-utc': async () => {
    const house = await connected();
    await house.post('/api/settings/timezone', { timeZone: 'UTC' }).expect(303);
    return { ...house, path: '/settings' };
  },
  '11-activity': async () => ({ ...(await populatedHome()), path: '/activity' }),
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

async function tap(part, size) {
  const point = await evaluate(`(() => {
    const el = [...document.querySelectorAll('.clip-more')].at(-1).querySelector('${part}');
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const bottom = document.querySelector('.tabs').getBoundingClientRect().top || innerHeight;
    return { x, y, clear: rect.top >= 0 && rect.bottom <= bottom && el.contains(document.elementFromPoint(x, y)) };
  })()`);
  if (!point?.clear) {
    problems.push(size + ' obscured ' + part);
    return;
  }
  const { x, y } = point;
  if (size === 'mobile') {
    await call('Emulation.setTouchEmulationEnabled', { enabled: true });
    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  }
  await sleep(450);
}

const SIZES = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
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
      const { path, ctx, incidentPath } = current;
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
      if (name === '14-utc') {
        const zone = await evaluate(`(() => {
          const select = document.querySelector('select[name=timeZone]');
          select.closest('details').open = true;
          select.scrollIntoView({block:'center'});
          return select.value;
        })()`);
        if (zone !== 'UTC') problems.push(size + ' reopened ' + zone);
      }
      if (name === '12-last-menu') {
        await evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
        await sleep(150);
        await tap('summary', size);
      }
      const res = await evaluate(measure(width));
      metrics[`${name}-${size}`] = { words: res.visibleWords, height: res.scrollHeight };
      for (const fault of res.faults) problems.push(`${name}-${size}: ${fault}`);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-${size}.png`), data, 'base64');
      if (name === '12-last-menu') {
        const id = incidentPath.split('/').pop();
        const clip = await evaluate("document.querySelector('[data-clip]:last-child .clip-more[open] input').value");
        posted = undefined;
        await tap('button', size);
        const report = { ...posted };
        await call('Page.reload', { ignoreCache: true });
        await sleep(450);
        const count = await evaluate("document.querySelectorAll('.inc-row form[action$=\"/remove\"]').length");
        const saved = await ctx.stores.incidents.listClips(id);
        log(size, report, count, 'after reload');
        if (report.origin !== local || report.status !== 303 || count !== 4 ||
            saved.length !== 4 || !saved.some(c => c.id === clip)) problems.push(size + ' addition failed');
        const result = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(out, '15-reload-' + size + '.png'), result.data, 'base64');
      }
    }

    // The narrowest phone: checked, not pictured.
    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
    await call('Page.reload');
    await sleep(450);
    for (const fault of (await evaluate(measure(320))).faults) problems.push(`${name}-320: ${fault}`);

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
