// Captures the real Everkeep Clips Archive (/clips) across everyday retention states:
// populated archive (saved, copying, not-saved, offline gaps, 44-char camera name,
// thumbnail fallback, uncovered-camera nudge), active search/filter, zero search results,
// offline gaps view, Google Drive full, Google Drive disconnected, and past 180 days,
// at 320 px, 390 px, and 1280 px with prefers-reduced-motion: reduce.
// Run: node capture.mjs <app checkout> <output folder> [--check] [--scene <regular expression>]

import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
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

const args = argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const positional = [];
let sceneFilter = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--scene' && args[i + 1]) {
    sceneFilter = args[++i];
  } else if (!args[i].startsWith('--')) {
    positional.push(args[i]);
  }
}
if (!positional[1]) {
  throw new Error('Usage: node capture.mjs <app checkout> <output folder> [--check] [--scene <regular expression>]');
}
const app = resolve(positional[0]);
const out = resolve(positional[1]);
const strictCheck = flags.has('--check');
mkdirSync(out, { recursive: true });

// ---- Freeze clock so every capture is reproducible ----
const RealDate = Date;
let now = RealDate.parse('2026-12-18T19:00:00Z');
globalThis.Date = class extends RealDate {
  constructor(...a) {
    super(...(a.length ? a : [now]));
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
const vite = await createVite({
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
const DAY = 24 * 60 * MINUTE;
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const LONG_CAM = 'BackyardGateCameraNextToTheOldGardenShed1234';
const CAMERAS = [
  { id: 'front', name: 'Front Door' },
  { id: 'drive', name: 'Driveway' },
  { id: 'garage', name: 'Garage' },
  { id: 'porch', name: 'Back Porch' },
  { id: 'longcam', name: LONG_CAM },
];
const at = (day, time) => RealDate.parse(`2026-12-${day}T${time}-05:00`);

// ---- Headless Chrome via CDP ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-clips-cap-'));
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
const cspErrors = [];
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === 'Log.entryAdded') {
    const text = message.params?.entry?.text ?? '';
    if (/content security policy|csp/i.test(text)) cspErrors.push(text);
  }
  waiting.get(message.id)?.(message.result);
});
const call = (method, params = {}) =>
  new Promise((done) => {
    waiting.set((serial += 1), done);
    socket.send(JSON.stringify({ id: serial, method, params }));
  });
await call('Log.enable');
const evaluate = async (expression) =>
  (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result
    ?.value;

/** Generates realistic sample JPEGs using Pine v4 scene art (stamped SAMPLE). */
async function drawSample(name, opts = {}) {
  const photo = drawScene(name, opts).replace(/\.\.\/assets\/([\w-]+\.jpg)/, (_, file) => {
    const jpeg = readFileSync(new URL(`../pine-v4/assets/${file}`, import.meta.url));
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  });
  const html = `<!doctype html><style>body{margin:0;width:320px;height:180px;overflow:hidden;position:relative}.scene{display:block;width:320px;height:180px}
    .night{filter:grayscale(1) brightness(.62) contrast(1.15)}b{position:absolute;left:0;right:0;top:0;background:rgb(255 255 255 / .86);color:#052a1c;font:800 32px/42px Arial;text-align:center}</style>${photo}<b>SAMPLE</b>`;
  await call('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 180,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const { frameTree } = await call('Page.getFrameTree');
  await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(300);
  const { data } = await call('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  return Buffer.from(data, 'base64');
}

const samplePics = {
  front: await drawSample('porch', { parcel: true }),
  drive: await drawSample('driveCar'),
  longcam: await drawSample('porch', { night: true }),
};

function attachSamplePictures(fake) {
  const orig = fake.fetch;
  fake.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname !== 'media.ring.test' || url.pathname !== '/image') return orig(input, init);
    const [camera] = (url.searchParams.get('label') ?? '').split('|');
    if (camera === 'garage') {
      // Simulate Ring missing a thumbnail so we verify the plain evergreen fallback tile.
      return new globalThis.Response('not found', { status: 404 });
    }
    const buf = samplePics[camera] ?? samplePics.front;
    return new globalThis.Response(new Uint8Array(buf), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
  };
}

/** Creates a signed-in customer with Drive connected and rich realistic archive history. */
async function buildHouse({
  driveState = 'active', // 'active' | 'full' | 'needs_reconnect'
  liveOffline = false,
  withOlder = false,
} = {}) {
  now = at('18', '15:00:00');
  const ctx = setup({ companion: false });
  attachSamplePictures(ctx.fake);
  // For an ongoing gap Ring's own answer must say offline from the start, or it closes the gap.
  ctx.fake.setDevices(
    customer.accountId,
    CAMERAS.map((camera) =>
      liveOffline && camera.id === 'longcam' ? { ...camera, offline: true } : camera,
    ),
  );
  // Cover 4 of 5 cameras so Back Porch stays uncovered for a realistic coverage nudge.
  ctx.fake.setSubscriptions(customer.accountId, [
    { devices: ['front', 'drive', 'garage', 'longcam'], expiresAt: now + 30 * DAY },
  ]);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  // Backdate link so historical clips & past-180-day clips are accepted.
  const conn = await ctx.stores.connections.get(customer.accountId);
  const linkedAt = now - 365 * DAY;
  await ctx.stores.connections.replace(
    { ...conn, linkedAt, confirmedAt: linkedAt },
    conn.version,
  );
  await ctx.maintain();

  const post = (path, body = {}) =>
    request(ctx.app).post(path).set('Cookie', cookie).set('Origin', ORIGIN).type('form').send(body);

  const connect = await post('/api/drive/connect', {
    accountId: customer.accountId,
    timeZone: 'America/New_York',
  }).expect(303);
  ctx.google.addCode('google-code');
  await request(ctx.app)
    .get('/api/drive/callback')
    .set('Cookie', cookie)
    .query({
      state: new URL(connect.headers.location).searchParams.get('state'),
      code: 'google-code',
    })
    .expect(303);

  const send = async (type, attributes) => {
    await deliver(ctx.app, ringPayload({ accountId: customer.accountId, type, attributes })).expect(
      200,
    );
    await ctx.queue.idle();
  };

  let clipSerial = 0;
  const addClip = async (partial) => {
    clipSerial += 1;
    const id = partial.id ?? `clip-${String(clipSerial).padStart(3, '0')}`;
    const eventTime = partial.eventTime ?? at('18', '14:30:00');
    const durationSec = partial.durationSec ?? 34;
    const base = {
      id,
      accountId: customer.accountId,
      deviceId: partial.deviceId ?? 'front',
      deviceName: partial.deviceName,
      kind: partial.kind ?? 'motion',
      subType: partial.subType,
      eventTime,
      createdAt: eventTime,
      status: partial.status ?? 'saved',
      reason: partial.reason,
      partial: partial.partial,
      attempts: partial.attempts ?? 1,
      recording: partial.recording ?? {
        start: eventTime,
        end: eventTime + durationSec * SECOND,
        prerollOffset: 0,
        version: 'v1',
      },
      saved:
        partial.status === 'saved' || partial.status === undefined
          ? (partial.saved ?? {
              start: eventTime,
              end: eventTime + durationSec * SECOND,
              prerollOffset: 0,
              fileIds: partial.fileIds ?? [`drive-file-${clipSerial}`],
            })
          : undefined,
    };
    await ctx.stores.clips.add(base);
    return base;
  };

  // Create one existing incident so the archive can demonstrate low-friction incident workflow.
  await post('/api/incidents', {
    title: 'Porch parcel check',
    note: 'Package arrived at 2:12 PM.',
  }).expect(303);

  // Today (Dec 18) clips across states:
  await addClip({
    deviceId: 'front',
    kind: 'motion',
    subType: 'package_delivery',
    eventTime: at('18', '14:52:00'),
    status: 'waiting',
    reason: driveState === 'full' ? 'storage_full' : driveState === 'needs_reconnect' ? 'no_destination' : undefined,
    durationSec: 28,
  });
  await addClip({
    deviceId: 'front',
    kind: 'ding',
    eventTime: at('18', '14:44:00'),
    status: 'saved',
    durationSec: 42,
  });
  await addClip({
    deviceId: 'drive',
    kind: 'motion',
    subType: 'vehicle',
    eventTime: at('18', '14:18:00'),
    status: 'saved',
    durationSec: 95,
  });
  await addClip({
    deviceId: 'garage',
    kind: 'motion',
    subType: 'human',
    eventTime: at('18', '13:55:00'),
    status: 'saved',
    durationSec: 24,
    partial: true,
    fileIds: ['drive-part-1', 'drive-part-2'],
  });
  await addClip({
    deviceId: 'longcam',
    kind: 'motion',
    subType: 'human',
    eventTime: at('18', '13:12:00'),
    status: 'saved',
    durationSec: 36,
  });
  await addClip({
    deviceId: 'front',
    kind: 'motion',
    eventTime: at('18', '12:40:00'),
    status: 'not_saved',
    reason: 'no_recording',
    durationSec: 0,
  });

  // Yesterday (Dec 17) clip so day grouping is exercised too:
  await addClip({
    deviceId: 'drive',
    kind: 'motion',
    subType: 'vehicle',
    eventTime: at('17', '21:15:00'),
    status: 'saved',
    durationSec: 51,
  });

  // Offline gaps in the timeline (resolved gap + long-camera gap):
  await send('device_offline', {
    source: 'garage',
    source_type: 'devices',
    timestamp: at('18', '13:20:00'),
  });
  await send('device_online', {
    source: 'garage',
    source_type: 'devices',
    timestamp: at('18', '13:45:00'),
  });

  if (liveOffline) {
    // Ongoing offline gap on the 44-character camera (triggers top live offline banner too).
    await send('device_offline', {
      source: 'longcam',
      source_type: 'devices',
      timestamp: at('18', '14:35:00'),
    });
  } else {
    // Resolved offline gap on the 44-character camera (verifies wrapping in stream rows).
    await send('device_offline', {
      source: 'longcam',
      source_type: 'devices',
      timestamp: at('17', '22:05:00'),
    });
    await send('device_online', {
      source: 'longcam',
      source_type: 'devices',
      timestamp: at('17', '22:42:00'),
    });
  }

  if (withOlder) {
    await addClip({
      deviceId: 'front',
      kind: 'ding',
      eventTime: now - 195 * DAY,
      status: 'saved',
      durationSec: 38,
    });
    await addClip({
      deviceId: 'drive',
      kind: 'motion',
      subType: 'vehicle',
      eventTime: now - 212 * DAY,
      status: 'saved',
      durationSec: 64,
    });
  }

  if (driveState === 'needs_reconnect') {
    const drive = await ctx.stores.drive.get(customer.accountId);
    await ctx.stores.drive.put({ ...drive, status: 'needs_reconnect' });
  }

  return { ctx, cookie };
}

const scenes = {
  '01-populated': {
    expectLive: true,
    prepare: async () => {
      const house = await buildHouse({ withOlder: true, liveOffline: true });
      return { ...house, path: '/clips' };
    },
  },
  '02-search-active': {
    expectLive: true,
    prepare: async () => {
      const house = await buildHouse({ withOlder: true });
      return { ...house, path: '/clips?camera=drive&type=vehicle&show=kept' };
    },
  },
  '03-search-empty': {
    expectLive: true,
    prepare: async () => {
      const house = await buildHouse({ withOlder: true });
      return { ...house, path: '/clips?camera=drive&type=ding' };
    },
  },
  '04-offline-gaps': {
    expectLive: true,
    prepare: async () => {
      const house = await buildHouse({ liveOffline: true });
      return { ...house, path: '/clips?show=offline' };
    },
  },
  '05-drive-full': {
    expectLive: false,
    prepare: async () => {
      const house = await buildHouse({ driveState: 'full' });
      return { ...house, path: '/clips' };
    },
  },
  '06-drive-disconnected': {
    expectLive: false,
    prepare: async () => {
      const house = await buildHouse({ driveState: 'needs_reconnect' });
      return { ...house, path: '/clips' };
    },
  },
  '07-past-180': {
    expectLive: true,
    prepare: async () => {
      const house = await buildHouse({ withOlder: true });
      return { ...house, path: '/clips?view=older' };
    },
  },
  '08-menus-open': {
    expectLive: true,
    // What a customer sees after opening the search and the first incident menu.
    act: `document.querySelectorAll('.search, .clip-add').forEach((el, i) => { if (i < 2) el.open = true; })`,
    // A real click must work under the real security rules, and land in the incident.
    // The page refreshes itself while the menu is open and the keyboard is on an incident.
    refresh: async ({ ctx }, size) => {
      await evaluate(`document.querySelector('.clip-add[open] button').focus()`);
      const old = await evaluate(`(window.oldList = document.querySelector('[data-live-list]'), document.activeElement.closest('[data-clip]').dataset.clip)`);
      await ctx.stores.clips.add({
        id: `new-${size}`, accountId: customer.accountId, deviceId: 'front', kind: 'motion',
        eventTime: at('18', '14:56:00'), createdAt: now, status: 'waiting', attempts: 0,
      });
      await evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
      await sleep(600);
      if (!(await evaluate(`document.querySelector('[data-live-list]') !== window.oldList
        && document.activeElement.matches('.clip-add[open] button')
        && document.activeElement.closest('[data-clip]').dataset.clip === '${old}'`))) {
        return 'a refresh closed the open menu or lost the keyboard focus';
      }

      // The keyboard is on the lowest clip and the customer scrolled back to the top.
      // A new clip must not pull the page down again, with the menu open or closed.
      const { width, height } = SIZES[size];
      await call('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1.5, mobile: width < 700,
      });
      for (const [i, open] of [true, false].entries()) {
        const below = await evaluate(`(() => {
          window.oldList = document.querySelector('[data-live-list]');
          const menu = [...document.querySelectorAll('.clip-add')].at(-1);
          menu.open = ${open};
          menu.querySelector('${open ? 'button' : 'summary'}').focus();
          window.scrollTo(0, 0);
          return document.activeElement.getBoundingClientRect().top > innerHeight;
        })()`);
        if (!below) return 'the lowest clip is on the first screen, so the scroll check proves nothing';
        await ctx.stores.clips.add({
          id: `scroll-${size}-${i}`, accountId: customer.accountId, deviceId: 'front', kind: 'motion',
          eventTime: at('18', `14:57:0${i}`), createdAt: now, status: 'waiting', attempts: 0,
        });
        await evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
        await sleep(600);
        const { changed, y, kept } = await evaluate(`({
          changed: document.querySelector('[data-live-list]') !== window.oldList,
          y: Math.round(scrollY),
          kept: document.activeElement === [...document.querySelectorAll('.clip-add')].at(-1).querySelector('${open ? 'button' : 'summary'}'),
        })`);
        if (!changed || !kept) return `menu ${open ? 'open' : 'closed'}: the list did not refresh or the focus was lost`;
        if (y !== 0) return `menu ${open ? 'open' : 'closed'}: a new clip moved the page from 0 to ${y} px`;
      }
      return '';
    },
    finish: {
      click: '.clip-add button',
      expect: `location.pathname.startsWith('/incidents/') && document.body.innerText.includes('2:44 PM')`,
    },
    prepare: async () => {
      const house = await buildHouse();
      return { ...house, path: '/clips' };
    },
  },
  '09-away-from-top': {
    expectLive: true,
    refresh: async ({ ctx }, size) => {
      // Away from the top, what the customer looks at must not move when the page refreshes.
      // Each case scrolls somewhere, and names the thing on the screen that has to stay.
      const { width, height } = SIZES[size];
      await call('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1.5, mobile: width < 700,
      });
      const drive = await ctx.stores.drive.get(customer.accountId);
      const added = [];
      const newClip = (id) => ctx.stores.clips.add({
        id: added[added.push(`${id}-${added.length}`) - 1], accountId: customer.accountId, deviceId: 'front', kind: 'motion',
        eventTime: at('18', '14:58:00'), createdAt: now, status: 'waiting', attempts: 0,
      });
      const row = (n) => `document.querySelectorAll('[data-clip]')[${n}]`;
      const lastMenu = `[...document.querySelectorAll('.clip-add summary')].at(-1)`;
      const blur = 'document.activeElement.blur();';
      const cases = {
        'reading in the middle': [`${blur} scrollBy(0, ${row(4)}.getBoundingClientRect().top - 60)`, row(4), () => newClip('middle')],
        'the first clips just in view': [`${blur} scrollTo(0, 40); if (${row(0)}.getBoundingClientRect().top > innerHeight - 60) scrollBy(0, ${row(0)}.getBoundingClientRect().top - innerHeight + 60)`, row(0), () => newClip('first')],
        'a clip menu in use': [`{ const menu = ${lastMenu}; menu.focus(); scrollBy(0, menu.getBoundingClientRect().top - innerHeight / 2); }`, `${lastMenu}.closest('[data-clip]')`, () => newClip('menu')],
        'typing in the search form': [`{ document.querySelector('.search').open = true; const field = document.querySelector('.search select'); field.focus(); scrollBy(0, field.getBoundingClientRect().top - 60); }`, `document.querySelector('.search select')`, () => newClip('search')],
        'at the end of the page': [`${blur} document.querySelector('.search').open = false; scrollTo(0, document.documentElement.scrollHeight)`, `[...document.querySelectorAll('[data-clip]')].at(-1)`, () => newClip('end')],
        'a new notice above the clips': [`${blur} scrollBy(0, ${row(4)}.getBoundingClientRect().top - 60)`, row(4), () => ctx.stores.drive.put({ ...drive, status: 'needs_reconnect' })],
      };
      const wrong = [];
      // Chrome holds the place itself in some cases and Safari never does, so each case runs both ways.
      for (const anchor of ['auto', 'none']) for (const [title, [scroll, thing, change]] of Object.entries(cases)) {
        const name = `${title}${anchor === 'none' ? ' (as in Safari)' : ''}`;
        await evaluate(`document.documentElement.style.overflowAnchor = '${anchor}'`);
        const top = await evaluate(`(() => {
          ${scroll};
          const el = ${thing};
          window.heldClip = el.dataset.clip;
          window.heldVersion = document.querySelector('[data-live-poll]').dataset.version;
          const { top, bottom } = el.getBoundingClientRect();
          return scrollY > 0 && top < innerHeight && bottom > 0 ? top : null;
        })()`);
        if (typeof top !== 'number') {
          wrong.push(`${name}: the page is not scrolled to it, so the check proves nothing`);
          continue;
        }
        await sleep(100);
        await change();
        await evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
        await sleep(600);
        await ctx.stores.drive.put({ ...drive, status: 'active' });
        const moved = await evaluate(`(() => {
          if (document.querySelector('[data-live-poll]').dataset.version === window.heldVersion) return 'no refresh';
          const el = window.heldClip
            ? [...document.querySelectorAll('[data-clip]')].find((row) => row.dataset.clip === window.heldClip)
            : ${thing};
          return Math.round(el.getBoundingClientRect().top - ${top}) + 0; // never -0
        })()`);
        // Browsers place the page on whole screen pixels, so 1 px is not a move.
        if (!(Math.abs(moved) <= 1)) wrong.push(`${name}: it moved (${moved} px)`);
      }
      for (const id of added) await ctx.stores.clips.delete(id); // the next size starts with the same clips
      return wrong.join('; ');
    },
    prepare: async () => {
      const house = await buildHouse({ withOlder: true });
      return { ...house, path: '/clips' };
    },
  },
};

const SIZES = {
  320: { width: 320, height: 640 },
  phone: { width: 390, height: 844 },
  tablet: { width: 860, height: 1000 },
  desktop: { width: 1280, height: 860 },
};

const problems = [];

try {
  for (const [name, { expectLive, prepare, act, refresh, finish }] of Object.entries(scenes)) {
    if (sceneFilter && !new RegExp(sceneFilter).test(name)) continue;
    const { ctx, cookie, path } = await prepare();
    const server = createServer((req, res) => {
      req.headers.cookie = cookie;
      // The app accepts forms only from its own address, and here that is a local test port.
      if (req.headers.origin) req.headers.origin = ORIGIN;
      ctx.app(req, res);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    for (const [size, { width, height }] of Object.entries(SIZES)) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1.5,
        mobile: width < 700,
      });
      await call('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await call('Page.navigate', { url: `${baseUrl}${path}` });
      await sleep(550);
      if (act) {
        await evaluate(act);
        await sleep(100);
      }

      const audit = await evaluate(`(() => {
        const scrollW = document.documentElement.scrollWidth;
        const inlineStyles = document.querySelectorAll('[style]').length;
        const inlineHandlers = [...document.querySelectorAll('*')].filter((el) =>
          [...el.attributes].some((a) => a.name.toLowerCase().startsWith('on'))
        ).length;
        const text = document.body.innerText;
        const hasNeighbour = /\\bneighbour/i.test(text);
        const hasCourtReady = /court[-\\s]ready|tamper[-\\s]proof/i.test(text);
        const hasPcNas = /\\bPC\\b|\\bNAS\\b/i.test(text);
        const isLive = Boolean(document.querySelector('.vault.is-live'));
        const runningAnimations = document.getAnimations ? document.getAnimations().filter((a) => a.playState === 'running').length : 0;
        const smallTargets = [...document.querySelectorAll('.main a, .tabs a, .side-nav a, .main button, .main summary, .main select, .main .search input:not([type=hidden])')]
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { label: el.textContent.trim().slice(0, 40), h: Math.round(r.height), w: Math.round(r.width) };
          })
          .filter((b) => b.w > 0 && b.h > 0 && b.h < 44);
        const brokenImgs = [...document.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth === 0).length;
        return { scrollW, inlineStyles, inlineHandlers, hasNeighbour, hasCourtReady, hasPcNas, isLive, runningAnimations, smallTargets, brokenImgs };
      })()`);

      if (audit.scrollW > width) {
        problems.push(`${name}-${size}: horizontal overflow (${audit.scrollW}px > ${width}px)`);
      }
      if (audit.inlineStyles > 0) {
        problems.push(`${name}-${size}: ${audit.inlineStyles} inline [style] attribute(s)`);
      }
      if (audit.inlineHandlers > 0) {
        problems.push(`${name}-${size}: ${audit.inlineHandlers} inline event handler(s)`);
      }
      if (audit.hasNeighbour) {
        problems.push(`${name}-${size}: British spelling "neighbour" found`);
      }
      if (audit.hasCourtReady) {
        problems.push(`${name}-${size}: banned phrase found`);
      }
      if (audit.hasPcNas) {
        problems.push(`${name}-${size}: PC/NAS wording found in Drive-only mode`);
      }
      if (audit.isLive !== expectLive) {
        problems.push(`${name}-${size}: expected isLive=${expectLive}, got ${audit.isLive}`);
      }
      if (audit.runningAnimations > 0) {
        problems.push(`${name}-${size}: ${audit.runningAnimations} animation(s) still running under reduced motion`);
      }
      if (audit.brokenImgs > 0) {
        problems.push(`${name}-${size}: ${audit.brokenImgs} broken image(s) left in DOM`);
      }
      if (audit.smallTargets.length > 0) {
        for (const b of audit.smallTargets) {
          problems.push(`${name}-${size}: touch target < 44px ("${b.label}" is ${b.h}px tall)`);
        }
      }

      const fullH = Math.max(height, Math.min(4200, await evaluate('document.documentElement.scrollHeight')));
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: fullH,
        deviceScaleFactor: 1.5,
        mobile: width < 700,
      });
      await sleep(120);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-${size}.png`), data, 'base64');
      const refreshProblem = refresh && (await refresh({ ctx }, size));
      if (refreshProblem) problems.push(`${name}-${size}: ${refreshProblem}`);
    }

    if (finish) {
      await evaluate(`document.querySelector('${finish.click}').click()`);
      await sleep(700);
      if (!(await evaluate(finish.expect))) {
        problems.push(`${name}: clicking ${finish.click} did not do its job`);
      }
    }

    server.close();
    log(`captured ${name}`);
  }

  for (const err of cspErrors) problems.push(`CSP error: ${err}`);
  if (problems.length === 0) log('No problems found.');
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  chrome.kill();
  await vite.close();
}

exit(strictCheck && problems.length ? 1 : 0);
