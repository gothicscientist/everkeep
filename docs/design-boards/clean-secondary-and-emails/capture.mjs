// Captures before/after screenshots of auth, email alerts, and every customer email.
// Web screens: 390x844 mobile & 1280x800 desktop (+ 320px overflow check).
// Emails: 320px & 390px mobile renders.
// Run: node capture.mjs <app checkout with node_modules> <output folder> [filter ...]

import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [filter ...]');
const appDir = resolve(argv[2]);
const outDir = resolve(argv[3]);
const wanted = argv.slice(4);
mkdirSync(outDir, { recursive: true });

// Fixed clock for deterministic dates across before/after captures.
const RealDate = Date;
const now = RealDate.parse('2026-12-25T15:00:00Z');
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return now;
  }
};

const require = createRequire(join(appDir, 'package.json'));
const { createServer: createVite } = await import(
  pathToFileURL(join(appDir, 'node_modules/vite/dist/node/index.js'))
);
const request = require('supertest');
const vite = await createVite({
  root: appDir,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-sec-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});

const { setup, link, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const templates = await vite.ssrLoadModule('/src/email/templates.ts');

function createMail() {
  const sent = [];
  return {
    sent,
    transport: {
      async send(message) {
        sent.push(message);
        return { messageId: `cap-${sent.length}` };
      },
    },
  };
}

async function makeSignedIn() {
  const mail = createMail();
  const ctx = setup({ emailTransport: mail.transport, now: () => now });
  const res = await link(ctx, { accountId: 'acct-cap', email: 'alex.rivera@example.com' });
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  const user = await ctx.stores.users.findByEmail('alex.rivera@example.com');
  return { ctx, mail, cookie, user };
}

// Serve static HTML snapshots cleanly for POST responses and email templates.
async function buildWebScenes() {
  const signedIn = await makeSignedIn();
  const emailOff = setup({ now: () => now });

  const postEmail = await request(signedIn.ctx.app)
    .post('/auth/email')
    .set('Origin', ORIGIN)
    .type('form')
    .send({ email: 'alex.rivera@example.com' })
    .expect(200);

  const postVerifyErr = await request(signedIn.ctx.app)
    .post('/auth/verify')
    .set('Origin', ORIGIN)
    .type('form')
    .send({ email: 'alex.rivera@example.com', code: 'invalid' })
    .expect(400);

  const magicToken = 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6';
  const unsubToken = signedIn.ctx.unsubscribe.issue(signedIn.user.id, 'camera_offline');

  return [
    { name: '01-auth-sign-in', ctx: signedIn.ctx, path: '/auth/sign-in', cookie: '' },
    { name: '02-auth-verify', ctx: signedIn.ctx, html: postEmail.text },
    { name: '03-auth-verify-error', ctx: signedIn.ctx, html: postVerifyErr.text },
    {
      name: '04-auth-magic',
      ctx: signedIn.ctx,
      path: `/auth/magic?token=${magicToken}`,
      cookie: '',
    },
    { name: '05-auth-email-off', ctx: emailOff, path: '/auth/sign-in?expired=1', cookie: '' },
    { name: '06-alerts-emails', ctx: signedIn.ctx, path: '/settings/emails', cookie: signedIn.cookie, narrowPng: true },
    {
      name: '07-alerts-unsubscribe',
      ctx: signedIn.ctx,
      path: `/alerts/unsubscribe?token=${encodeURIComponent(unsubToken)}`,
      cookie: '',
    },
  ];
}

function buildEmailScenes() {
  const back = { camera: 'Front Door', times: '1:40 PM to 2:20 PM', duration: '40 min' };
  const base = {
    openUrl: 'https://everkeep.app/clips',
    emailsUrl: 'https://everkeep.app/settings/emails',
    stopUrl: 'https://everkeep.app/alerts/unsubscribe?token=sample',
    companyName: 'Everkeep LLC',
    postalAddress: '123 Pine St, Austin, TX 78701',
    pc: false,
  };
  return [
    {
      name: 'email-01-first-clip',
      rendered: templates.renderFirstClipSavedEmail({
        ...base,
        camera: 'Front Door',
        timeText: 'Dec 25, 2026, 9:12 AM',
      }),
    },
    {
      name: 'email-02-link-ended',
      rendered: templates.renderRingLinkEndedEmail(base),
    },
    {
      name: 'email-03-offline',
      rendered: templates.renderOfflineGapEmail({
        ...base,
        cameras: ['Garage', 'Backyard'],
        sinceText: '1:40 PM',
        sinceEach: ['1:40 PM', '2:05 PM'],
        stillOffline: ['Driveway'],
        activeOthers: ['Front Door'],
      }),
    },
    {
      name: 'email-04-monthly-summary',
      rendered: templates.renderMonthlyDigestEmail({
        ...base,
        monthLabel: 'November',
        monthCount: 412,
        totalSaved: 1840,
        past180Days: 290,
        activeCameras: 3,
        failedCount: 2,
        failedNote: 'Google Drive was full on Nov 18.',
        failedUrl: 'https://everkeep.app/clips?show=not_saved',
        cameraCounts: [
          { camera: 'Front Door', clips: 245 },
          { camera: 'Driveway', clips: 121 },
          { camera: 'Backyard', clips: 46 },
        ],
        notes: ['Garage was offline for 45 min on Nov 12, 2026.'],
      }),
    },
    {
      name: 'email-05-monthly-ended',
      rendered: templates.renderMonthlyDigestEmail({
        ...base,
        monthLabel: 'November',
        monthCount: 0,
        totalSaved: 1840,
        past180Days: 290,
        activeCameras: 0,
        planEndedOn: 'Nov 30, 2026',
        failedCount: 0,
        failedUrl: 'https://everkeep.app/clips?show=not_saved',
        cameraCounts: [],
        notes: [],
      }),
    },
    {
      name: 'email-06-sign-in',
      rendered: templates.renderSignInEmail({
        code: '482913',
        magicUrl: 'https://everkeep.app/auth/magic?token=sample',
        expiresMinutes: 10,
        companyName: base.companyName,
        postalAddress: base.postalAddress,
      }),
    },
    { name: 'email-07-drive-full', rendered: templates.renderSavingStoppedEmail({ ...base, reason: 'storage_full' }) },
    {
      name: 'email-08-drive-disconnected',
      rendered: templates.renderSavingStoppedEmail({ ...base, reason: 'drive_disconnected' }),
    },
    {
      name: 'email-09-finish-linking',
      rendered: templates.renderLinkCodeEmail({ ...base, code: '482913', expiresMinutes: 10 }),
    },
    { name: 'email-10-back-online', rendered: templates.renderBackOnlineEmail({ ...base, cameras: [back] }) },
    {
      name: 'email-11-back-online-several',
      rendered: templates.renderBackOnlineEmail({
        ...base,
        cameras: [back, { camera: 'Garage', times: '1:40 PM to 3:05 PM', duration: '1 hr 25 min' }],
      }),
    },
    {
      name: 'email-12-back-online-long',
      rendered: templates.renderBackOnlineEmail({
        ...base,
        cameras: [{ camera: 'Backyard Floodlight', times: 'Dec 23, 2026 11:40 PM to Dec 25, 2026 2:20 AM', duration: '26 hr 40 min' }],
      }),
    },
  ];
}

// ---- Headless Chrome via CDP ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-sec-chrome-'));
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

const measure = (width, isEmail) => `(async () => {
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
    if (el.closest('.vault, .solo-hero') || picture) continue;
    const [a, b] = [light(numbers(style.color)), light(behind ? numbers(getComputedStyle(behind).backgroundColor) : [255, 255, 255])];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const need = size >= 24 || (size >= 18.66 && style.fontWeight >= 700) ? 3 : 4.5;
    if (ratio < need) faults.push('"' + text.slice(0, 40) + '" contrast ' + ratio.toFixed(2));
  }
  for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.matches('.skip') || el.closest('[inert]')) continue;
    // Checkboxes inside a <label class="check"> delegate their tap target to the enclosing label.
    const target = el.type === 'checkbox' && el.closest('label') ? el.closest('label') : el;
    const { height, width: w } = target.getBoundingClientRect();
    if (w < 44 || height < 44) faults.push('"' + (target.innerText || el.name || el.getAttribute('aria-label') || '').trim().slice(0, 40) + '" size ' + Math.round(w) + 'x' + Math.round(height) + 'px');
  }
  return { faults: [...new Set(faults)], scrollHeight, visibleWords, isEmail: ${Boolean(isEmail)} };
})()`;

const WEB_SIZES = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
};
const EMAIL_SIZES = {
  '320': { width: 320, height: 760 },
  '390': { width: 390, height: 844 },
};

