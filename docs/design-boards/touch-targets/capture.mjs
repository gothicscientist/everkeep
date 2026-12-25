// Measures every control on every live screen of the REAL Everkeep app, and photographs a few.
// A control is what a finger can hit: a link, button, field, menu or fold-out. It must be 44 px
// tall, must not lie over another one, and the page must not be wider than the screen.
// A link in the middle of a sentence follows its text, so it is only counted.
// Ring and Google are the in-process fakes from test/helpers, so the customer is sample data.
// Run: node capture.mjs <app checkout with node_modules> <folder for the pictures> [--page <part of a name>]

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

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder> [--page <part of a name>]');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
const only = argv[4] === '--page' ? argv[5] : '';
mkdirSync(out, { recursive: true });

// The clock stands still, so every run shows the same page.
const RealDate = Date;
const at = (time) => RealDate.parse(`2026-12-18T${time}-05:00`);
let now = at('13:00:00');
globalThis.Date = class extends RealDate {
  constructor(...a) {
    super(...(a.length ? a : [now]));
  }
  static now() {
    return now;
  }
};
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const { createServer: createVite } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')));
const request = createRequire(join(app, 'package.json'))('supertest');
const vite = await createVite({
  root: app, configFile: false, logLevel: 'error', appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
});
const { setup, link, linkParams, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { deliver, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');
const { loadCompanyDetails } = await vite.ssrLoadModule('/src/config.ts');
const { renderOfflineGapEmail } = await vite.ssrLoadModule('/src/email/templates.ts');
const { company } = loadCompanyDetails({
  COMPANY_LEGAL_NAME: 'Sample Company LLC', COMPANY_POSTAL_ADDRESS: '1 Sample St, Dover, DE 19901', COMPANY_STATE: 'Delaware',
  COMPANY_SINCE_YEAR: '2026', CONTACT_EMAIL_DOMAIN: 'example.com', PAGES_EFFECTIVE_DATE: '2027-01-31',
});
const emailTransport = { send: async () => {} };
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const CAMERAS = [
  { id: 'front', name: 'Front Door' }, { id: 'drive', name: 'Driveway' }, { id: 'garage', name: 'Garage' },
  { id: 'longcam', name: 'BackyardGateCameraNextToTheOldGardenShed1234' }, { id: 'porch', name: 'Back Porch' },
];

/** A signed-in customer. `ready` has a plan, Google Drive, clips and an incident. */
async function newHouse(ready) {
  now = at('13:00:00');
  const ctx = setup({ company, emailTransport });
  ctx.fake.setDevices(customer.accountId, CAMERAS);
  ctx.fake.setSubscriptions(customer.accountId, ready
    ? [{ devices: ['front', 'drive', 'garage', 'longcam'], expiresAt: now + 30 * DAY }] : []);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  // The first-visit tour would cover /ring/linked. It has its own board: ../first-tour.
  await ctx.stores.users.setTourSeen((await ctx.stores.users.findByEmail(customer.email)).id);
  await ctx.maintain();
  const post = (path, body = {}) =>
    request(ctx.app).post(path).set('Cookie', cookie).set('Origin', ORIGIN).type('form').send(body);
  if (!ready) return { ctx, cookie, post };

  const connect = await post('/api/drive/connect', { accountId: customer.accountId, timeZone: 'America/New_York' }).expect(303);
  ctx.google.addCode('google-code');
  await request(ctx.app).get('/api/drive/callback').set('Cookie', cookie)
    .query({ state: new URL(connect.headers.location).searchParams.get('state'), code: 'google-code' }).expect(303);

  const clip = (id, deviceId, kind, time, more = {}) => ctx.stores.clips.add({
    id, accountId: customer.accountId, deviceId, kind, eventTime: at(time), createdAt: at(time), status: 'saved', attempts: 1,
    recording: { start: at(time), end: at(time) + 30_000, prerollOffset: 0, version: 'v1' },
    saved: { start: at(time), end: at(time) + 30_000, prerollOffset: 0, fileIds: [`file-${id}`] }, ...more,
  });
  const unsaved = { recording: undefined, saved: undefined };
  await clip('c1', 'front', 'ding', '13:48:10');
  await clip('c2', 'drive', 'motion', '13:51:40', { subType: 'vehicle' });
  await clip('c3', 'longcam', 'motion', '13:53:20', { status: 'not_saved', reason: 'no_recording', ...unsaved });
  await clip('c4', 'garage', 'motion', '13:58:15', { subType: 'human' });
  await clip('c5', 'front', 'motion', '14:06:10', { status: 'waiting', ...unsaved });
  await clip('c6', 'front', 'motion', '14:15:00', { subType: 'human' });
  now = at('14:20:00');
  for (const [type, time] of [['device_offline', '13:54:00'], ['device_online', '14:02:00']]) {
    await deliver(ctx.app, ringPayload({ accountId: customer.accountId, type, attributes: { source: 'longcam', source_type: 'devices', timestamp: at(time) } })).expect(200);
    await ctx.queue.idle();
  }
  const created = await post('/api/incidents', { title: 'Porch parcel taken', note: 'Package was delivered at 1:48 PM.' }).expect(303);
  const incident = created.headers.location;
  for (const clipId of ['c1', 'c2', 'c3', 'c4', 'c5']) await post(`/api${incident}/clips`, { clipId }).expect(303);
  return { ctx, cookie, post, incident };
}

const ready = await newHouse(true);
const fresh = await newHouse(false);
now = at('14:30:00');
const stranger = { accountId: 'ava1.ring.account.stranger', email: undefined };
const linking = linkParams(stranger);
await request(ready.ctx.app).post('/ring/token').type('form').send({ code: 'none' });
const user = await ready.ctx.stores.users.findByEmail(customer.email);
const unsubscribe = `/alerts/unsubscribe?token=${encodeURIComponent(ready.ctx.unsubscribe.issue(user.id, 'camera_offline'))}`;
const own = { accountId: customer.accountId, deviceId: 'front' };
const LONG_NAME = CAMERAS[3].name;

const PAGES = {
  // name: [customer, address or form to send, take pictures]
  'clips': [ready, '/clips', true],
  'settings': [ready, '/settings', true],
  'settings, new customer': [fresh, '/settings'],
  'email alerts': [ready, '/settings/emails', true],
  'email alerts, saved': [ready, '/settings/emails?saved=1'],
  'unsubscribe': [ready, unsubscribe],
  'activity': [ready, '/activity'],
  'incidents': [ready, '/incidents', true],
  'incidents, none yet': [fresh, '/incidents'],
  'incident': [ready, ready.incident, true],
  'help': [ready, '/help', true],
  'how it works': [ready, '/how-it-works'],
  'setup': [ready, '/onboarding'],
  'setup, new customer': [fresh, '/onboarding'],
  'cameras': [ready, '/ring/linked', true],
  'cameras, new customer': [fresh, '/ring/linked'],
  'camera check': [ready, ['/api/cameras/check', own]],
  'delete account': [ready, '/account/delete', true],
  'home': [undefined, '/'],
  'how it works, signed out': [undefined, '/how-it-works'],
  'sign in': [undefined, '/auth/sign-in', true],
  'sign in, code': [undefined, ['/auth/email', { email: customer.email }]],
  'not signed in': [undefined, '/settings'],
  'linking': [undefined, `/ring/link?${new globalThis.URLSearchParams(linking)}`, true],
  'linking, expired': [undefined, '/ring/link'],
  'linking, no match': [undefined, ['/api/link', linking]],
  'account deleted': [undefined, '/account/deleted'],
  'privacy': [undefined, '/privacy'],
  'terms': [undefined, '/terms'],
  'delete data': [undefined, '/delete-data'],
  'support': [undefined, '/support'],
};

// ---- One local server for all pages: the first part of the address picks the page ----
let current;
const server = createServer(async (req, res) => {
  const [house, address] = current;
  if (req.url === '/form-answer') {
    const [path, body] = address;
    const answer = await (house ?? { post: (p, b) => request(ready.ctx.app).post(p).set('Origin', ORIGIN).type('form').send(b) }).post(path, body);
    res.writeHead(answer.status, { 'content-type': 'text/html', 'content-security-policy': answer.headers['content-security-policy'] ?? '' });
    res.end(answer.text);
    return;
  }
  if (house) req.headers.cookie = house.cookie;
  else delete req.headers.cookie;
  (house ?? ready).ctx.app(req, res);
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
  // Pages for errors answer 4xx on purpose, and the clips have no pictures.
  if (method === 'Log.entryAdded' && params.entry.source !== 'network') problem(where, `browser message: ${params.entry.text}`, '');
  if (method === 'Runtime.exceptionThrown') problem(where, `script error: ${params.exceptionDetails.text}`, '');
});
const call = (method, params = {}) => new Promise((done) => {
  waiting.set((serial += 1), done);
  socket.send(JSON.stringify({ id: serial, method, params }));
});
const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

const measure = `(async () => {
  await document.fonts.ready;
  for (const fold of document.querySelectorAll('details')) fold.open = true;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const faults = [];
  if (document.documentElement.scrollWidth > innerWidth) faults.push('the page is wider than the screen');
  const union = (a, b) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) });
  const controls = [];
  let inSentences = 0;
  for (const el of document.querySelectorAll('a[href], button, select, textarea, summary, input:not([type=hidden]), [tabindex="0"]')) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('[inert]') || el.matches('.skip')) continue;
    // A tick box is hit through its label.
    const hit = el.matches('[type=checkbox], [type=radio]') ? el.closest('label') ?? el : el;
    let box = hit.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    // The raised face of a button is part of it.
    if (el.matches('.btn') && el.firstElementChild) box = union(box, el.firstElementChild.getBoundingClientRect());
    const name = (el.matches('select, input, textarea') ? el.name || el.type : el.getAttribute('aria-label') || el.innerText).trim().replace(/\\s+/g, ' ').slice(0, 44);
    if (el.matches('a') && getComputedStyle(el).display === 'inline') {
      let block = el.parentElement;
      while (getComputedStyle(block).display === 'inline') block = block.parentElement;
      const around = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let words = '';
      while (around.nextNode()) if (!around.currentNode.parentElement.closest('a')) words += around.currentNode.data;
      if (/\\w/.test(words)) { inSentences += 1; continue; }
    }
    const height = box.bottom - box.top;
    if (height < 43.9) faults.push(el.localName + (el.className ? '.' + String(el.className).split(' ').join('.') : '') + ' "' + name + '" is ' + Math.round(height) + ' px tall');
    if (box.right > innerWidth + 0.5 || box.left < -0.5) faults.push('"' + name + '" leaves the screen');
    // Safari on iPhone zooms the page when a field has smaller words than this.
    if (innerWidth < 700 && el.matches('select, textarea, input:not([type=checkbox], [type=file])') && parseFloat(getComputedStyle(el).fontSize) < 16) faults.push('field "' + name + '" makes an iPhone zoom in');
    controls.push({ el, hit, name, box, pinned: Boolean(el.closest('.tabs, .side')) });
  }
  controls.forEach((a, i) => controls.slice(i + 1).forEach((b) => {
    if (a.pinned !== b.pinned || a.hit.contains(b.hit) || b.hit.contains(a.hit)) return;
    const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
    const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
    if (across > 1 && down > 1) faults.push('"' + a.name + '" lies over "' + b.name + '" by ' + Math.round(Math.min(across, down)) + ' px');
  }));
  return { faults: [...new Set(faults)], count: controls.length, inSentences };
})()`;

const picture = async (name, width, height) => {
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: width < 700 });
  await sleep(100);
  const { data } = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name.replace(/\W+/g, '-')}-${width}.png`), Buffer.from(data, 'base64'));
};

const totals = { controls: 0, inSentences: 0, pages: 0 };
try {
  for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable']) await call(method);
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  for (const [name, page] of Object.entries(PAGES)) {
    if (!name.includes(only)) continue;
    where = name;
    current = page;
    totals.pages += 1;
    for (const [width, height] of [[320, 640], [390, 844], [1280, 800]]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: width < 700 });
      const load = new Promise((done) => { loaded = done; });
      await call('Page.navigate', { url: base + (Array.isArray(page[1]) ? '/form-answer' : page[1]) });
      await load;
      const { faults, count, inSentences } = await evaluate(measure);
      if (!(await evaluate('document.querySelector("h1")?.innerText'))) problem(name, 'the page has no title', width);
      for (const fault of faults) problem(name, fault, width);
      totals.controls += count;
      totals.inSentences += inSentences;
      if (page[2]) await picture(name, width, Math.min(4000, await evaluate('document.documentElement.scrollHeight')));
    }
  }

  // The offline email, as a phone shows it.
  if ('offline email'.includes(only)) {
    where = 'offline email';
    const mail = {
      openUrl: `${ORIGIN}/clips`, emailsUrl: `${ORIGIN}/settings/emails`, stopUrl: `${ORIGIN}/alerts/unsubscribe`,
      companyName: 'Sample Company LLC', postalAddress: '1 Sample St, Dover, DE 19901', pc: false,
    };
    const mails = {
      'email-one': { cameras: ['Front Door'], sinceText: '1:40 PM', activeOthers: ['Driveway', 'Garage'] },
      'email-together': { cameras: ['Front Door', 'Driveway'], sinceText: '1:40 PM', activeOthers: ['Garage'] },
      'email-week': {
        cameras: ['Front Door', 'Driveway', LONG_NAME], sinceText: 'Dec 13, 2026, 9:05 AM', activeOthers: ['Garage'],
        sinceEach: ['Dec 13, 2026, 9:05 AM', 'Dec 15, 2026, 6:12 PM', '1:40 PM'],
        stillOffline: ['Back Porch'],
      },
      'email-week-still': {
        cameras: ['Driveway'], sinceText: '1:40 PM', activeOthers: ['Garage'],
        stillOffline: ['Front Door'],
      },
    };
    const { frameTree } = await call('Page.getFrameTree');
    for (const [name, words] of Object.entries(mails)) {
      const rendered = renderOfflineGapEmail({ ...mail, ...words });
      const visible = rendered.html.slice(rendered.html.indexOf('<table'));
      for (const cam of [...words.cameras, ...(words.stillOffline ?? [])]) {
        if (visible.split(cam).length - 1 !== 1) problem(name, `"${cam}" is not listed exactly once`, 320);
      }
      for (const width of [320, 390]) {
        // Clear the app's strict CSP before rendering an email with inline styles.
        const blank = new Promise((done) => { loaded = done; });
        await call('Page.navigate', { url: 'about:blank' });
        await blank;
        await call('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: 1.5, mobile: true });
        await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html: rendered.html });
        await sleep(100);
        if (await evaluate('document.documentElement.scrollWidth > innerWidth')) problem(name, 'the email is wider than the screen', width);
        await picture(name, width, await evaluate('document.documentElement.scrollHeight'));
      }
    }
  }
  log(`${totals.pages} pages at 3 widths: ${totals.controls} controls measured, ${totals.inSentences} links inside sentences`);
  for (const [text, widths] of problems) log(`PROBLEM: ${text} (${widths.join(', ')})`);
  if (!problems.size) log('No problems found');
} finally {
  chrome.kill();
  server.close();
  await vite.close();
}
exit(problems.size ? 1 : 0);
