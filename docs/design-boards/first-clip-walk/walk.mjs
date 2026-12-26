// Walks the first day of a new customer through the real app, tap by tap, in Chrome.
// Ring and Google are the in-process fakes from test/helpers; nothing leaves this computer.
// Run: node walk.mjs <app checkout with node_modules> <output folder> [walk ...]

import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL, URL, URLSearchParams } from 'node:url';
import { scene } from '../front-door/scenes.mjs';

if (!argv[3]) throw new Error('Usage: node walk.mjs <app checkout> <output folder> [walk ...]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const wanted = argv.slice(4);
mkdirSync(out, { recursive: true });

// The server's clock. The walks move it, so a day passes at once.
const RealDate = Date;
let now = 0;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return now;
  }
};
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const START = RealDate.parse('2026-12-01T14:00:00Z');

const require = createRequire(join(app, 'package.json'));
const { createServer: createVite } = await import(
  pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js'))
);
const request = require('supertest');

let home;
const server = createServer(async (req, res) => {
  // Stands in for Ring's small pictures, with drawings.
  const id = /^\/clips\/([^/]+)\/picture\.jpg$/.exec(req.url)?.[1];
  if (id) {
    const clip = await home.ctx.stores.clips.get(decodeURIComponent(id));
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(scene({ camera: clip.deviceId, hour: new RealDate(clip.eventTime - 5 * HOUR).getUTCHours() }));
    return;
  }
  home.ctx.app(req, res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const local = `http://127.0.0.1:${server.address().port}`;
const vite = await createVite({
  plugins: [{
    name: 'walk-origin',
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
const { setup, linkParams } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { deliver, emulator, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');

const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const CAMERAS = [
  { id: 'front', name: 'Front Door' },
  { id: 'drive', name: 'Driveway' },
];
const FIVE = [
  ...CAMERAS,
  { id: 'back', name: 'Backyard' },
  { id: 'garage', name: 'Garage' },
  { id: 'side', name: 'Side Gate' },
];

/** A home whose owner has picked cameras in Ring and is about to come to Everkeep. */
function newHome({ cameras = CAMERAS, pc = false } = {}) {
  now = START;
  const mail = [];
  const ctx = setup({
    companion: pc,
    emailTransport: { send: async (message) => ({ messageId: String(mail.push(message)) }) },
  });
  ctx.fake.setDevices(customer.accountId, cameras);
  const covered = cameras.slice(0, 2).map(({ id }) => id);
  const send = async (payload) => {
    await deliver(ctx.app, payload).expect(200);
    await ctx.queue.idle();
  };
  return {
    ctx,
    mail,
    /** Ring lists the plan. */
    confirmPlan: () =>
      ctx.fake.setSubscriptions(customer.accountId, [
        { devices: covered, expiresAt: START + 30 * 24 * HOUR },
      ]),
    /** Ring says that the customer paid. */
    paid: () => send(emulator.subscription(customer.accountId, 'subscription_activated', covered)),
    async clip(camera = 'front', id = 'event-1') {
      const start = now;
      now += 20 * SECOND;
      ctx.fake.setEvents(camera, [{ id, type: 'motion', start, end: start + 15 * SECOND, preroll: 0 }]);
      await send(ringPayload({
        accountId: customer.accountId,
        type: 'motion_detected',
        attributes: { source: camera, timestamp: start + 2 * SECOND, sub_type: 'human' },
      }));
    },
    async save() {
      now += MINUTE;
      await ctx.backup.runDue();
      now += 10 * MINUTE;
      await ctx.backup.runDue();
    },
  };
}

// ---- Headless Chrome via CDP ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-walk-'));
const chrome = spawn(
  env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', 'about:blank'],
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
const call = (method, params = {}) =>
  new Promise((done) => {
    waiting.set((serial += 1), done);
    socket.send(JSON.stringify({ id: serial, method, params }));
  });
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};

/** Google's own window, as short as it can be: allow or cancel. */
const googlePage = (url) => {
  const state = encodeURIComponent(new URL(url).searchParams.get('state'));
  const back = `${local}/api/drive/callback?state=${state}`;
  return `<!doctype html><meta name="viewport" content="width=device-width"><title>Google</title>
<body style="font:16px sans-serif;margin:80px auto;max-width:340px;text-align:center"><h1 style="font-size:22px">Google (stand-in)</h1>
<p>Everkeep wants to save files in your Drive.</p>
<p><a style="display:inline-block;padding:16px" href="${back}&error=access_denied">Cancel</a>
<a style="display:inline-block;padding:16px" href="${back}&code=google-code">Continue</a></p>`;
};
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  waiting.get(message.id)?.(message.result ?? {});
  if (message.method !== 'Fetch.requestPaused') return;
  home.ctx.google.addCode('google-code');
  call('Fetch.fulfillRequest', {
    requestId: message.params.requestId,
    responseCode: 200,
    responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
    body: Buffer.from(googlePage(message.params.request.url)).toString('base64'),
  });
});
await call('Page.enable');
await call('Fetch.enable', { patterns: [{ urlPattern: 'https://accounts.google.com/*' }] });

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
  return { faults: [...new Set(faults)], scrollHeight, visibleWords };
})()`;

/** Loads done, and the short entry motion over. */
async function settle() {
  await sleep(120);
  for (let i = 0; i < 50 && (await evaluate('document.readyState').catch(() => '')) !== 'complete'; i++) await sleep(50);
  await sleep(350);
}

const SEE = `(() => {
  const open = document.querySelector('dialog[open]');
  const root = open ?? document;
  const seen = (el) => el.checkVisibility({ visibilityProperty: true });
  return {
    tour: Boolean(open?.matches('[data-tour]')),
    path: location.host.includes('google') ? 'Google' : location.pathname + location.search,
    title: (root.querySelector('h1, h2')?.innerText ?? document.title).trim().replace(/\\s+/g, ' '),
    buttons: [...root.querySelectorAll('.btn')].filter(seen).map((el) => (el.matches('.soft') ? '(' : '[') + el.innerText.trim() + (el.matches('.soft') ? ')' : ']')),
    notes: [...root.querySelectorAll('[role=status], .notice, .panel h2, .hero')].filter(seen).map((el) => el.innerText.trim().replace(/\\s+/g, ' ').slice(0, 110)),
  };
})()`;

const SIZES = { mobile: [390, 844], desktop: [1280, 800] };
const problems = [];
const countsFile = join(out, 'counts.json');
const counts = {};

/** One customer in one window. Counts every tap, and every screen they had to take in. */
function walker(name, size) {
  const [width] = SIZES[size];
  const steps = [];
  let taps = 0;
  let screens = 0;
  let pictures = 0;
  const look = async (word) => {
    const view = await evaluate(SEE);
    screens += 1;
    pictures += 1;
    const file = `${name}-${String(pictures).padStart(2, '0')}-${word}-${size}.png`;
    if (view.path !== 'Google') {
      for (const fault of (await evaluate(measure(width))).faults) problems.push(`${file}: ${fault}`);
    }
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, file), data, 'base64');
    steps.push({ taps, screens, ...view });
    return view;
  };
  const w = {
    size,
    look,
    get view() {
      return steps.at(-1);
    },
    sees: (text) => evaluate(`(document.querySelector('dialog[open]') ?? document.body).innerText.includes(${JSON.stringify(text)})`),
    async open(path, word) {
      await call('Page.navigate', { url: path.startsWith('http') ? path : local + path });
      await settle();
      return look(word);
    },
    /** A tap where the finger lands: it fails when something covers the button. */
    async tap(text, word) {
      const spot = await evaluate(`(async () => {
        const root = document.querySelector('dialog[open]') ?? document;
        const el = [...root.querySelectorAll('a, button, summary')].find((el) =>
          (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ') === ${JSON.stringify(text)} && el.checkVisibility({ visibilityProperty: true }));
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        await new Promise((done) => setTimeout(done, 60));
        const box = el.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        return { x, y, covered: !(hit && (el.contains(hit) || hit.contains(el))) };
      })()`);
      if (!spot || spot.covered) throw new Error(`${name} ${size}: "${text}" is ${spot ? 'covered' : 'not there'} on ${JSON.stringify(await evaluate(SEE))}`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await call('Input.dispatchMouseEvent', { type, x: spot.x, y: spot.y, button: 'left', clickCount: 1 });
      }
      taps += 1;
      await settle();
      return word ? look(word) : undefined;
    },
    async type(selector, text) {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await call('Input.insertText', { text });
    },
    /** The way past the tour with the fewest taps, where it opens by itself. */
    async pastTour(word) {
      if (w.view.tour) await w.tap('Skip', word);
    },
    /** From Ring's app: the page Ring opens, then the customer agrees. */
    async fromRing() {
      const code = 'ring-code';
      home.ctx.fake.addCode(code, customer);
      await request(home.ctx.app).post('/ring/token').type('form').send({ code }).expect(200);
      await w.open(`/ring/link?${new URLSearchParams(linkParams(customer))}`, 'link');
      await w.tap(w.view.buttons[0].slice(1, -1), 'linked');
    },
    async firstClip() {
      await home.clip();
      await w.open('/clips', 'on-its-way');
      await home.save();
      await w.open('/clips', 'first-clip');
    },
    note: (text) => steps.push({ note: text }),
    done: () => {
      counts[`${name}-${size}`] = { taps, screens };
      return steps;
    },
    mark: (label) => {
      counts[`${name}-${size}-${label}`] = { taps, screens };
    },
  };
  return w;
}

/** The customer was in the Ring app, and comes back to this window. */
async function comesBack(w, word) {
  await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
  await sleep(1200);
  await settle();
  await w.look(word);
}

/** From any page of ours to Drive connected, by the button that the page itself offers. */
async function finish(w) {
  await w.pastTour('after-tour');
  for (const button of ['Back to your cameras', 'Check my plan', 'Connect Drive', 'Connect Google Drive']) {
    if (w.view.path === 'Google') break;
    await w.pastTour('after-tour');
    if (await w.sees(button)) await w.tap(button, 'next').catch((error) => {
      // The words can stand in a heading too. Only a missing button may be passed over.
      if (!error.message.includes('is not there')) throw error;
    });
  }
  await w.tap('Continue', 'connected');
  w.mark('ready');
  await w.pastTour('after-tour');
}

/** From where the customer is after linking to Drive connected, on whatever the app offers. */
async function connectDrive(w, answer = 'Continue') {
  await w.pastTour('after-tour');
  await w.tap('Connect Google Drive', 'google');
  await w.tap(answer, answer === 'Continue' ? 'connected' : 'cancelled');
}

const walks = {
  '1-main': async (w) => {
    home = newHome();
    home.confirmPlan();
    await w.fromRing();
    await connectDrive(w);
    w.mark('ready');
    await w.pastTour('after-tour');
    await w.firstClip();
    now += 24 * HOUR;
    await home.ctx.maintain();
    await w.open('/clips', 'day-2');
  },
  '2-pc': async (w) => {
    home = newHome({ pc: true });
    home.confirmPlan();
    await w.fromRing();
    await w.pastTour('after-tour');
    const { body } = await request(home.ctx.app).post('/api/companion/pair/start').send({ name: 'Home PC' }).expect(201);
    w.note(`computer shows a code`);
    await w.type('input[name=code]', body.code);
    await w.tap('Connect', 'pc-connected');
    w.mark('ready');
  },
  '3-google-closed': async (w) => {
    home = newHome();
    home.confirmPlan();
    await w.fromRing();
    await connectDrive(w, 'Cancel');
    await finish(w);
  },
  '4-day-later': async (w) => {
    home = newHome();
    home.confirmPlan();
    await w.fromRing();
    await w.pastTour('after-tour');
    // The next day, from the Clips bookmark in the same browser.
    now += 24 * HOUR;
    await home.ctx.maintain();
    await w.open('/clips', 'clips-next-day');
    await finish(w);
  },
  '5-other-browser': async (w) => {
    home = newHome();
    home.confirmPlan();
    await w.fromRing();
    await w.pastTour('after-tour');
    now += 24 * HOUR;
    await call('Network.clearBrowserCookies');
    await w.open('/clips', 'signed-out');
    await w.tap('Sign in to Everkeep', 'sign-in');
    await w.type('input[name=email]', customer.email);
    await w.tap(w.view.buttons[0].slice(1, -1), 'code');
    const code = /sign-in code:\s*(\d{6})/i.exec(home.mail.map(({ text, subject }) => `${subject} ${text}`).join(' '))[1];
    await w.type('input[name=code]', code);
    await w.tap(w.view.buttons[0].slice(1, -1), 'signed-in');
    await finish(w);
  },
  '6-ring-slow': async (w) => {
    home = newHome();
    await home.paid();
    await w.fromRing();
    await w.pastTour('after-tour');
    w.note('ten minutes later Ring lists the plan');
    now += 10 * MINUTE;
    home.confirmPlan();
    await comesBack(w, 'ring-listed');
    await finish(w);
  },
  '7-no-word-yet': async (w) => {
    home = newHome();
    await w.fromRing();
    await w.pastTour('after-tour');
    now += 2 * MINUTE;
    await w.tap('Check my plan', 'checked');
    w.note('Ring lists the plan');
    home.confirmPlan();
    await comesBack(w, 'ring-listed');
    if (await w.sees('Check again')) await w.tap('Check again', 'checked-again');
    await finish(w);
  },
  '8-encrypted': async (w) => {
    home = newHome({ cameras: CAMERAS.map((camera) => ({ ...camera, encrypted: true })) });
    home.confirmPlan();
    await w.fromRing();
    await w.pastTour('after-tour');
    if (await w.sees('Check again')) await w.tap('Check again', 'still-encrypted');
    w.note('the customer turns encryption off in the Ring app');
    home.ctx.fake.setDevices(customer.accountId, CAMERAS);
    await comesBack(w, 'back-from-ring');
    if (await w.sees('Encrypted')) await w.tap('Recheck Front Door', 'rechecked');
    await finish(w);
  },
  '9-two-of-five': async (w) => {
    home = newHome({ cameras: FIVE });
    home.confirmPlan();
    await w.fromRing();
    await connectDrive(w);
    w.mark('ready');
    await w.pastTour('after-tour');
    await w.firstClip();
  },
};

try {
  for (const [name, walk] of Object.entries(walks)) {
    if (wanted.length && !wanted.some((part) => name.includes(part))) continue;
    for (const [size, [width, height]] of Object.entries(SIZES)) {
      await call('Network.clearBrowserCookies');
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
      await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await call('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
      const w = walker(name, size);
      let failed;
      await walk(w).catch((error) => (failed = error));
      const steps = w.done();
      if (size === 'mobile' || failed) {
        log(`\n== ${name} ${size}`);
        for (const step of steps) {
          if (step.note) log(`   ... ${step.note}`);
          else log(`${step.taps} taps, screen ${step.screens}: ${step.tour ? 'TOUR ' : ''}${step.path.slice(0, 60)} | ${step.title} | ${step.buttons.join(' ')} | ${step.notes.join(' / ')}`);
        }
      }
      if (failed) problems.push(failed.message);
    }
  }
  // Walks can run side by side, so keep what the others wrote.
  const others = existsSync(countsFile) ? JSON.parse(readFileSync(countsFile, 'utf8')) : {};
  writeFileSync(countsFile, `${JSON.stringify({ ...others, ...counts }, null, 2)}\n`);
  log(JSON.stringify(counts));
  for (const problem of new Set(problems)) log(`PROBLEM: ${problem}`);
} finally {
  server.close();
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
