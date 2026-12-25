// Checks and photographs every customer email, and the pages a customer sees before there is
// anything on them. The emails come from the REAL templates and the pages from the REAL app.
// Ring and Google are the in-process fakes from test/helpers, so all values are samples.
// Run: node capture.mjs <app checkout with node_modules> <folder for the pictures> [--only <part of a name>]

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

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [--only <part of a name>]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const only = argv[4] === '--only' ? argv[5] : '';
mkdirSync(out, { recursive: true });

// The clock stands still, so every run shows the same page.
const RealDate = Date;
let now = RealDate.parse('2026-12-01T09:00:00-05:00');
globalThis.Date = class extends RealDate {
  constructor(...a) {
    super(...(a.length ? a : [now]));
  }
  static now() {
    return now;
  }
};
const DAY = 24 * 60 * 60_000;

const { createServer: createVite } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')));
const request = createRequire(join(app, 'package.json'))('supertest');
const vite = await createVite({
  root: app, configFile: false, logLevel: 'error', appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
});
const { setup, link, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { deliver, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');
const { loadCompanyDetails } = await vite.ssrLoadModule('/src/config.ts');
const mail = await vite.ssrLoadModule('/src/email/templates.ts');

// ---- Emails ----
const LONG = 'BackyardGateCameraNextToTheOldGardenShed1234';
const XSS = '<img src=x onerror=alert(1)>';
const token = 'eyJhbGciOiJIUzI1NiJ9'.repeat(5);
const company = { companyName: 'Sample Company LLC', postalAddress: '1 Sample St, Dover, DE 19901' };
const links = {
  ...company, pc: false, openUrl: `${ORIGIN}/clips`, emailsUrl: `${ORIGIN}/settings/emails`,
  stopUrl: `${ORIGIN}/alerts/unsubscribe?token=${token}`, failedUrl: `${ORIGIN}/clips?show=not_saved`,
};
const month = (values) => mail.renderMonthlyDigestEmail({
  ...links, monthLabel: 'November', past180Days: 0, activeCameras: 3, failedCount: 0, notes: [], notSaving: [],
  camerasUrl: `${ORIGIN}/ring/linked`,
  cameraCounts: [], ...values,
});
const four = [
  { camera: 'Front Door', clips: 5204 }, { camera: 'Driveway', clips: 4117 },
  { camera: LONG, clips: 3158 }, { camera: 'Garage', clips: 1 },
];

/** name: [email, the camera names it has to show exactly once] */
const EMAILS = {
  'sign-in': [mail.renderSignInEmail({ ...company, code: '482913', magicUrl: `${ORIGIN}/auth/magic?token=${token}`, expiresMinutes: 10 })],
  'email-proof': [mail.renderLinkCodeEmail({ ...company, code: '482913', expiresMinutes: 9 })],
  'email-proof-last-minute': [mail.renderLinkCodeEmail({ ...company, code: '482913', expiresMinutes: 0 })],
  'first-clip': [mail.renderFirstClipSavedEmail({ ...links, camera: 'Front Door', timeText: 'Dec 1, 2026, 9:12 AM' }), ['Front Door']],
  'first-clip-long-name': [mail.renderFirstClipSavedEmail({ ...links, camera: LONG, timeText: 'Dec 21, 2026, 12:12 PM' }), [LONG]],
  'link-ended': [mail.renderRingLinkEndedEmail(links)],
  'saving-stopped': [mail.renderSavingStoppedEmail({ ...links, reason: 'drive_disconnected' })],
  'drive-full': [mail.renderSavingStoppedEmail({ ...links, reason: 'storage_full' })],
  'month-first': [month({
    monthCount: 412, totalSaved: 412, first180Date: 'May 2, 2027',
    cameraCounts: [{ camera: 'Front Door', clips: 236 }, { camera: 'Driveway', clips: 131 }, { camera: 'Garage', clips: 45 }],
  }), ['Front Door', 'Driveway', 'Garage']],
  'month-busy': [month({
    monthCount: 12480, totalSaved: 98214, past180Days: 31406, activeCameras: 4, failedCount: 14,
    failedNote: 'Google Drive was full from Nov 3 to Nov 5.', cameraCounts: four,
    notes: [`${LONG} was offline 4 times on Nov 9, 2026, 2 hr in total.`, 'Garage was offline for 45 min on Nov 21, 2026.'],
  })],
  'month-huge': [month({ monthCount: 41205, totalSaved: 312480, past180Days: 131406, activeCameras: 12, cameraCounts: four })],
  'month-one-camera': [month({ monthCount: 1, totalSaved: 1, activeCameras: 1, first180Date: 'May 29, 2027', cameraCounts: [{ camera: 'Front Door', clips: 1 }] })],
  'month-quiet': [month({ monthCount: 0, totalSaved: 412, first180Date: 'May 2, 2027' })],
  'month-plan-ended': [month({ monthCount: 9, totalSaved: 412, activeCameras: 0, cameraCounts: [{ camera: 'Front Door', clips: 9 }] })],
  'month-none-saved': [month({ monthCount: 0, totalSaved: 0, activeCameras: 1, failedCount: 3, failedNote: 'Ring had no recording.' })],
  'back-online': [mail.renderBackOnlineEmail({ ...links, cameras: [{ camera: 'Front Door', times: '1:40 PM to 2:20 PM', duration: '40 min' }] }), ['Front Door']],
  'back-online-long-names': [mail.renderBackOnlineEmail({ ...links, cameras: [
    { camera: LONG, times: 'Dec 13, 9:05 AM to Dec 14, 6:12 PM', duration: '1 day 9 h' }, { camera: 'Garage', times: '1:40 PM to 2:20 PM', duration: '40 min' },
  ] }), [LONG, 'Garage']],
  'unsafe-names': [month({ monthCount: 2, totalSaved: 2, failedCount: 1, failedNote: XSS, cameraCounts: [{ camera: XSS, clips: 2 }], notes: [] })],
};
const PICTURES = ['sign-in', 'email-proof', 'first-clip', 'first-clip-long-name', 'link-ended', 'month-first', 'month-busy', 'month-quiet', 'month-none-saved', 'back-online-long-names'];

// ---- Pages with nothing on them yet ----
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const CAMERAS = [{ id: 'front', name: 'Front Door' }, { id: 'drive', name: 'Driveway' }];
async function house({ drive = true, plan = true } = {}) {
  now = RealDate.parse('2026-12-01T09:00:00-05:00');
  const ctx = setup({ company: loadCompanyDetails({
    COMPANY_LEGAL_NAME: company.companyName, COMPANY_POSTAL_ADDRESS: company.postalAddress, COMPANY_STATE: 'Delaware',
    COMPANY_SINCE_YEAR: '2026', CONTACT_EMAIL_DOMAIN: 'example.com', PAGES_EFFECTIVE_DATE: '2027-01-31',
  }).company, emailTransport: { send: async () => {} } });
  ctx.fake.setDevices(customer.accountId, CAMERAS);
  ctx.fake.setSubscriptions(customer.accountId, plan ? [{ devices: CAMERAS.map(({ id }) => id), expiresAt: now + 30 * DAY }] : []);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  // The first-visit tour would cover the pages. It has its own board: ../first-tour.
  await ctx.stores.users.setTourSeen((await ctx.stores.users.findByEmail(customer.email)).id);
  await ctx.maintain();
  const post = (path, body) => request(ctx.app).post(path).set('Cookie', cookie).set('Origin', ORIGIN).type('form').send(body);
  if (drive) {
    const connect = await post('/api/drive/connect', { accountId: customer.accountId, timeZone: 'America/New_York' }).expect(303);
    ctx.google.addCode('google-code');
    await request(ctx.app).get('/api/drive/callback').set('Cookie', cookie)
      .query({ state: new URL(connect.headers.location).searchParams.get('state'), code: 'google-code' }).expect(303);
  }
  return { ctx, cookie, post };
}
const ready = await house();
const noDrive = await house({ drive: false });
const noPlan = await house({ plan: false });
const newIncident = await house();
const incident = (await newIncident.post('/api/incidents', { title: 'Porch parcel taken' }).expect(303)).headers.location;
// Only a camera that went offline: the first line on Activity, and still no clip.
const gapOnly = await house();
await deliver(gapOnly.ctx.app, ringPayload({ accountId: customer.accountId, type: 'device_offline', attributes: { source: 'drive', source_type: 'devices', timestamp: now } })).expect(200);
await gapOnly.ctx.queue.idle();
const PAGES = {
  'clips-waiting': [ready, '/clips'], 'clips-no-drive': [noDrive, '/clips'], 'clips-no-plan': [noPlan, '/clips'],
  'clips-no-match': [ready, '/clips?show=not_saved'],
  'incidents-none': [ready, '/incidents'], 'incident-no-clips': [newIncident, incident],
  'activity-none': [ready, '/activity'], 'activity-no-plan': [noPlan, '/activity'], 'activity-offline-only': [gapOnly, '/activity'],
};
const PAGE_PICTURES = ['clips-waiting', 'clips-no-drive', 'incidents-none', 'activity-none'];

// ---- One local server: it shows whatever is `current` ----
let current;
const server = createServer((req, res) => {
  if (current.html) return res.setHeader('content-type', 'text/html; charset=utf-8').end(current.html);
  now = RealDate.parse('2026-12-01T11:00:00-05:00');
  req.headers.cookie = current.cookie;
  return current.ctx.app(req, res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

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
const problems = new Map();
let where = '';
/** The same fault at several widths is one line. */
const problem = (page, fault, width) => {
  const key = `${page}: ${fault}`;
  problems.set(key, [...(problems.get(key) ?? []), width]);
};
let loaded = () => {};
socket.addEventListener('message', ({ data }) => {
  const { id, result, method, params } = JSON.parse(data);
  waiting.get(id)?.(result);
  if (method === 'Page.loadEventFired') loaded();
  if (method === 'Log.entryAdded' && !/favicon/.test(params.entry.url ?? '')) problem(where, `browser message: ${params.entry.text}`, '');
  if (method === 'Runtime.exceptionThrown') problem(where, `script error: ${params.exceptionDetails.text}`, '');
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
    if (el.closest('.vault') || picture || (behind && getComputedStyle(behind).backgroundImage !== 'none')) continue;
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

const plain = (text) => text.replace(/\s+/g, ' ').trim();
/** Same words in the inbox, on the screen and in the plain version, and nothing said twice. */
async function checkWords(name, { subject, html, text }, cameras = []) {
  const blocks = await evaluate(`[...document.querySelectorAll('h1, p, li, td')].filter((el) => !el.querySelector('h1, p, li, td, div')).map((el) => el.innerText).filter((t) => t.trim())`);
  const shown = plain(await evaluate('document.body.innerText'));
  const sentences = blocks.flatMap((block) => plain(block).split(/(?<=[.!?]) /)).filter((s) => s.split(' ').length > 2);
  for (const sentence of new Set(sentences)) {
    const bare = sentence.replace(/[.]$/, '').toLowerCase();
    if (shown.toLowerCase().split(bare).length - 1 > 1) problem(name, `"${sentence}" is there twice`, '');
  }
  for (const camera of cameras) {
    if (shown.split(camera).length - 1 !== 1) problem(name, `"${camera}" is not there exactly once`, '');
  }
  const preview = plain(await evaluate('document.querySelector("body > div").textContent'));
  if (preview.toLowerCase().includes(subject.toLowerCase())) problem(name, 'the preview repeats the subject', '');
  // Every number and every sentence is in the plain version too.
  const flat = plain(text).toLowerCase();
  for (const sentence of new Set(sentences)) {
    if (!sentence.split(' ').every((word) => flat.includes(word.replace(/[.,:;·]+$/, '').toLowerCase()))) problem(name, `not in the plain version: "${sentence}"`, '');
  }
  if (blocks.some((block) => /\d[\d,]*\n\d/.test(block))) problem(name, 'a number breaks in two', '');
  if (/<img|<script/i.test(html)) problem(name, 'a name got into the page as code', '');
  if (/undefined|NaN|null/.test(html + text + subject)) problem(name, 'an empty value is shown', '');
  log(`\n[${name}] ${subject}\n  inbox: ${preview}\n${text.replace(/token=\S+/g, 'token=…').replace(/^/gm, '  | ')}`);
}

const show = async (width, address, height = 800) => {
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
  const load = new Promise((done) => { loaded = done; });
  await call('Page.navigate', { url: base + address });
  await load;
  for (const fault of await evaluate(measure)) problem(where, fault, width);
};
const picture = async (name, width) => {
  const height = Math.min(3000, await evaluate('document.documentElement.scrollHeight'));
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
  await sleep(100);
  const { data } = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name}-${width}.png`), Buffer.from(data, 'base64'));
};

let checked = 0;
try {
  for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable']) await call(method);
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  for (const [name, [rendered, cameras]] of Object.entries(EMAILS)) {
    if (!name.includes(only)) continue;
    where = name;
    current = rendered;
    for (const width of [320, 390]) {
      await show(width, '/', 100);
      if (PICTURES.includes(name)) await picture(`email-${name}`, width);
    }
    await checkWords(name, rendered, cameras);
    checked += 1;
  }
  for (const [name, [who, address]] of Object.entries(PAGES)) {
    if (!name.includes(only)) continue;
    where = name;
    current = who;
    for (const width of [320, 390, 1280]) {
      await show(width, address);
      if (PAGE_PICTURES.includes(name)) await picture(name, width);
    }
    checked += 1;
  }
  log(`\n${checked} emails and pages checked`);
  for (const [text, widths] of problems) log(`PROBLEM: ${text} (${widths.join(', ')})`);
  if (!problems.size) log('No problems found');
} finally {
  chrome.kill();
  server.close();
  await vite.close();
}
exit(problems.size ? 1 : 0);
