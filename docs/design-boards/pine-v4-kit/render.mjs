// Takes the pictures in png/ from the pages that serve.mjs serves. Run: node render.mjs [part of a name].
// Fails when text is cut off, a page is wider than its window, or a file or style is blocked by the content security policy.
import { log } from 'node:console';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argv, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { openChrome } from './chrome.mjs';
import { serve } from './serve.mjs';

const PHONE = [390, 844];
/** file: [address, [width, height], scale, options]. Height 0 = the whole page. */
const JOBS = {
  'components-sheet': ['pages/components-sheet.html', [1840, 0], 1],
  'clips-home-desktop': ['pages/home.html', [1440, 900], 2],
  'clips-home-phone': [['pages/home.html', 'pages/home-stopped.html', 'pages/home-coverage.html'], PHONE, 2],
  'search-filters-desktop': ['pages/search.html', [1440, 900], 2],
  'search-gaps-desktop': ['pages/search-gaps.html', [1440, 900], 1],
  'search-empty-desktop': ['pages/search-empty.html', [1440, 900], 1],
  'search-filters-phone': [['pages/search-results.html', 'pages/search-camera.html', 'pages/search.html', 'pages/search-gaps.html'], PHONE, 2],
  'email-monthly-digest': [['pages/email-monthly-digest.html', 'pages/email-monthly-digest-first.html', 'pages/email-monthly-digest.html@390'], [680, 0], 1.5],
  'email-gap-alert': [['pages/email-gap-alert.html', 'pages/email-gap-alert-several.html', 'pages/email-back-online.html', 'pages/email-gap-alert.html@390'], [680, 0], 1.5],
  'public-pages': [['privacy', 'terms', 'delete-data', 'support'], [900, 1200], 1],
  'public-pages-phone': [['privacy', 'terms', 'delete-data', 'support'], PHONE, 1.5],
};
const CUT = `(() => { const bad = []; const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > w) bad.push('page is ' + (document.documentElement.scrollWidth - w) + ' px too wide');
  for (const el of document.querySelectorAll('h1,h2,h3,p,b,li,span,a,td,label,summary,small')) { if (el.closest('.sr-only, .filters, .skip') || !el.textContent.trim()) continue; const r = el.getBoundingClientRect();
    if (r.width && (r.right > w + 1 || r.left < -1 || (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline'))) bad.push(el.textContent.trim().slice(0, 40)); }
  for (const img of document.images) if (!img.naturalWidth && img.loading !== 'lazy') bad.push('missing picture ' + img.src);
  return bad; })()`;

mkdirSync(join(import.meta.dirname, 'png'), { recursive: true });
const site = await serve();
const chrome = await openChrome();
let problems = 0;
async function shoot(address, [width, height], scale) {
  const [path, narrow] = address.split('@');
  const w = Number(narrow) || width;
  await chrome.size(w, height || 1000, scale);
  await chrome.open(`${site.url}/${path}`);
  const { root } = await chrome.call('DOM.getDocument');
  const { nodeIds } = await chrome.call('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-force]' });
  for (const nodeId of nodeIds) {
    const { attributes } = await chrome.call('DOM.getAttributes', { nodeId });
    await chrome.call('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [attributes[attributes.indexOf('data-force') + 1]] });
  }
  const tall = height || await chrome.run('Math.ceil(document.body.getBoundingClientRect().height)');
  if (!height) await chrome.size(w, tall, scale);
  await sleep(350);
  const bad = [...await chrome.run(CUT), ...chrome.problems.splice(0)];
  if (bad.length) { problems += bad.length; log(`${address}: ${[...new Set(bad)].join(' | ')}`); }
  return { w, h: tall, data: (await chrome.shot()).toString('base64') };
}
try {
  const only = argv.slice(2);
  for (const [name, [addresses, size, scale]] of Object.entries(JOBS).filter(([key]) => !only.length || only.some((part) => key.includes(part)))) {
    const shots = [];
    for (const address of [addresses].flat()) shots.push(await shoot(address, size, scale));
    let bytes = globalThis.Buffer.from(shots[0].data, 'base64');
    if (shots.length > 1) { // Several states side by side.
      const w = shots.reduce((sum, shot) => sum + shot.w + 40, 40);
      const h = Math.max(...shots.map((shot) => shot.h)) + 80;
      await chrome.size(w, h, scale);
      await chrome.open('about:blank');
      await chrome.run(`(async () => { document.body.style.cssText = 'margin:0;padding:40px;display:flex;gap:40px;align-items:flex-start;background:#c9dccb'; for (const s of ${JSON.stringify(shots)}) { const i = new Image(); i.src = 'data:image/png;base64,' + s.data; i.style.cssText = 'display:block;border-radius:22px;box-shadow:0 20px 40px -14px rgb(5 42 28 / .5);width:' + s.w + 'px'; await i.decode(); document.body.append(i); } })()`);
      bytes = await chrome.shot();
    }
    writeFileSync(join(import.meta.dirname, `png/${name}.png`), bytes);
    log(`${name}: ${(bytes.length / 1e6).toFixed(2)} MB`);
  }
} finally { chrome.close(); site.close(); }
exit(problems ? 1 : 0);
