// Deterministic verifier for Board 006:
// 1. All 7 store PNGs (5 listing frames, 2 swaps) are exact 1024x1024 and < 2 MB
// 2. Drive-only listing frames have zero PC/NAS/companion leakage, and no frame has impossible ages or code strings
// 3. CERTIFICATION_SUBMISSION_PACK.md portal blocks satisfy Ring char limits & Program Requirements §3 (zero "Ring"/"Amazon" in descriptions)
// 4. Zero banned claims across Board 006 docs
// 5. Headless Chrome strict-CSP + prefers-reduced-motion zero-leak + event-gated success check on motion-app.css
// The words inside app captures are pixels, so this script cannot read them. Look at every frame by eye.
// Run: node check.mjs
// After a change to a portal block: node check.mjs --write-counts, which also updates the count under each block

import { spawn } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argv, env, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const here = import.meta.dirname;
const docsDir = join(here, '..', '..');
let failed = 0;

const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : `: ${detail}`}`);
};

// 1. Store PNG dimensions (1024x1024) and size (< 2,000,000 bytes)
const STORE_FRAMES = [
  '1-plain-mp4', '2-saves-itself', '3-past-180-days', '4-whole-case', '5-price',
  'swap-1-pc-nas-plain-mp4', 'swap-2-pc-nas-saves',
];

for (const frame of STORE_FRAMES) {
  const file = join(here, 'png', `${frame}.png`);
  const bytes = readFileSync(file);
  const w = bytes.readUInt32BE(16);
  const h = bytes.readUInt32BE(20);
  const size = statSync(file).size;
  check(`png spec ${frame}`, w === 1024 && h === 1024 && size < 2_000_000, `${w}x${h}, ${(size / 1e6).toFixed(2)} MB`);
}

// 2. Drive-only compliance (zero PC/NAS/companion leakage in the listing frames)
const DRIVE_ONLY_FRAMES = STORE_FRAMES.filter((f) => !f.startsWith('swap-'));
for (const frame of DRIVE_ONLY_FRAMES) {
  const html = readFileSync(join(here, 'html', `${frame}.html`), 'utf8');
  const text = html.replace(/<[^>]+>/g, ' ');
  const leak = /\b(PC|NAS|companion|This PC)\b/i.test(text);
  check(`drive-only guard ${frame}`, !leak);
}

// 2b. Nothing a new customer could not see: no ages, old counts, code strings
const NOT_TRUE_AT_LAUNCH = /SHA-?256|\b[0-9a-f]{16,}\b|days old|11,418|3,026|2027-11|synced|still yours|still in drive|one-page|1-page/i;
for (const frame of STORE_FRAMES) {
  const text = readFileSync(join(here, 'html', `${frame}.html`), 'utf8').replace(/<[^>]+>/g, ' ');
  const hit = text.match(NOT_TRUE_AT_LAUNCH)?.[0];
  check(`believable and plain ${frame}`, hit === undefined, hit);
}

// 2d. Sample clip pictures have no Ring watermark, so the sheet must hold frame 2 back until they are replaced
const source = JSON.parse(readFileSync(join(here, 'captures', 'source.json'), 'utf8'));
const { pictures } = source;
check('frame 2 is held back while its pictures are samples', pictures === 'test cameras' || readFileSync(join(here, 'html', 'listing-sheet.html'), 'utf8').includes('Do not submit yet. Needs our own camera pictures'));

// 2c. Every frame shows one capture of the real app and nothing drawn that could pass for it (DEC-011).
// Frame 5 is the exception: the price alone, with no picture of the app
for (const frame of STORE_FRAMES) {
  const html = readFileSync(join(here, 'html', `${frame}.html`), 'utf8');
  const shown = [...html.matchAll(/<img src="\.\.\/captures\/([\w-]+\.png)"/g)].map(([, file]) => file);
  const words = html.replace(/<title>.*?<\/title>/, '').replace(/<h1.*?<\/h1>/s, '').replace(/<[^>]+>/g, ' ').trim();
  if (frame === '5-price') check(`only the price in ${frame}`, !html.includes('<img') && !html.includes('cutout'));
  else check(`real app capture in ${frame}`, shown.length === 1 && existsSync(join(here, 'captures', shown[0])), shown.join(', '));
  check(`no drawn words but the headline in ${frame}`, words === (frame === '5-price' ? 'per camera, per month' : ''), words);
}
const headlineOf = (frame) => (readFileSync(join(here, 'html', `${frame}.html`), 'utf8').match(/<h1[^>]*>(.*?)<\/h1>/)?.[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
check('"Plain MP4s. Yours to keep." leads', headlineOf('1-plain-mp4') === 'Plain MP4s. Yours to keep.');
check('price frame says $2.99', headlineOf('5-price') === '$2.99');

// 2e. No "Ring" in a headline, and both documents name the app commits that were photographed
for (const frame of STORE_FRAMES) {
  const headline = headlineOf(frame);
  check(`headline without "Ring" ${frame}`, headline !== '' && !/\b(ring|amazon)\b/i.test(headline), headline);
}
for (const file of ['CERTIFICATION_SUBMISSION_PACK.md', 'design-boards/006-conversion-and-certification-pack.md']) {
  const text = readFileSync(join(docsDir, file), 'utf8');
  check(`${file} names the photographed commit`, source.appCommits.every((commit) => text.includes(commit.slice(0, 7))), source.appCommits.map((commit) => commit.slice(0, 7)).join(', '));
}

// 3. Ring Developer Portal copy checks in CERTIFICATION_SUBMISSION_PACK.md
const certFile = join(docsDir, 'CERTIFICATION_SUBMISSION_PACK.md');
let certMd = readFileSync(certFile, 'utf8');
const extractBlock = (tag) => {
  const re = new RegExp(`\`\`\`portal:${tag}\\r?\\n([\\s\\S]*?)\\r?\\n\`\`\``);
  const match = certMd.match(re);
  return match ? match[1].trim() : null;
};

