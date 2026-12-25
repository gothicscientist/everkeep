// Photographs and checks the 7-day chart on Activity and the privacy page in the REAL Everkeep app.
// Ring and Google are the in-process fakes from test/helpers, so the customer is sample data.
// Run: node capture.mjs <app checkout with node_modules> <folder for the pictures>

import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder>');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
mkdirSync(out, { recursive: true });

const { createServer: createVite } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')));
const vite = await createVite({
  root: app, configFile: false, logLevel: 'error', appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
});
const { setup, link } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { loadCompanyDetails } = await vite.ssrLoadModule('/src/config.ts');
const { company } = loadCompanyDetails({
  COMPANY_LEGAL_NAME: 'Sample Company LLC', COMPANY_POSTAL_ADDRESS: '1 Sample St, Dover, DE 19901', COMPANY_STATE: 'Delaware',
  COMPANY_SINCE_YEAR: '2026', CONTACT_EMAIL_DOMAIN: 'example.com', PAGES_EFFECTIVE_DATE: '2027-01-31',
});

/** A customer with these clips on each of the past seven days, today last. */
async function newCustomer(days) {
  const ctx = setup({ company });
  const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
  ctx.fake.setDevices(customer.accountId, [{ id: 'front', name: 'Front Door' }]);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  await ctx.maintain();
  // A few clips for the list below the chart.
  for (const [id, kind, more] of [['c1', 'motion', { status: 'saved' }], ['c2', 'ding', { status: 'saved' }], ['c3', 'motion', { status: 'saved' }]]) {
    const eventTime = Date.now() + 1000;
    await ctx.stores.clips.add({ id, accountId: customer.accountId, deviceId: 'front', kind, eventTime, createdAt: eventTime, attempts: 1, ...more });
  }
  // The counts are given, so the chart can be busy without thousands of sample clips.
  let day = 0;
  ctx.stores.archive.tally = async () => {
    const [saved, missed = 0] = days[day++ % 7];
    return { saved, missed };
  };
  const server = createServer((req, res) => {
    req.headers.cookie = cookie;
    ctx.app(req, res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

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
const problems = [];
let where = '';
socket.addEventListener('message', ({ data }) => {
  const { id, result, method, params } = JSON.parse(data);
  waiting.get(id)?.(result);
  if (method === 'Log.entryAdded') problems.push(`${where}: browser message: ${params.entry.text}`);
  if (method === 'Runtime.exceptionThrown') problems.push(`${where}: script error: ${params.exceptionDetails.text}`);
});
const call = (method, params = {}) => new Promise((done) => {
  waiting.set((serial += 1), done);
  socket.send(JSON.stringify({ id: serial, method, params }));
});
const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
const picture = async (name, clip) => {
  const { data } = await call('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale: 1 }, captureBeyondViewport: true }) });
  writeFileSync(join(out, `${name}.png`), data, 'base64');
};

/** Every number stays in its own column, and the last bar stays inside the card. */
const chartFaults = `(async () => {
  await document.fonts.ready;
  const found = [];
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page is wider than the screen');
  const card = document.querySelector('.bars').closest('.panel');
  const inner = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
  const widthOf = (el) => { const range = document.createRange(); range.selectNodeContents(el.firstChild ?? el); return range.getBoundingClientRect(); };
  let last = -Infinity;
  const grounds = new Set();
  for (const column of document.querySelectorAll('.bar-col')) {
    const box = column.getBoundingClientRect();
    if (box.right > inner + 0.5) found.push('a bar passes the inner edge of the card by ' + (box.right - inner).toFixed(1) + ' px');
    grounds.add(Math.round(column.querySelector('.bar-fill').getBoundingClientRect().bottom));
    const sr = column.querySelector('.sr-only')?.textContent?.trim() ?? '';
    if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun): [\\d,]+ saved(, [\\d,]+ not saved)?$/.test(sr)) found.push('bad screen-reader label: ' + sr);
    const visuals = [...column.children].filter((child) => !child.classList.contains('sr-only'));
    if (visuals.some((child) => child.getAttribute('aria-hidden') !== 'true')) found.push('visual bar child is not aria-hidden');
    const words = widthOf(visuals[0]);
    if (words.left < last + 2) found.push(sr + ' touches the number before it');
    last = words.right;
    const missed = column.querySelector('.bar-miss');
    if (missed?.firstChild && widthOf(missed).width > missed.getBoundingClientRect().width) found.push(missed.textContent + ' is wider than its mark');
  }
  if (grounds.size !== 1) found.push('the bars do not stand on one line');
  return found;
})()`;

const WEEKS = {
  usual: [[14], [22], [18, 12], [31], [9], [27, 3], [16]],
  busy: [[1240], [1388], [2904, 1012], [1175], [1466], [1052, 48], [1999]],
  good: [[14], [22], [18], [31], [9], [27], [16]],
};
try {
  for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable']) await call(method);
  for (const [width, height] of [[320, 568], [360, 740], [390, 844], [768, 1024], [1280, 800]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: width < 700 });
    for (const [week, days] of Object.entries(WEEKS)) {
      where = `${width} px, ${week} week`;
      const house = await newCustomer(days);
      await call('Page.navigate', { url: `${house.url}/activity` });
      await sleep(400);
      for (const fault of await evaluate(chartFaults)) problems.push(`${where}: ${fault}`);
      const key = await evaluate(`document.querySelector('.bar-key')?.innerText ?? ''`);
      if (/not saved/.test(key) !== (week !== 'good')) problems.push(`${where}: the number not saved is wrong: ${key}`);
      if ([320, 390, 1280].includes(width) && week !== 'good') await picture(`activity-${week}-${width}`);
      house.close();
    }
    where = `${width} px, privacy`;
    const house = await newCustomer(WEEKS.good);
    await call('Page.navigate', { url: `${house.url}/privacy` });
    await sleep(400);
    const { wide, tallest, box } = await evaluate(`(async () => {
      await document.fonts.ready;
      const part = [...document.querySelectorAll('.doc section')].find((section) => section.innerText.startsWith('2.'));
      const items = [...part.querySelectorAll('ul > li')].map((item) => item.getBoundingClientRect().height);
      const { x, y, width, height } = part.getBoundingClientRect();
      return { wide: document.documentElement.scrollWidth > innerWidth, tallest: Math.max(...items), box: { x: 0, y: y + scrollY - 16, width: innerWidth, height: Math.min(height + 32, 3000) } };
    })()`);
    if (wide) problems.push(`${where}: the page is wider than the screen`);
    if (tallest > 260) problems.push(`${where}: a section 2 item is ${Math.round(tallest)} px high`);
    log(`${where}: the tallest section 2 item is ${Math.round(tallest)} px`);
    if ([320, 390, 1280].includes(width)) await picture(`privacy-${width}`, box);
    house.close();
  }
  for (const problem of problems) log(`PROBLEM: ${problem}`);
  if (!problems.length) log('No problems found');
} finally {
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
