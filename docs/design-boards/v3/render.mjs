// Turns html/ into png/ with one headless Chrome, and reports text that is cut off.
// Set CHROME to the browser path if it is not in the default Windows location.
import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const PHONE = [390, 844, 3];
const VIDEO = [1920, 1080, 1];
const JOBS = {
  'settings-desktop': [1440, 900, 2], 'activity-desktop': [1440, 900, 2],
  'settings-phone': PHONE, 'alerts-phone': PHONE, 'activity-phone': PHONE, 'help-phone': PHONE, 'how-it-works': PHONE,
  'state-no-clips-yet': PHONE, 'state-pc-off': PHONE, 'state-drive-disconnected': PHONE,
  'state-encrypted-camera': PHONE, 'state-quiet-camera': PHONE, 'state-link-failed': PHONE,
  'plan-paid-through': PHONE, 'plan-ended': PHONE, 'delete-account': PHONE, 'delete-done': PHONE,
  'sheet-everyday': [2254, 1000, 1], 'sheet-problems': [2692, 1000, 1], 'sheet-plan-and-account': [1816, 1000, 1],
  'app-icon': [1024, 1024, 1], 'cover-image': [1024, 1024, 1], 'store-size-check': [1600, 1000, 2],
  'video-1-own': VIDEO, 'video-2-saves': VIDEO, 'video-3-mp4': VIDEO, 'video-4-no-expiry': VIDEO,
  'video-5-incident': VIDEO, 'video-6-price': VIDEO, 'video-7-close': VIDEO,
  'video-storyboard': [2400, 1270, 1],
};
const CHECK = `(() => { const bad = []; const w = innerWidth, h = innerHeight;
  for (const el of document.querySelectorAll('h1,h2,h3,p,b,li,dd,span')) { const r = el.getBoundingClientRect();
    if (el.textContent.trim() && r.width && (r.right > w + 1 || r.bottom > h + 1 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline')) bad.push(el.textContent.trim().slice(0, 50)); }
  for (const ph of document.querySelectorAll('.ph,.fr,.wide,.sb,.say,.show,.check,.board,.mini')) if (ph.scrollHeight > ph.clientHeight + 1) bad.push('overflow ' + ph.className + ' ' + (ph.scrollHeight - ph.clientHeight) + 'px');
  return document.fonts.ready.then(() => Promise.all([...document.querySelectorAll('image,img')].map((i) => { const m = new Image(); m.src = i.src ?? i.href.baseVal; return m.decode(); }))).then(() => bad); })()`;

const here = import.meta.dirname;
mkdirSync(join(here, 'png'), { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'everkeep-render-'));
const chrome = spawn(env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port] = readFileSync(portFile, 'utf8').split('\n');

async function shoot(name, [width, height, scale]) {
  const target = await (await globalThis.fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done));
  let id = 0;
  const waiting = new Map();
  const events = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)(message.result);
    else events.get(message.method)?.();
  });
  const call = (method, params = {}) => new Promise((done, fail) => {
    waiting.set(++id, done);
    socket.send(JSON.stringify({ id, method, params }));
    sleep(15000, undefined, { ref: false }).then(() => fail(new Error(`${name}: ${method} took over 15 s`)));
  });
  await call('Page.enable');
  await call('Page.bringToFront');
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  const loaded = new Promise((done) => events.set('Page.loadEventFired', done));
  await call('Page.navigate', { url: `file:///${join(here, 'html', `${name}.html`).replaceAll('\\', '/')}` });
  await loaded;
  const { result } = await call('Runtime.evaluate', { expression: CHECK, awaitPromise: true, returnByValue: true });
  const { data } = await call('Page.captureScreenshot', { format: 'png' });
  const png = globalThis.Buffer.from(data, 'base64');
  writeFileSync(join(here, 'png', `${name}.png`), png);
  socket.close();
  await globalThis.fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
  log(`${name}: ${(png.length / 1e6).toFixed(2)} MB${result.value?.length ? `  CUT OFF: ${result.value.join(' | ')}` : ''}`);
  return result.value?.length ?? 0;
}

const only = argv.slice(2);
const jobs = Object.entries(JOBS).filter(([name]) => !only.length || only.some((part) => name.includes(part)));
let problems = 0;
// One tab at a time: Chrome does not paint tabs in the background.
try {
  for (const [name, size] of jobs) problems += await shoot(name, size);
} finally {
  chrome.kill();
}
exit(problems ? 1 : 0);
