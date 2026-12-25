// Checks motion-preview.html in headless Chrome: nothing moves with "reduce motion" on, and success waits for the app.
// Run: node motion.mjs && node check-motion.mjs. Set CHROME to the browser path if it is not in the default Windows location.
import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const profile = mkdtempSync(join(tmpdir(), 'everkeep-motion-'));
const chrome = spawn(env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port] = readFileSync(portFile, 'utf8').split('\n');
const [target] = (await (await globalThis.fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener('open', done));
let id = 0;
const waiting = new Map();
socket.addEventListener('message', ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m.result); });
const call = (method, params = {}) => new Promise((done) => { waiting.set(++id, done); socket.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value; };

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : `: ${detail}`}`); };
const open = async (reduce) => {
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 2400, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: `file:///${join(import.meta.dirname, 'motion-preview.html').replaceAll('\\', '/')}` });
  await sleep(700);
};
// Most animations and transitions seen at once while every moment replays.
const BUSIEST = `(async () => { document.querySelectorAll('.again, [data-play]').forEach((b) => b.click()); let most = 0; for (let i = 0; i < 60; i++) { most = Math.max(most, document.getAnimations().length); await new Promise((r) => setTimeout(r, 50)); } return most; })()`;
// A real pointer on each touchable thing: hover, then press. Reports the largest movement and any running transition.
const touch = async () => {
  const spots = await run(`[...document.querySelectorAll('.touch .clip.tap, .touch .btn')].map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })`);
  const state = (i) => run(`(() => { const e = document.querySelectorAll('.touch .clip.tap, .touch .btn')[${i}]; return [e, ...e.querySelectorAll('.play, :scope > span')].map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }).concat([[document.getAnimations().length]]); })()`);
  let moved = 0; let running = 0;
  for (const [i, [x, y]] of spots.entries()) {
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(350);
    const before = await state(i);
    const compare = async () => { const now = await state(i); running = Math.max(running, now.at(-1)[0]); now.slice(0, -1).forEach((box, b) => box.forEach((v, k) => { moved = Math.max(moved, Math.abs(v - before[b][k])); })); };
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(40); await compare(); await sleep(350); await compare();
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await sleep(40); await compare();
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  return { things: spots.length, moved: Math.round(moved * 100) / 100, running };
};
try {
  await call('Page.enable');
  await open(true);
  check('reduce: animations and transitions while every moment plays', await run(BUSIEST) === 0);
  let t = await touch();
  check('reduce: hover and press', t.things === 6 && t.moved === 0 && t.running === 0, JSON.stringify(t));
  check('reduce: finished pictures still arrive', await run(`(() => { const o = (s) => getComputedStyle(document.querySelector(s)).opacity; return o('.m-case .done') === '1' && o('.m-case .ask') === '0' && o('.m-first h1') === '1' && o('.m-case .copy') === '0'; })()`));
  await run(`document.querySelector('#calm').click()`);
  await open(false);
  const busiest = await run(BUSIEST);
  check('normal: the same test does see motion', busiest > 5, busiest);
  t = await touch();
  check('normal: hover and press do move', t.moved > 3 && t.running > 0, JSON.stringify(t));
  await run(`document.querySelector('#calm').click()`);
  check('"Less motion" switch: same as the system setting', await run(BUSIEST) === 0);
  // The style sheet alone, without the demo script's timers.
  await open(false);
  const alone = await run(`(async () => { document.querySelectorAll('.stage').forEach((s) => { const c = s.cloneNode(true); c.classList.remove('go', 'is-live'); delete c.dataset.state; c.style.removeProperty('--progress'); s.replaceWith(c); });
    const $ = (s) => document.querySelector(s); const o = (s) => Number(getComputedStyle($(s)).opacity); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const out = {};
    await wait(600); out.dark = o('.m-live .glow') === 0 && $('.m-live').getAnimations({ subtree: true }).length === 0;
    $('.m-case').dataset.state = 'packing'; $('.m-live').dataset.state = 'copying'; await wait(4000);
    out.packing = o('.m-case .done') === 0 && new DOMMatrix(getComputedStyle($('.m-case .folder-tick')).transform).a === 0 && new DOMMatrix(getComputedStyle($('.m-case .bar')).transform).a === 0;
    out.copying = o('.m-live .states > :nth-child(3)') === 0;
    $('.m-case').dataset.state = 'done'; $('.m-live').dataset.state = 'saved'; await wait(1500);
    out.done = o('.m-case .done') === 1 && o('.m-live .states > :nth-child(3)') === 1; return out; })()`);
  check('style sheet alone: no glow until .is-live', alone.dark);
  check('style sheet alone: 4 s of packing never shows "Downloaded", its check or a filled bar', alone.packing);
  check('style sheet alone: 4 s of copying never shows "saved"', alone.copying);
  check('style sheet alone: success shows once the app says so', alone.done);
} finally {
  chrome.kill();
}
exit(failed ? 1 : 0);
