// Photographs and checks a new customer's first week in the REAL Everkeep app, at 320, 390 and 1280 px.
// Ring and Google are the in-process fakes from test/helpers, so names and clips are sample data.
// Everything else (linking, webhooks, backup, pages) is the code customers use.
// Run: node capture.mjs <app checkout with node_modules> <folder for the pictures> [scene ...]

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

// ---- The app's clock, so dates are the same on every run ----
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
const { createServer: createVite } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')));
const request = require('supertest');
const vite = await createVite({
  root: app, configFile: false, logLevel: 'error', appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
});
const { setup, link, linkParams, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { renderCameraNotSavedEmail, renderFirstClipSavedEmail, renderMonthlyDigestEmail } = await vite.ssrLoadModule('/src/email/templates.ts');
const { offlineNotes } = await vite.ssrLoadModule('/src/alerts/offlineNotes.ts');
const { deliver, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const CAMERAS = [{ id: 'front', name: 'Front Door' }, { id: 'drive', name: 'Driveway' }];
/** New York wall time in December (UTC-5). */
const at = (day, time) => RealDate.parse(`2026-12-${day}T${time}-05:00`);

let planEnds = at('31', '09:00:00');

/** A customer who has just linked Ring, with two cameras: both paid for, unless `plan` is false. */
async function linked({ plan = true } = {}) {
  now = at('01', '09:00:00');
  const ctx = setup();
  ctx.fake.setDevices(customer.accountId, CAMERAS);
  if (plan) ctx.fake.setSubscriptions(customer.accountId, [{ devices: CAMERAS.map(({ id }) => id), expiresAt: planEnds }]);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  // The first-visit tour would cover the pages. It has its own board: ../first-tour.
  await ctx.stores.users.setTourSeen((await ctx.stores.users.findByEmail(customer.email)).id);
  await ctx.maintain();
  const post = (path, body = {}) => request(ctx.app).post(path).set('Cookie', cookie).set('Origin', ORIGIN).type('form').send(body);
  const send = async (type, attributes) => {
    await deliver(ctx.app, ringPayload({ accountId: customer.accountId, type, attributes })).expect(200);
    await ctx.queue.idle();
  };
  let serial = 0;
  /** Ring reports a clip. The backup worker looks at it when `work` runs. */
  const event = async (camera, start, seconds, kind = 'motion', subType) => {
    const end = start + seconds * SECOND;
    now = end + 20 * SECOND;
    ctx.fake.setEvents(camera, [{ id: `event-${(serial += 1)}`, type: kind, start, end, preroll: 0 }]);
    await send(kind === 'ding' ? 'button_press' : 'motion_detected', { source: camera, timestamp: start + 2 * SECOND, ...(subType && { sub_type: subType }) });
  };
  const work = async () => {
    now += MINUTE;
    await ctx.backup.runDue();
  };
  return { ctx, cookie, post, send, event, work };
}

/** Connects Google Drive and returns the page Google sends the customer back to. */
async function connected(options) {
  const house = await linked(options);
  const connect = await house.post('/api/drive/connect', { accountId: customer.accountId, timeZone: 'America/New_York' }).expect(303);
  house.ctx.google.addCode('google-code');
  const back = await request(house.ctx.app).get('/api/drive/callback').set('Cookie', house.cookie)
    .query({ state: new URL(connect.headers.location).searchParams.get('state'), code: 'google-code' }).expect(303);
  return { ...house, landing: back.headers.location };
}

async function firstClip() {
  const house = await connected();
  await house.event('front', at('01', '09:12:04'), 24, 'ding');
  await house.work();
  return house;
}

async function firstDays() {
  const house = await firstClip();
  for (const [camera, day, time, kind, subType] of [
    ['drive', '01', '17:41:10', 'motion', 'vehicle'], ['front', '02', '08:03:55', 'motion', 'human'],
    ['drive', '02', '12:20:31', 'motion'], ['front', '02', '16:47:02', 'motion', 'package_delivery'],
  ]) {
    await house.event(camera, at(day, time), 30, kind, subType);
    await house.work();
    now += 10 * MINUTE;
    await house.ctx.backup.runDue();
  }
  return house;
}

const SUBSCRIPTIONS = 'GET /v1/accounts/me/subscriptions';
/** Paid a minute ago, but Ring does not answer "Check my plan". One refusal for each screen size, and spares. */
async function unanswered(path) {
  const house = await connected({ plan: false });
  house.ctx.fake.setSubscriptions(customer.accountId, [{ devices: CAMERAS.map(({ id }) => id), expiresAt: planEnds }]);
  house.ctx.fake.failNext(SUBSCRIPTIONS, ...Array(12).fill(403));
  await request(house.ctx.app).get('/ring/linked?checked=1').set('Cookie', house.cookie).expect(200);
  return { ...house, path };
}
/** No plan, and video encryption is on for every camera. */
async function encrypted(path) {
  const house = await linked({ plan: false });
  house.ctx.fake.setDevices(customer.accountId, CAMERAS.map((camera) => ({ ...camera, encrypted: true })));
  await house.ctx.maintain();
  return { ...house, path };
}

/** Plan, Google Drive and cameras work for one Ring account. The other just paid, but Ring does not answer. */
async function twoAccounts(path, names = ['Barn', 'Gate']) {
  const house = await connected();
  const second = { accountId: 'ava1.ring.account.second', email: customer.email };
  now += 26 * 60 * MINUTE;
  await link(house.ctx, second, 'code-2');
  house.ctx.fake.setDevices(second.accountId, names.map((name, index) => ({ id: `second-${index}`, name })));
  await house.ctx.maintain();
  house.ctx.fake.silencePlan(second.accountId);
  await request(house.ctx.app).get('/ring/linked?checked=1').set('Cookie', house.cookie).expect(200);
  return { ...house, path };
}
/** 44 characters without a space, and a normal name. */
const LONG = ['Frontdoorcameraoverthegarageandthedriveway12', 'Gate'];
async function brokenDrive(path, how) {
  const house = await twoAccounts(path);
  if (how === 'full') house.ctx.google.setStorageFull(true);
  else house.ctx.google.withdrawAccess();
  await house.event('front', now - 5 * MINUTE, 30);
  await house.work();
  return house;
}
/** The plan is active, and video encryption is on for every camera. */
async function paidEncrypted(path) {
  const house = await linked();
  house.ctx.fake.setDevices(customer.accountId, CAMERAS.map((camera) => ({ ...camera, encrypted: true })));
  await house.ctx.maintain();
  return { ...house, path };
}

/** A paying customer adds cameras in Ring that are not in the plan. */
async function addedCameras(path, names = ['Garage']) {
  const house = await firstDays();
  now = at('03', '10:15:00');
  house.ctx.fake.setDevices(customer.accountId, [...CAMERAS, ...names.map((name, index) => ({ id: `added-${index}`, name }))]);
  await house.send('device_added', { source: 'added-0', source_type: 'devices', timestamp: now });
  return { ...house, path };
}

const letter = { emailsUrl: `${ORIGIN}/settings/emails`, stopUrl: `${ORIGIN}/alerts/unsubscribe`, companyName: 'Company name', postalAddress: 'Postal address' };
const email = ({ html }) => ({
  ctx: { app: (_req, res) => res.setHeader('content-type', 'text/html').end(html) }, cookie: '', path: '/',
});

/** Each scene is one moment of the first week: who the customer is by then, and the page they see. */
const scenes = {
  '01-link': async () => {
    now = at('01', '09:00:00');
    return { ...(await linked()), cookie: '', path: `/ring/link?${new URLSearchParams(linkParams(customer))}` };
  },
  '02-linked': async () => ({ ...(await linked()), path: '/ring/linked' }),
  '03-clips-no-drive': async () => {
    const house = await linked();
    await house.event('front', at('01', '09:12:04'), 24, 'ding');
    await house.work();
    return { ...house, path: '/clips' };
  },
  '04-drive-connected': async () => {
    const house = await connected();
    return { ...house, path: house.landing };
  },
  '05-waiting': async () => ({ ...(await connected()), path: '/clips' }),
  '06-copying': async () => {
    const house = await connected();
    await house.event('front', at('01', '09:12:04'), 24, 'ding');
    return { ...house, path: '/clips' };
  },
  '07-first-saved': async () => ({ ...(await firstClip()), path: '/clips' }),
  '08-quiet-day': async () => {
    const house = await firstDays();
    now = at('04', '18:30:00');
    await house.ctx.maintain();
    return { ...house, path: '/clips' };
  },
  '09-offline': async () => {
    const house = await firstDays();
    now = at('03', '10:15:05');
    await house.send('device_offline', { source: 'drive', source_type: 'devices', timestamp: at('03', '10:15:00') });
    now = at('03', '13:00:00');
    return { ...house, path: '/clips' };
  },
  '10-drive-full': async () => {
    const house = await firstDays();
    house.ctx.google.setStorageFull(true);
    await house.event('front', at('03', '08:15:20'), 30, 'motion', 'human');
    await house.work();
    return { ...house, path: '/clips' };
  },
  '11-drive-signed-out': async () => {
    const house = await firstDays();
    house.ctx.google.withdrawAccess();
    await house.event('front', at('03', '11:15:20'), 30, 'motion', 'human');
    await house.work();
    return { ...house, path: '/clips' };
  },
  '12-ring-signed-out': async () => {
    const house = await firstDays();
    house.ctx.fake.revokeAccessTokens();
    house.ctx.fake.revokeRefreshTokens();
    await house.event('front', at('03', '11:15:20'), 30, 'motion', 'human');
    await house.work();
    return { ...house, path: '/clips' };
  },
  '13-settings': async () => ({ ...(await firstDays()), path: '/settings' }),
  '14-plan-ended-clips': async () => {
    planEnds = at('15', '09:00:00');
    const house = await firstDays();
    now = planEnds + 60 * MINUTE;
    return { ...house, path: '/clips' };
  },
  '15-plan-ended-settings': async () => {
    planEnds = at('15', '09:00:00');
    const house = await firstDays();
    now = planEnds + 60 * MINUTE;
    return { ...house, path: '/settings' };
  },
  '16-cameras': async () => ({ ...(await firstDays()), path: '/ring/linked' }),
  '17-no-cameras': async () => {
    const house = await connected();
    house.ctx.fake.setDevices(customer.accountId, []);
    await house.ctx.maintain();
    return { ...house, path: '/clips' };
  },
  '18-two-offline-long-name': async (path = '/clips') => {
    const house = await connected();
    house.ctx.fake.setDevices(customer.accountId, [
      { id: 'front', name: 'BackyardGateCameraNextToTheOldGardenShed1234', offline: true },
      { id: 'drive', name: 'Driveway', offline: true },
    ]);
    now += 10 * MINUTE;
    await house.ctx.maintain();
    return { ...house, path };
  },
  '18-long-name-settings': () => scenes['18-two-offline-long-name']('/settings'),
  '18-long-name-cameras': () => scenes['18-two-offline-long-name']('/ring/linked'),
  '19-no-cameras-no-drive': async () => {
    const house = await linked();
    house.ctx.fake.setDevices(customer.accountId, []);
    await house.ctx.maintain();
    return { ...house, path: '/clips' };
  },
  // From first opening the app to a paid camera.
  '20-landing': async () => ({ ...(await linked()), cookie: '', path: '/' }),
  '21-signed-out': async () => ({ ...(await linked()), cookie: '', path: '/settings' }),
  '22-sign-in': async () => ({ ...(await linked()), cookie: '', path: '/auth/sign-in' }),
  '23-how-it-works': async () => ({ ...(await linked()), cookie: '', path: '/how-it-works' }),
  '24-link-expired': async () => ({ ...(await linked()), cookie: '', path: '/ring/link' }),
  '25-linked-no-plan': async () => ({ ...(await linked({ plan: false })), path: '/ring/linked' }),
  '26-linked-plan-ended': async () => {
    planEnds = at('15', '09:00:00');
    const house = await firstDays();
    now = planEnds + 60 * MINUTE;
    house.ctx.fake.setSubscriptions(customer.accountId, []);
    return { ...house, path: '/ring/linked' };
  },
  '27-clips-no-plan': async () => ({ ...(await connected({ plan: false })), path: '/clips' }),
  '28-settings-no-plan': async () => ({ ...(await connected({ plan: false })), path: '/settings' }),
  '29-setup-new': async () => ({ ...(await linked()), path: '/onboarding' }),
  '30-setup-no-plan': async () => ({ ...(await linked({ plan: false })), path: '/onboarding' }),
  '31-setup-waiting': async () => ({ ...(await connected()), path: '/onboarding' }),
  '32-setup-done': async () => ({ ...(await firstDays()), path: '/onboarding' }),
  '33-how-signed-in': async () => ({ ...(await firstDays()), path: '/how-it-works' }),
  '34-ready': async () => ({ ...(await connected()), path: '/ring/linked' }),
  '35-setup-ring-signed-out': async () => {
    const house = await firstDays();
    house.ctx.fake.revokeAccessTokens();
    house.ctx.fake.revokeRefreshTokens();
    await house.event('front', at('03', '11:15:20'), 30, 'motion', 'human');
    await house.work();
    return { ...house, path: '/onboarding' };
  },
  '36-checked-no-plan': async () => ({ ...(await linked({ plan: false })), path: '/ring/linked?checked=1' }),
  '37-checked-paid': async () => {
    const house = await linked({ plan: false });
    house.ctx.fake.setSubscriptions(customer.accountId, [{ devices: CAMERAS.map(({ id }) => id), expiresAt: planEnds }]);
    return { ...house, path: '/ring/linked?checked=1' };
  },
  '38-checked-no-answer': async () => {
    const house = await linked({ plan: false });
    // One refusal for each screen size, and spares.
    house.ctx.fake.failNext('GET /v1/accounts/me/subscriptions', ...Array(9).fill(403));
    return { ...house, path: '/ring/linked?checked=1' };
  },
  '39-settings-ring-signed-out': async () => {
    planEnds = at('15', '09:00:00');
    const house = await firstDays();
    now = planEnds + 60 * MINUTE;
    house.ctx.fake.revokeAccessTokens();
    house.ctx.fake.revokeRefreshTokens();
    const conn = await house.ctx.stores.connections.get(customer.accountId);
    await house.ctx.stores.connections.replace({ ...conn, status: 'needs_relink', version: conn.version + 1 }, conn.version);
    return { ...house, path: '/settings' };
  },
  '40-resubscribed': async () => {
    planEnds = at('15', '09:00:00');
    const house = await firstDays();
    now = planEnds + 60 * MINUTE;
    house.ctx.fake.setSubscriptions(customer.accountId, []);
    await house.ctx.maintain();
    house.ctx.fake.setSubscriptions(customer.accountId, [{ devices: CAMERAS.map(({ id }) => id), expiresAt: planEnds + 31 * 24 * 60 * MINUTE }]);
    return { ...house, path: '/ring/linked?checked=1' };
  },
  // Ring did not answer: the plan stays unknown on every page.
  '42-no-answer-cameras': () => unanswered('/ring/linked?checked=1'),
  '43-no-answer-clips': () => unanswered('/clips'),
  '44-no-answer-settings': () => unanswered('/settings'),
  '45-no-answer-setup': () => unanswered('/onboarding'),
  // Every camera is encrypted: that comes before anything about paying.
  '46-encrypted-cameras': () => encrypted('/ring/linked'),
  '47-encrypted-clips': () => encrypted('/clips'),
  '48-encrypted-settings': () => encrypted('/settings'),
  '49-encrypted-setup': () => encrypted('/onboarding'),
  '50-two-accounts-no-plan': async () => {
    const house = await linked({ plan: false });
    const second = { accountId: 'ava1.ring.account.second', email: customer.email };
    await link(house.ctx, second, 'code-2');
    house.ctx.fake.setDevices(second.accountId, [{ id: 'barn', name: 'Barn' }, { id: 'gate', name: 'Gate' }]);
    await house.ctx.maintain();
    return { ...house, path: '/ring/linked' };
  },
  // One of two Ring accounts is paid. What is true for it says nothing about the other.
  '52-one-of-two-settings': () => twoAccounts('/settings'),
  '53-one-of-two-clips': () => twoAccounts('/clips'),
  '54-one-of-two-setup': () => twoAccounts('/onboarding'),
  '55-one-of-two-cameras': () => twoAccounts('/ring/linked'),
  '56-same-names': () => twoAccounts('/settings', CAMERAS.map(({ name }) => name)),
  '60-long-name-two-settings': () => twoAccounts('/settings', LONG),
  '60-long-name-two-clips': () => twoAccounts('/clips', LONG),
  '60-long-name-two-setup': () => twoAccounts('/onboarding', LONG),
  '60-long-name-two-cameras': () => twoAccounts('/ring/linked', LONG),
  // Google Drive breaks for the paid account, with a clip waiting. Ring is silent about the other plan.
  '61-full-and-silent-clips': () => brokenDrive('/clips', 'full'),
  '62-full-and-silent-setup': () => brokenDrive('/onboarding', 'full'),
  '63-drive-out-and-silent-clips': () => brokenDrive('/clips'),
  '64-drive-out-and-silent-setup': () => brokenDrive('/onboarding'),
  // Paid, but every camera is encrypted.
  '57-paid-encrypted-setup': () => paidEncrypted('/onboarding'),
  '58-paid-encrypted-cameras': () => paidEncrypted('/ring/linked?checked=1'),
  '59-paid-encrypted-settings': () => paidEncrypted('/settings'),
  // A camera added after the plan began.
  '65-added-clips': () => addedCameras('/clips'),
  '66-added-two-clips': () => addedCameras('/clips', ['Garage', 'Porch']),
  '67-added-long-name-clips': () => addedCameras('/clips', LONG.slice(0, 1)),
  '68-added-cameras': () => addedCameras('/ring/linked'),
  '69-email-added': async () => email(renderCameraNotSavedEmail({ ...letter, cameras: ['Garage'], addUrl: `${ORIGIN}/ring/linked` })),
  '70-email-added-two': async () => email(renderCameraNotSavedEmail({ ...letter, cameras: ['Garage', 'Porch'], addUrl: `${ORIGIN}/ring/linked` })),
  '71-email-added-long-name': async () => email(renderCameraNotSavedEmail({ ...letter, cameras: LONG.slice(0, 1), addUrl: `${ORIGIN}/ring/linked` })),
  // The first-clip email. The template is real; the values are samples.
  '41-email-first-clip': async () =>
    email(renderFirstClipSavedEmail({ ...letter, camera: 'Front Door', timeText: 'Dec 1, 2026, 9:12 AM', openUrl: `${ORIGIN}/clips` })),
  // Two cameras went offline on one night and came back on different days.
  '51-email-monthly-offline': async () => {
    const gap = (deviceId, startedAt, endedAt) => ({ accountId: customer.accountId, deviceId, startedAt, startExact: true, endedAt, endExact: true });
    const november = (day, time) => RealDate.parse(`2026-11-${day}T${time}:00-05:00`);
    const notes = offlineNotes([
      gap('Front Door', november('03', '10:00'), november('03', '11:00')),
      gap('Garage', november('09', '21:00'), november('10', '08:00')),
      gap('Front Door', november('09', '22:00'), november('11', '08:00')),
    ], { from: RealDate.parse('2026-11-01T00:00:00-04:00'), before: at('01', '00:00:00') }, 'America/New_York', (id) => id);
    return email(renderMonthlyDigestEmail({
      ...letter, notes, monthLabel: 'November 2026', monthCount: 42, totalSaved: 118, past180Days: 0, activeCameras: 2, failedCount: 0, pc: false,
      cameraCounts: [{ camera: 'Front Door', clips: 27 }, { camera: 'Garage', clips: 15 }],
      openUrl: `${ORIGIN}/clips`, failedUrl: `${ORIGIN}/clips?show=failed`,
    }));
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

/** Runs in the page: width, contrast and finger size. `innerWidth` grows with a page that is too wide, so the set width counts. */
const measure = (width) => `(async () => {
  await document.fonts.ready;
  const faults = [];
  if (document.documentElement.scrollWidth > ${width}) faults.push('wider than the screen');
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
    if (box.right > ${width} + 0.5 || box.left < -0.5) faults.push('"' + text.slice(0, 40) + '" leaves the screen');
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
    planEnds = at('31', '09:00:00');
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
      for (const fault of await evaluate(measure(width))) problems.push(`${name}-${size}: ${fault}`);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-${size}.png`), data, 'base64');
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
