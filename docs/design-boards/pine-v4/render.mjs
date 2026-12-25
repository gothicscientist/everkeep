// Turns html/ into png/ with one headless Chrome, and reports text that is cut off.
// Set CHROME to the browser path if it is not in the default Windows location.
import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const PHONE = [390, 844, 3];
const FRAME = [1024, 1024, 1];
const SMALL = [640, 360, 1];
const JOBS = {
  'app-icon': FRAME, 'logo-options': [1920, 940, 1.5], 'brand-sheet': [1920, 1360, 1],
  'clips-desktop': [1440, 900, 2], 'incident-desktop': [1440, 900, 2],
  'clips-phone': PHONE, 'incident-phone': PHONE,
  'first-run-1-linked': PHONE, 'first-run-2-encryption': PHONE, 'first-run-3-destination': PHONE, 'first-run-4-first-clip': PHONE, plan: PHONE,
  'first-run-sheet': [2206, 990, 1],
  'listing-1-own-your-footage': FRAME, 'listing-2-saves-itself': FRAME, 'listing-3-outlives-180-days': FRAME, 'listing-4-whole-case': FRAME, 'listing-5-price': FRAME,
  'listing-sheet': [5392, 1136, 0.5], 'listing-thumbnails': [951, 219, 1], 'motion-sheet': [2060, 2420, 1],
  'scene-parcel': SMALL, 'scene-porch': SMALL, 'scene-car': SMALL, 'scene-patio': SMALL, 'scene-lawn': SMALL,
};
const CHECK = `(() => { const bad = []; const w = innerWidth, h = innerHeight;
  for (const el of document.querySelectorAll('h1,h2,p,b,li,span')) { if (el.closest('[data-scroll]')) continue; const r = el.getBoundingClientRect();
    if (el.textContent.trim() && r.width && (r.right > w + 1 || r.bottom > h + 1 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline')) bad.push(el.textContent.trim().slice(0, 50)); }
  for (const ph of document.querySelectorAll('.ph:not(.stage),.fr,.main')) if (!ph.querySelector('[data-scroll]') && !ph.closest('[data-scroll]') && ph.scrollHeight > ph.clientHeight + 1) bad.push('overflow ' + ph.className + ' ' + (ph.scrollHeight - ph.clientHeight) + 'px');
  return document.fonts.ready.then(() => Promise.all([...document.querySelectorAll('image')].map((i) => { const m = new Image(); m.src = i.href.baseVal; return m.decode(); }))).then(() => bad); })()`;

/** Shoots `jobs` ({ name: [width, height, scale] }) from `here`/html into `here`/png. Returns the number of cut-off texts. */
export async function render(here, jobs, only = []) {
  for (const folder of ['png', 'assets/small']) mkdirSync(join(here, folder), { recursive: true });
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
    const small = name.startsWith('scene-');
    const { data } = await call('Page.captureScreenshot', small ? { format: 'jpeg', quality: 80 } : { format: 'png' });
    const png = globalThis.Buffer.from(data, 'base64');
    writeFileSync(join(here, small ? `assets/small/${name.slice(6)}.jpg` : `png/${name}.png`), png);
    if (name.endsWith('-page')) {
      const pdf = await call('Page.printToPDF', { paperWidth: 8.5, paperHeight: 11, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, printBackground: true });
      const bytes = globalThis.Buffer.from(pdf.data, 'base64');
      writeFileSync(join(here, `${name.slice(0, -5)}.pdf`), bytes);
      const pages = bytes.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
      log(`${name.slice(0, -5)}.pdf: ${pages} page(s)`);
      if (pages !== 1) result.value.push(`${pages} pages`);
    }
    socket.close();
    await globalThis.fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
    log(`${name}: ${(png.length / 1e6).toFixed(2)} MB${result.value?.length ? `  CUT OFF: ${result.value.join(' | ')}` : ''}`);
    return result.value?.length ?? 0;
  }

  let problems = 0;
  // One tab at a time: Chrome does not paint tabs in the background.
  try {
    for (const [name, size] of Object.entries(jobs).filter(([key]) => !only.length || only.some((part) => key.includes(part)))) problems += await shoot(name, size);
  } finally {
    chrome.kill();
  }
  return problems;
}

if (import.meta.filename === realpathSync(argv[1])) exit((await render(import.meta.dirname, JOBS, argv.slice(2))) ? 1 : 0);
