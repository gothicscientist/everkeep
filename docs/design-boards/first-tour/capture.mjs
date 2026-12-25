// Photographs and checks the first-visit tour in the REAL Everkeep app, at phone and desktop width.
// Ring and Google are the in-process fakes from test/helpers, so the customer is sample data.
// Run: node capture.mjs <app checkout with node_modules> <folder for the pictures>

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

if (!argv[3]) throw new Error('Usage: node capture.mjs <app checkout> <output folder>');
const app = resolve(argv[2]);
const out = resolve(argv[3]);
mkdirSync(out, { recursive: true });

const require = createRequire(join(app, 'package.json'));
const { createServer: createVite } = await import(pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js')));
require('supertest');
const vite = await createVite({
  root: app, configFile: false, logLevel: 'error', appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
});
const { setup, link, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');

/** A customer who has just linked Ring, on a real local server. */
async function newCustomer() {
  const ctx = setup();
  const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
  ctx.fake.setDevices(customer.accountId, [{ id: 'front', name: 'Front Door' }, { id: 'drive', name: 'Driveway' }]);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  await ctx.maintain();
  const server = createServer((req, res) => {
    req.headers.cookie = cookie;
    // The app expects its public address; here the browser is on a local one.
    if (req.headers.origin === `http://${req.headers.host}`) req.headers.origin = ORIGIN;
    ctx.app(req, res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    seen: async () => (await ctx.stores.users.findByEmail(customer.email)).tourSeen,
    close: () => server.close(),
  };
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
const check = (ok, words) => ok || problems.push(`${where}: ${words}`);
socket.addEventListener('message', ({ data }) => {
  const { id, result, method, params } = JSON.parse(data);
  waiting.get(id)?.(result);
  // Blocked styles, scripts and failed requests all end up here.
  if (method === 'Log.entryAdded') check(false, `browser message: ${params.entry.text}`);
  if (method === 'Runtime.exceptionThrown') check(false, `script error: ${params.exceptionDetails.text}`);
});
const call = (method, params = {}) => new Promise((done) => {
  waiting.set((serial += 1), done);
  socket.send(JSON.stringify({ id: serial, method, params }));
});
const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value;
const go = async (url) => {
  await call('Page.navigate', { url });
  await sleep(500);
};
const resize = (width, height) =>
  call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: width < 700 });
const motion = (value) => call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
const key = async (name, code) => {
  for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code });
  await sleep(100);
};
const press = async (part) => {
  // A real press also moves the focus to the button.
  await evaluate(`{ const button = document.querySelector('${part}'); button.focus(); button.click(); }`);
  await sleep(100);
};
const isOpen = () => evaluate(`document.querySelector('[data-tour]')?.open ?? false`);
const running = () => evaluate(`document.querySelector('[data-tour]').getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length`);

/** What is wrong with the step on the screen, as a list of words. */
const faults = () => evaluate(`(() => {
  const found = [];
  const tour = document.querySelector('[data-tour]');
  const box = tour.getBoundingClientRect();
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page is wider than the screen');
  if (tour.scrollWidth > tour.clientWidth) found.push('the tour scrolls sideways');
  if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) found.push('the tour leaves the screen');
  const step = tour.querySelector('[data-tour-step]:not([hidden])');
  const foot = tour.querySelector('.tour-foot').getBoundingClientRect();
  if (step.querySelector('p').getBoundingClientRect().bottom > foot.top + 1) found.push('words run into the buttons');
  const picture = step.querySelector('.tour-picture').getBoundingClientRect();
  const top = tour.querySelector('.tour-top').getBoundingClientRect();
  if (picture.top < top.top || picture.bottom > top.bottom || picture.left < box.left || picture.right > box.right) found.push('the picture leaves its place');
  // The tree is part of the brand: the picture may touch its edge, not cover it. Hidden, it has no width.
  const tree = tour.querySelector('.land svg:last-child g').getBoundingClientRect();
  if (tree.width && picture.right > tree.left + tree.width * 0.2) found.push('the picture covers the tree');
  for (const button of tour.querySelectorAll('button')) {
    if (getComputedStyle(button).visibility === 'hidden') continue;
    const { width, height } = button.getBoundingClientRect();
    if (width < 44 || height < 44) found.push(button.textContent + ' is ' + Math.round(width) + ' by ' + Math.round(height) + ' px');
  }
  if (document.activeElement !== step.querySelector('h2')) found.push('focus is not on the title');
  return found;
})()`);

try {
  for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable']) await call(method);
  await motion('reduce');

  // Every step at every size. Phone and desktop are photographed.
  for (const [width, height, name] of [[390, 844, 'phone'], [1280, 800, 'desktop'], [375, 667], [360, 740], [320, 568], [844, 390], [640, 400]]) {
    where = `${width} by ${height}`;
    const house = await newCustomer();
    await resize(width, height);
    await go(`${house.url}/ring/linked`);
    check(await isOpen(), 'the tour did not open by itself');
    check(await house.seen(), 'the server does not know that it opened');
    for (const step of [1, 2, 3]) {
      where = `${width} by ${height}, step ${step}`;
      for (const fault of await faults()) check(false, fault);
      check((await running()) === 0, 'something moves with reduced motion');
      if (name) {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(out, `0${step}-${name}.png`), data, 'base64');
      }
      await press('[data-tour-next]');
    }
    check(!(await isOpen()), 'the last button does not close the tour');
    check((await evaluate(`document.activeElement.matches('.panel.todo h2')`)) === true, 'focus does not go to the first open setup step');
    await go(`${house.url}/ring/linked`);
    check(!(await isOpen()), 'the tour opened a second time');
    house.close();
    log(`checked ${width} by ${height}`);
  }

  // Skip, the Escape key, the keyboard, and the way back from Help.
  await resize(390, 844);
  for (const [how, close] of [['Skip', () => press('[data-tour-skip]')], ['Escape', () => key('Escape', 27)]]) {
    where = how;
    const house = await newCustomer();
    await go(`${house.url}/ring/linked`);
    check(await isOpen(), 'the tour did not open');
    await close();
    check(!(await isOpen()), 'does not close the tour');
    await go(`${house.url}/help`);
    check(!(await isOpen()), 'Help opens the tour by itself');
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    if (how === 'Skip') writeFileSync(join(out, '04-help-phone.png'), data, 'base64');
    await press('[data-tour-open]');
    check(await isOpen(), 'Help does not open the tour');
    await close();
    check((await evaluate(`document.activeElement.matches('[data-tour-open]')`)) === true, 'focus does not go back to the Help button');
    house.close();
  }

  where = 'motion allowed';
  await motion('no-preference');
  const house = await newCustomer();
  await go(`${house.url}/help`);
  await evaluate(`document.querySelector('[data-tour-open]').click()`);
  check((await running()) > 0, 'the picture does not move in');
  await sleep(700);
  check((await running()) === 0, 'the movement does not end');
  house.close();

  for (const problem of problems) log(`PROBLEM: ${problem}`);
  if (!problems.length) log('No problems found');
} finally {
  chrome.kill();
  await vite.close();
}
exit(problems.length ? 1 : 0);
