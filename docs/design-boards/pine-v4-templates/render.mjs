// Renders all Board 005 PNG proofs in png/ under strict CSP and checks for overflow, text clipping, and missing images.
import { log } from 'node:console';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argv, exit } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { openChrome } from './chrome.mjs';
import { serve } from './serve.mjs';

const PHONE = [390, 844];
const JOBS = {
  'incidents-index-desktop': ['pages/incidents-index.html', [1440, 900], 2],
  'incidents-timeline-desktop': ['pages/incidents-timeline.html', [1440, 0], 1.5],
  'incidents-export-states': [['pages/incidents-manage.html', 'pages/incidents-export-preparing.html', 'pages/incidents-export-ready.html'], [520, 0], 1.5],
  'incidents-phone': [['pages/incidents-index.html', 'pages/incidents-phone-timeline.html', 'pages/incidents-phone-export.html'], PHONE, 2],
  'auth-flows-desktop': [['pages/auth-sign-in.html', 'pages/auth-check-email.html', 'pages/auth-expired.html', 'pages/auth-relinked.html@980'], [520, 740], 1.5],
  'auth-flows-phone': [['pages/auth-sign-in.html', 'pages/auth-check-email.html', 'pages/auth-expired.html', 'pages/auth-relinked.html'], PHONE, 1.5],
  'settings-desktop': ['pages/settings-desktop.html', [1440, 0], 1.5],
  'settings-companion-desktop': ['pages/settings-companion-desktop.html', [1440, 0], 1.5],
  'settings-phone': [['pages/settings-phone-main.html', 'pages/settings-phone-plan.html', 'pages/settings-phone-delete.html', 'pages/settings-phone-deleted.html'], PHONE, 1.5],
  'companion-tray-states': [['pages/tray-active.html', 'pages/tray-pair.html', 'pages/tray-paused.html', 'pages/tray-errors.html'], [360, 0], 2],
};

const CUT = `(() => { const bad = []; const w = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > w) bad.push('page is ' + (document.documentElement.scrollWidth - w) + ' px too wide');
  for (const el of document.querySelectorAll('h1,h2,h3,p,b,li,span,a,td,label,summary,small')) {
    if (el.closest('.sr-only, .skip') || !el.textContent.trim()) continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > w + 1 || r.left < -1 || (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline'))) {
      bad.push(el.textContent.trim().slice(0, 40));
    }
  }
  for (const img of document.images) if (!img.naturalWidth && img.loading !== 'lazy') bad.push('missing picture ' + img.src);
  return bad; })()`;

mkdirSync(join(import.meta.dirname, 'png'), { recursive: true });
const site = await serve();
const chrome = await openChrome();
let problems = 0;

async function shoot(address, [width, height], scale) {
  const [path, narrow] = address.split('@');
  const w = Number(narrow) || width;
  await chrome.size(w, height || 900, scale);
  await chrome.open(`${site.url}/${path}`);
  const tall = height || await chrome.run('Math.ceil(document.body.getBoundingClientRect().height)');
  if (!height) await chrome.size(w, tall, scale);
  await sleep(300);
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
    if (shots.length > 1) {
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
} finally {
  chrome.close();
  site.close();
}
exit(problems ? 1 : 0);