const blocks = [
  ['public-name', 1, 50, true],
  ['short-drive', 10, 125, true],
  ['short-pc', 10, 125, true],
  ['long-drive', 50, 500, true],
  ['long-pc', 50, 500, true],
  ['latest-release', 10, 300, false],
  ['features', 10, 400, false],
  ['requirements', 10, 500, false],
  ['developer-info', 10, 400, false],
  ['reviewer-create-account', 20, 4000, false],
  ['reviewer-linking', 20, 4000, false],
  ['reviewer-e2e', 20, 4000, false],
];

const countLine = (tag) => new RegExp(`(\`\`\`portal:${tag}\\r?\\n[^\`]*\\n\`\`\`\\r?\\n\\*\\()(.*?)(?= characters)`);
const realCount = (tag, max) => `${(extractBlock(tag)?.replaceAll('\r', '').length ?? 0).toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`;

if (argv.includes('--write-counts')) {
  for (const [tag, , max] of blocks) certMd = certMd.replace(countLine(tag), (_, before) => `${before}${realCount(tag, max)}`);
  writeFileSync(certFile, certMd);
}

for (const [tag, min, max, noRingBrand] of blocks) {
  const text = extractBlock(tag);
  const len = text?.replaceAll('\r', '').length ?? 0;
  check(`portal:${tag} length (${min}-${max})`, text !== null && len >= min && len <= max, `${len} chars`);
  if (noRingBrand && text !== null) {
    const hasBrand = /\b(ring|amazon)\b/i.test(text);
    check(`portal:${tag} Program Requirements §3 (no Ring/Amazon)`, !hasBrand);
  }
}

// Every block has "*(N / LIMIT characters" right under it, with the real count and limit.
for (const [tag, , max] of blocks) {
  const printed = certMd.match(countLine(tag))?.[2] ?? 'no count line';
  const real = realCount(tag, max);
  check(`printed count portal:${tag}`, printed === real, `${printed} printed, ${real} real`);
}

