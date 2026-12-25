// Writes motion-preview.html (one file, works offline) and html/motion-sheet.html (stills of the same moments).
import { URL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { land } from './land.mjs';
import { ico, live, tick } from './parts.mjs';
import { icon, pineFlat } from './pine.mjs';

const read = (path, encoding = 'utf8') => readFileSync(new URL(path, import.meta.url), encoding);
const STILLS = ['parcel', 'porch', 'car', 'patio', 'lawn'];
const motion = read('./motion.css').replaceAll('\r\n', '\n');
// The preview's "Less motion" switch reuses the real reduced-motion rules, so the two cannot drift apart.
const calm = motion.match(/@media \(prefers-reduced-motion: reduce\) \{\n([\s\S]*?)\n\}/)[1].replace(/^ {2}([^{]+) \{/gm, (_, list) => `${list.split(', ').map((one) => `.calm ${one}`).join(', ')} {`);
const css = `${read('./html/font.css')}${read('./app.css')}${motion}
${STILLS.map((name) => `.s-${name} { background: url("data:image/jpeg;base64,${read(`./assets/small/${name}.jpg`, 'base64')}") center / cover; }`).join('\n')}`;

const still = (name) => `<div class="scene s-${name}" role="img" aria-label="Sample camera view"></div>`;
const card = (img, cam, when, cls = '', attrs = '') => `<div class="slot"><i class="wave"></i><div class="clip ${cls}" ${attrs}>${still(img)}${cls.includes('tap') ? '<span class="play"></span>' : ''}${tick()}<div class="cap"><b>${cam}</b><span class="when">${when}</span></div></div></div>`;
const button = (label, cls = '', attrs = '') => `<button type="button" class="btn ${cls}" ${attrs}><span>${label}</span></button>`;
const status = (label, kind = '') => `<span class="pill">${tick(kind)}${label}</span>`;

// ---- The moments ----
const first = () => `<div class="ph stage m-first is-live" data-moment="first">${land({ w: 390, h: 760, moon: [262, 196, 64], horizon: 376, grovesize: 48, tree: { x: 195, y: 416, scale: 1.2 }, glow: [195, 330] })}
<h1 class="big">First clip saved</h1><div class="at" style="left:40px;right:40px;top:432px">${card('parcel', 'Front Door', '2:14 PM', 'new')}</div>
<div class="at" style="left:20px;right:20px;bottom:24px">${button('Watch it', 'gold', 'data-play style="width:100%"')}</div></div>`;

// Only the digits that change get a rolling column.
const digits = (value, was = value) => { const old = was.toLocaleString('en-US'); return [...value.toLocaleString('en-US')].map((d, i) => (d === old[i] ? d : `<span class="digit"><i style="--was:${old[i]};--now:${d}">${'0123456789'.split('').map((n) => `<b>${n}</b>`).join('')}</i></span>`)).join(''); };
const CARDS = [['car', 'Driveway', '2:16'], ['parcel', 'Front Door', '2:14'], ['patio', 'Backyard', '12:38'], ['lawn', 'Side Yard', '11:52'], ['porch', 'Front Door', '10:07'], ['patio', 'Backyard', '9:40']];
const save = () => `<div class="ph stage m-save is-live" data-moment="save"><div class="top" style="height:324px">${land({ w: 390, h: 324, moon: [336, 124, 40], horizon: 262, grovesize: 38, tree: { x: 286, y: 300, scale: 0.88 } })}
<div class="at" style="left:20px;top:24px;color:#fff"><div class="brand">${icon('width:36px')}<span class="word" style="font-size:20px">Everkeep</span></div><p class="num count" style="margin-top:44px" data-count="11418">${digits(11418, 11417)}</p><p class="num" style="font-size:19px;font-weight:700;margin-top:4px">clips kept</p></div><div class="at" style="left:20px;bottom:22px">${live()}</div></div>
<div class="cards">${CARDS.map((c) => card(...c)).join('')}</div>
<div class="end over-end">${button('Save a clip', '', 'data-play')}</div></div>`;

const living = () => `<div class="vault stage m-live is-live" data-moment="live">${land({ w: 514, h: 486, moon: [338, 176, 64], horizon: 404, grovesize: 50, tree: { x: 257, y: 466, scale: 1.42 }, glow: [257, 390] })}
<div class="states at">${live()}${status('Copying Front Door', 'busy')}${status('Front Door saved')}</div><div class="pills at" style="left:24px;bottom:22px">${status('This PC')}${status('Google Drive')}</div></div>`;

const FOLDER = `<svg viewBox="0 0 150 116" width="150" aria-hidden="true"><path d="M8 22a10 10 0 0 1 10-10h34l12 14h68a10 10 0 0 1 10 10v66H8Z" fill="#b9640f"/><rect x="22" y="22" width="104" height="60" rx="6" fill="#fffdf7"/><rect x="30" y="16" width="90" height="60" rx="6" fill="#f2e9d4"/><path d="M4 48a10 10 0 0 1 10-10h122a10 10 0 0 1 10 10l-4 54a10 10 0 0 1-10 9H18a10 10 0 0 1-10-9Z" fill="#8a4a0c"/><path d="M4 44a10 10 0 0 1 10-10h122a10 10 0 0 1 10 10l-4 54a10 10 0 0 1-10 9H18a10 10 0 0 1-10-9Z" fill="#ffc24b"/><path d="M6 44a9 9 0 0 1 8-8h122a9 9 0 0 1 8 8" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2"/><svg x="55" y="46" width="40" height="50" viewBox="0 0 200 230" style="color:#8a4a0c">${pineFlat()}</svg></svg>`;
// The timeline is 720 wide with a 140 label column; the folder's mouth is at x 105, y 330.
const SHOTS = [[112, 0, 'parcel'], [126, 0, 'parcel'], [138, 1, 'car'], [141, 0, 'porch']];
const shot = ([min, row, img], i, copy) => { const at = (min - 90) / 60; const x = 140 + at * 556 + 8; const y = 20 + row * 66 + 32; return `<i class="${copy ? 'copy' : 'shot'}" style="left:${(at * 100).toFixed(2)}%;--at:${at.toFixed(3)};--i:${i};--dx:${Math.round(105 - x)}px;--dy:${Math.round(330 - y)}px">${copy ? `<b>${still(img)}</b>` : still(img)}</i>`; };
const lane = (cam, row, extra = '') => `<div class="lane"><span>${cam}</span>${[false, true].map((copy) => SHOTS.map((s, i) => (s[1] === row ? shot(s, i, copy) : '')).join('')).join('')}${extra}</div>`;
const pack = () => `<div class="stage wide m-case" data-moment="case"><div class="time">${lane('Front Door', 0)}${lane('Driveway', 1)}${lane('Garage', 2, '<i class="no" style="left:16.67%;width:25%">Offline</i>')}<div class="playhead at" style="--w:556px"></div>
<div class="axis">${['1:30 PM', '1:45', '2:00', '2:15', '2:30'].map((t, i) => `<span style="left:${i * 25}%">${t}</span>`).join('')}</div></div>
<div class="at" style="left:30px;bottom:26px"><div class="folder">${FOLDER}</div><div class="folder-tick at" style="right:-12px;top:-8px">${tick('', 'width:40px;height:40px')}</div></div>
<div class="at" style="left:206px;bottom:54px"><h2>4 clips + 1 summary</h2><p class="sub" style="font-size:17px;margin-top:4px">31 MB, ready to share</p></div>
<div class="at" style="right:4px;bottom:44px">${button(`<i class="bar"></i><em class="ask">${ico('down')}Download case</em><em class="done">${ico('down')}Downloaded</em>`, 'gold case', 'data-play')}</div></div>`;

const press = () => `<div class="stage touch" data-moment="press">${card('parcel', 'Front Door', '2:14 PM', 'tap', 'tabindex="0" role="button" aria-label="Play Front Door, 2:14 PM"')}
<div class="pair">${button(`${ico('down')}MP4`)}${button(`${ico('plus')}Incident`, 'soft')}</div>
<div class="pair">${card('car', 'Driveway', '2:16 PM', 'tap', 'tabindex="0" role="button" aria-label="Play Driveway, 2:16 PM"')}${card('patio', 'Backyard', '12:38 PM', 'tap', 'tabindex="0" role="button" aria-label="Play Backyard, 12:38 PM"')}</div>
${button(`${ico('down')}Download case`, 'gold')}</div>`;

const extra = `
.at { position: absolute; }
button.btn { font: 700 17px/22px var(--display); width: 100%; } .btn em { font-style: normal; display: flex; gap: 10px; align-items: center; }
.stage { position: relative; } .ph.stage { height: 760px; border-radius: 40px; box-shadow: 0 0 0 8px var(--pine-900), 0 30px 50px -16px rgb(5 42 28 / .5); }
.ph.stage > .land { position: absolute; inset: 0; width: 100%; height: 100%; }
.big { position: absolute; left: 0; right: 0; top: 36px; text-align: center; color: #fff; font-size: 42px; line-height: 44px; }
.ph .count { font-size: 58px; line-height: 58px; font-weight: 800; letter-spacing: -.03em; } .digit b { font-weight: 800; height: 1em; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 20px 20px 0; font-size: 14px; }
.m-save .slot { --fx: -181px; }
.over-end { position: absolute; left: 0; right: 0; bottom: 0; padding-top: 60px !important; background: linear-gradient(transparent, var(--ivory) 45%); }
.m-live { width: 514px; max-width: calc(100vw - 32px); height: 486px; border-radius: 32px; } .states { left: 24px; top: 24px; } .m-live .pill { font-size: 17px; height: 40px; border-radius: 20px; }
.wide { width: 720px; height: 430px; } .wide .lane i.shot, .wide .lane i.copy { overflow: visible; } .wide .lane .scene { border-radius: 9px; } .wide .copy { box-shadow: none !important; z-index: 2; } .wide .copy b { display: block; }
.playhead { left: 140px; top: 14px; width: 3px; height: 206px; border-radius: 2px; background: #ffe79a; box-shadow: 0 0 14px 3px rgb(255 194 75 / .7); }
.folder { transform-origin: 50% 100%; } .case { width: 230px !important; } .case > span { position: relative; overflow: hidden; padding: 0; } .case em { position: relative; } .case .done { position: absolute; } .bar { position: absolute; inset: 0; background: linear-gradient(#fff0b8, #ffd66f); transform-origin: 0 50%; }
.touch { display: grid; gap: 30px; align-content: space-between; } .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }`;

const PAGE = `
body { background: linear-gradient(#cfeed8, #fbf0d2 60%); min-height: 100vh; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 16px 28px; max-width: 1350px; margin: 0 auto; padding: 32px 24px; } header .brand { color: var(--pine-900); flex: 1; }
label { display: flex; align-items: center; gap: 10px; font: 700 17px/22px var(--display); cursor: pointer; } input[type=checkbox] { appearance: none; width: 56px; height: 32px; border-radius: 16px; background: #a9c9b3; position: relative; cursor: pointer; transition: background .16s; } input[type=checkbox]::after { content: ""; position: absolute; left: 3px; top: 3px; width: 26px; height: 26px; border-radius: 50%; background: #fffdf7; box-shadow: 0 2px 4px rgb(5 42 28 / .4); transition: transform .25s var(--settle); } input:checked { background: var(--green); } input:checked::after { transform: translateX(24px); } input[type=checkbox]:focus-visible { outline: 3px solid var(--ink); outline-offset: 3px; }
main { display: flex; flex-wrap: wrap; justify-content: center; gap: 44px 42px; max-width: 1390px; margin: 0 auto; padding: 0 16px 72px; } figure > .head { height: 48px; margin-bottom: 18px; } .again { border: 0; background: none; font: 700 17px/22px var(--display); color: #14694a; cursor: pointer; padding: 12px; } .again:focus-visible { outline: 3px solid var(--ink); }
.surface { padding: 28px; border-radius: 32px; background: var(--ivory); box-shadow: 0 20px 40px -16px rgb(5 42 28 / .35); } .touch { width: 412px; height: 704px; }
@media (max-width: 820px) { .fit { zoom: .47; } .surface { padding: 16px; } .touch { width: 326px; height: auto; } }
/* The "Less motion" switch does what the system setting does. */
${calm}`;

const SCRIPT = String.raw`
// DEMO ONLY. Do not copy this script into the app. Timers here stand in for real events:
// in the app, "saved" waits for a confirmed save and "done" for the last byte of the download.
const digits = ${digits};
const root = document.documentElement;
const timers = new Map();
// Pretend events: [milliseconds, what the app would do then].
const DEMO = {
  live: (stage) => [[0, () => { stage.dataset.state = 'idle'; }], [900, () => { stage.dataset.state = 'copying'; }], [2800, () => { stage.dataset.state = 'saved'; }], [4700, () => { stage.dataset.state = 'idle'; }]],
  case: (stage) => [[0, () => { stage.dataset.state = 'idle'; stage.style.setProperty('--progress', 0); void stage.offsetWidth; stage.dataset.state = 'packing'; }],
    ...[.12, .3, .46, .68, .85, 1].map((part, i) => [300 + i * 270, () => stage.style.setProperty('--progress', part)]), [1950, () => { stage.dataset.state = 'done'; }]],
};
function run(stage) {
  const kind = stage.dataset.moment;
  if (kind === 'press') return;
  if (DEMO[kind]) {
    const slow = Number(getComputedStyle(root).getPropertyValue('--t')) || 1;
    (timers.get(stage) ?? []).forEach(clearTimeout);
    timers.set(stage, DEMO[kind](stage).map(([ms, act]) => setTimeout(act, ms * slow)));
    return;
  }
  stage.classList.remove('go');
  if (kind === 'save') {
    const grid = stage.querySelector('.cards'); grid.prepend(grid.lastElementChild);
    grid.firstElementChild.querySelector('.when').textContent = 'Now';
    if (grid.children[1].querySelector('.when').textContent === 'Now') grid.children[1].querySelector('.when').textContent = '1 min';
    const count = stage.querySelector('.count'); const old = Number(count.dataset.count); count.dataset.count = old + 1; count.innerHTML = digits(old + 1, old);
  }
  void stage.offsetWidth; stage.classList.add('go');
}
document.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', () => run(b.closest('.stage'))));
document.querySelectorAll('.again').forEach((b) => b.addEventListener('click', () => run(b.closest('figure').querySelector('.stage'))));
document.querySelector('#slow').addEventListener('change', ({ target }) => root.style.setProperty('--t', target.checked ? 4 : 1));
document.querySelector('#calm').addEventListener('change', ({ target }) => root.classList.toggle('calm', target.checked));
document.querySelector('#calm').checked = matchMedia('(prefers-reduced-motion: reduce)').matches;
const seen = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { seen.unobserve(e.target); run(e.target); } }), { threshold: .5 });
document.querySelectorAll('.stage').forEach((s) => seen.observe(s));`;

const figure = (title, body, again = true) => `<figure><div class="head"><h2>${title}</h2>${again ? '<button type="button" class="again">Replay</button>' : ''}</div>${body}</figure>`;
const doc = (title, style, body, script) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${css}${extra}${style}</style></head><body ontouchstart="">${body}<script>${script}</script></body></html>
`;
writeFileSync(new URL('./motion-preview.html', import.meta.url), doc('Everkeep in motion', PAGE, `<header><div class="brand">${icon('width:52px')}<span class="word" style="font-size:30px;line-height:36px">Everkeep in motion</span></div><label>Slow motion<input type="checkbox" id="slow"></label><label>Less motion<input type="checkbox" id="calm"></label></header>
<main>${figure('First clip', first())}${figure('Every save', save())}${figure('Touch', `<div class="surface">${press()}</div>`, false)}${figure('Download a case', `<div class="surface"><div class="fit">${pack()}</div></div>`)}${figure('Live status', living())}</main>`, SCRIPT));

// ---- Stills: the same moments, paused. Each is [state the app has set, milliseconds since then, label] ----
const go = (times) => times.map((t) => ['go', t, `${(t / 1000).toFixed(2)} s`]);
const STRIPS = [['First clip', first, go([250, 600, 800, 1050, 1450, 2300]), 0.74], ['Every save', save, go([120, 380, 560, 750, 1000, 1900]), 0.74],
  ['Live status', living, [['idle', 500, 'Resting'], ['copying', 600, 'While it copies'], ['saved', 550, 'Save confirmed'], ['idle', 2500, 'Resting']], 0.86],
  ['Download a case', pack, [['packing', 350, 'Started', 0.1], ['packing', 1080, 'Packing', 0.45], ['packing', 1500, 'Packing', 0.8], ['done', 800, 'Last byte arrived', 1]], 0.62]];
const FREEZE = String.raw`document.querySelectorAll('[data-t]').forEach((box) => { const stage = box.querySelector('.stage'); const { state, t, progress } = box.dataset;
  stage.style.setProperty('--progress', progress); void stage.offsetWidth; if (state === 'go') stage.classList.add('go'); else stage.dataset.state = state;
  stage.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = a instanceof CSSTransition ? 1e4 : Number(t); }); });`;
writeFileSync(new URL('./html/motion-sheet.html', import.meta.url), doc('Motion stills', `body { width: max-content; padding: 40px; background: linear-gradient(#cfeed8, #fbf0d2); } .strip { display: flex; gap: 34px; margin: 18px 0 40px; } .strip > div > p { margin-top: 14px; text-align: center; font: 700 17px/22px var(--display); }`, STRIPS.map(([title, make, shots, zoom]) => `<h2 style="font-size:30px;line-height:36px">${title}</h2><div class="strip">${shots.map(([state, t, label, progress = 0]) => `<div data-t="${t}" data-state="${state}" data-progress="${progress}"><div style="zoom:${zoom};padding:8px">${make()}</div><p>${label}</p></div>`).join('')}</div>`).join(''), FREEZE));