const problems = [];
const metrics = {};

try {
  const webScenes = await buildWebScenes();
  for (const scene of webScenes) {
    if (wanted.length && !wanted.some((part) => scene.name.includes(part))) continue;
    const server = createServer((req, res) => {
      if (scene.html && req.url === '/__capture') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(scene.html);
        return;
      }
      if (scene.cookie) req.headers.cookie = scene.cookie;
      scene.ctx.app(req, res);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const urlPath = scene.html ? '/__capture' : scene.path;
    for (const [size, { width, height }] of Object.entries(WEB_SIZES)) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 700,
      });
      await call('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${urlPath}` });
      await sleep(350);
      const res = await evaluate(measure(width, false));
      metrics[`${scene.name}-${size}`] = { words: res.visibleWords, height: res.scrollHeight };
      for (const fault of res.faults) problems.push(`${scene.name}-${size}: ${fault}`);
      const { data } = await call('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height: res.scrollHeight, scale: 1 },
      });
      writeFileSync(join(outDir, `${scene.name}-${size}.png`), data, 'base64');
    }
    // Also verify 320px narrow mobile zero overflow/contrast/44px faults.
    await call('Emulation.setDeviceMetricsOverride', {
      width: 320,
      height: 760,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}${urlPath}` });
    await sleep(250);
    const narrow = await evaluate(measure(320, false));
    for (const fault of narrow.faults) problems.push(`${scene.name}-320: ${fault}`);
    if (scene.narrowPng) {
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(outDir, `${scene.name}-320.png`), data, 'base64');
    }
    server.close();
    log(
      `captured ${scene.name} (mobile: ${metrics[`${scene.name}-mobile`].words}w / ${metrics[`${scene.name}-mobile`].height}px, desktop: ${metrics[`${scene.name}-desktop`].words}w / ${metrics[`${scene.name}-desktop`].height}px)`,
    );
  }

  const emailScenes = buildEmailScenes();
  let activeHtml = '';
  const emailServer = createServer((_req, res) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(activeHtml);
  });
  await new Promise((done) => emailServer.listen(0, '127.0.0.1', done));

  for (const scene of emailScenes) {
    if (wanted.length && !wanted.some((part) => scene.name.includes(part))) continue;
    activeHtml = scene.rendered.html;
    for (const [size, { width, height }] of Object.entries(EMAIL_SIZES)) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await call('Page.navigate', { url: `http://127.0.0.1:${emailServer.address().port}/` });
      await sleep(250);
      const res = await evaluate(measure(width, true));
      metrics[`${scene.name}-${size}`] = { words: res.visibleWords, height: res.scrollHeight };
      for (const fault of res.faults) problems.push(`${scene.name}-${size}: ${fault}`);
      // Capture full rendered email height so nothing is clipped.
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: Math.max(height, res.scrollHeight + 16),
        deviceScaleFactor: 1,
        mobile: true,
      });
      await sleep(100);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(outDir, `${scene.name}-${size}.png`), data, 'base64');
    }
    log(
      `captured ${scene.name} (320px: ${metrics[`${scene.name}-320`].words}w / ${metrics[`${scene.name}-320`].height}px, 390px: ${metrics[`${scene.name}-390`].words}w / ${metrics[`${scene.name}-390`].height}px)`,
    );
  }
  emailServer.close();

  writeFileSync(join(outDir, 'metrics.json'), JSON.stringify(metrics, null, 2));
  for (const problem of problems) log(`PROBLEM: ${problem}`);
} finally {
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