for (const tag of ['short-pc', 'long-pc', 'features', 'requirements', 'latest-release', 'reviewer-e2e']) {
  const copy = extractBlock(tag) ?? '';
  check(`portal:${tag} names each destination`, ['PC', 'NAS', 'Drive'].every((word) => copy.includes(word)));
}
check('active listing names both local descriptions', certMd.split('---')[0].includes('`short-pc` and `long-pc`'));
check('local saving is disclosed to reviewers', /pinned|exact official Node image/.test(extractBlock('reviewer-e2e') ?? ''));
const shortDrive = extractBlock('short-drive') ?? '';
const shortPc = extractBlock('short-pc') ?? '';
check('portal:short-drive is one sentence', (shortDrive.match(/[.!?]+/g) ?? []).length === 1);
check('portal:short-pc is one sentence', (shortPc.match(/[.!?]+/g) ?? []).length === 1);
check('portal:short-drive has zero PC/NAS mention', !/\b(PC|NAS|companion)\b/i.test(shortDrive));
check('portal:long-drive has zero PC/NAS mention', !/\b(PC|NAS|companion)\b/i.test(extractBlock('long-drive') ?? ''));

// 4. Banned claims check on customer-facing copy blocks & generated frames
const BANNED = /\b(court-ready|tamper-proof|evidence-grade|AI-powered|effortless|seamless|never lose a clip|24\/7|guaranteed)\b/i;
for (const tag of ['short-drive', 'short-pc', 'long-drive', 'long-pc', 'latest-release', 'features', 'requirements']) {
  check(`no banned claims in portal:${tag}`, !BANNED.test(extractBlock(tag) ?? ''));
  check(`plain words in portal:${tag}`, !NOT_TRUE_AT_LAUNCH.test(extractBlock(tag) ?? ''));
}
for (const frame of STORE_FRAMES) {
  const text = readFileSync(join(here, 'html', `${frame}.html`), 'utf8').replace(/<[^>]+>/g, ' ');
  check(`no banned claims in ${frame}`, !BANNED.test(text));
}

// 5. Strict CSP zero-inline-style check on motion-app-test.html & motion-app.css
const motionTestHtml = readFileSync(join(here, 'html', 'motion-app-test.html'), 'utf8');
check('motion-app-test.html has zero inline style attributes', !/\sstyle=/i.test(motionTestHtml));
check('motion-app-test.html has zero script tags', !/<script\b/i.test(motionTestHtml));

// 6. Headless Chrome verification of motion-app.css
const profile = mkdtempSync(join(tmpdir(), 'everkeep-motion-app-'));
const chrome = spawn(
  env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--allow-file-access-from-files', 'about:blank'],
  { stdio: 'ignore' },
);
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port] = readFileSync(portFile, 'utf8').split('\n');
const [target] = (await (await globalThis.fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener('open', done));
let id = 0;
const waiting = new Map();
const cspErrors = [];
socket.addEventListener('message', ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) waiting.get(m.id)?.(m.result);
  else if (m.method === 'Log.entryAdded' && m.params?.entry?.level === 'error') {
    cspErrors.push(m.params.entry.text);
  }
});
const call = (method, params = {}) => new Promise((done) => {
  waiting.set(++id, done);
  socket.send(JSON.stringify({ id, method, params }));
});
const run = async (expression) => {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description);
  return r.result.value;
};

const open = async (reduce) => {
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: `file:///${join(here, 'html', 'motion-app-test.html').replaceAll('\\', '/')}` });
  await sleep(500);
};

const pointerTest = async (selectors) => {
  let maxMove = 0;
  let maxRunning = 0;
  for (const sel of selectors) {
    const pt = await run(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    await sleep(120);
    const readBox = () => run(`(() => { const e = document.querySelector('${sel}'); const t = e.querySelector(':scope > span') ?? e; const r = t.getBoundingClientRect(); return [r.x, r.y, document.getAnimations().length]; })()`);
    const before = await readBox();
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt[0], y: pt[1] });
    await sleep(60);
    const hover = await readBox();
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
    await sleep(50);
    const press = await readBox();
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
    maxMove = Math.max(maxMove, Math.abs(hover[0] - before[0]), Math.abs(hover[1] - before[1]), Math.abs(press[0] - before[0]), Math.abs(press[1] - before[1]));
    maxRunning = Math.max(maxRunning, hover[2], press[2]);
  }
  return { maxMove: Math.round(maxMove * 100) / 100, maxRunning };
};

try {
  await call('Page.enable');
  await call('Log.enable');

  // A. Reduced-motion zero-leak verification
  await open(true);
  const reducedState = await run(`(async () => {
    const $ = (s) => document.querySelector(s);
    $('#hero').classList.add('is-live');
    $('#clip-saved').classList.add('is-just-saved');
    $('#pick-1').checked = true;
    $('#case-bar').dataset.exportState = 'ready';
    $('#export-ready').dataset.exportState = 'ready';
    let maxAnims = 0;
    for (let i = 0; i < 12; i++) {
      maxAnims = Math.max(maxAnims, document.getAnimations().length);
      await new Promise((r) => setTimeout(r, 40));
    }
    return {
      maxAnims,
      bulkDisplay: getComputedStyle($('#bulk')).display,
      readyOpacity: Number(getComputedStyle($('#export-ready')).opacity),
      badgeOpacity: Number(getComputedStyle($('#ready-badge')).opacity),
    };
  })()`);
  check('motion-app reduced-motion: 0 animations across all hooks', reducedState.maxAnims === 0, JSON.stringify(reducedState));
  check('motion-app reduced-motion: final states arrive immediately', reducedState.bulkDisplay === 'flex' && reducedState.readyOpacity === 1 && reducedState.badgeOpacity === 1);

  const reducedPointer = await pointerTest(['#btn-primary', '#clip-idle', '#seg-saved', '#seg-owner']);
  check('motion-app reduced-motion: 0px movement and 0 transitions on hover/press', reducedPointer.maxMove === 0 && reducedPointer.maxRunning === 0, JSON.stringify(reducedPointer));

  // B. Normal-motion event-gated verification (zero timer / zero fake success)
  await open(false);
  const idleCheck = await run(`(async () => {
    const $ = (s) => document.querySelector(s);
    await new Promise((r) => setTimeout(r, 2500));
    return {
      idleAnims: document.getAnimations().length,
      auroraOpacity: Number(getComputedStyle($('.motion-demo-aurora')).opacity),
      bulkDisplay: getComputedStyle($('#bulk')).display,
      preparingOpacity: Number(getComputedStyle($('#export-ready')).opacity),
      badgeOpacity: Number(getComputedStyle($('#ready-badge')).opacity),
    };
  })()`);
  check('motion-app normal: idle hero stays dark (0 animations) without .is-live', idleCheck.idleAnims === 0 && idleCheck.auroraOpacity === 0, JSON.stringify(idleCheck));
  check('motion-app normal: preparing export stays hidden after 2.5s (no timer auto-success)', idleCheck.preparingOpacity === 0 && idleCheck.badgeOpacity === 0 && idleCheck.bulkDisplay === 'none');

  const activeCheck = await run(`(async () => {
    const $ = (s) => document.querySelector(s);
    $('#hero').classList.add('is-live');
    $('#clip-saved').classList.add('is-just-saved');
    $('#pick-1').checked = true;
    $('#case-bar').dataset.exportState = 'ready';
    $('#export-ready').dataset.exportState = 'ready';
    await new Promise((r) => setTimeout(r, 80));
    const activeAnims = document.getAnimations().length;
    await new Promise((r) => setTimeout(r, 550));
    return {
      activeAnims,
      bulkDisplay: getComputedStyle($('#bulk')).display,
      readyOpacity: Number(getComputedStyle($('#export-ready')).opacity),
      badgeOpacity: Number(getComputedStyle($('#ready-badge')).opacity),
    };
  })()`);
  check('motion-app normal: confirmed states trigger real animations & visibility', activeCheck.activeAnims >= 4 && activeCheck.bulkDisplay === 'flex' && activeCheck.readyOpacity === 1 && activeCheck.badgeOpacity === 1, JSON.stringify(activeCheck));

  const normalPointer = await pointerTest(['#btn-primary', '#seg-saved']);
  const gapPointer = await pointerTest(['#seg-gap']);
  check('motion-app normal: interactive elements respond to hover/press', normalPointer.maxMove > 1.5, JSON.stringify(normalPointer));
  check('motion-app normal: offline gap segment stays grounded (0px movement)', gapPointer.maxMove === 0, JSON.stringify(gapPointer));

  check('strict CSP: zero console/CSP errors', cspErrors.length === 0, cspErrors.join(' | '));
} finally {
  chrome.kill();
}

exit(failed ? 1 : 0);
