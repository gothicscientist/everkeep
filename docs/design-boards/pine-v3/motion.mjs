// Writes motion-preview.html (one file, works offline) and html/motion-sheet.html (stills of the same moments).
import { URL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { land } from './land.mjs';
import { badge, ico, tick } from './parts.mjs';
import { icon, pineFlat } from './pine.mjs';

const read = (path, encoding = 'utf8') => readFileSync(new URL(path, import.meta.url), encoding);
const STILLS = ['parcel', 'porch', 'car', 'patio', 'lawn'];
const css = `${read('./html/font.css')}${read('./app.css')}${read('./motion.css')}
${STILLS.map((name) => `.s-${name} { background: url("data:image/jpeg;base64,${read(`./assets/small/${name}.jpg`, 'base64')}") center / cover; }`).join('\n')}`;

const still = (name) => `<div class="scene s-${name}" role="img" aria-label="Sample camera view"></div>`;
const card = (img, cam, when, cls = '', attrs = '') => `<div class="clip ${cls}" ${attrs}>${still(img)}${cls.includes('tap') ? '<span class="play"></span>' : ''}${tick()}<div class="cap"><b>${cam}</b><span class="when">${when}</span></div></div>`;
const button = (label, cls = '', attrs = '') => `<button type="button" class="btn ${cls}" ${attrs}><span>${label}</span></button>`;
const STAR = 'M0 -10Q2 -2 10 0Q2 2 0 10Q-2 2 -10 0Q-2 -2 0 -10Z';
/** Sparks that burst from (cx, cy) to a loose circle. */
const burst = (w, h, cx, cy, count, near, step) => `<svg class="over" viewBox="0 0 ${w} ${h}" aria-hidden="true">${Array.from({ length: count }, (_, i) => {
  const a = (i / count) * Math.PI * 2 + (i % 3) * 0.2;
  const r = near + (i % 4) * step;
  const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
  return `<g transform="translate(${(cx + x).toFixed(1)} ${(cy + y).toFixed(1)})"><g class="spark" style="--x:${(-x).toFixed(1)}px;--y:${(-y).toFixed(1)}px"><path transform="scale(${0.5 + (i % 3) * 0.35}) rotate(${i * 37})" d="${STAR}" fill="${['#ffe79a', '#ffc24b', '#8ff0bb'][i % 3]}"/></g></g>`;
}).join('')}</svg>`;

// ---- The moments ----
const first = () => `<div class="ph stage m-first" data-moment="first">${land({ w: 390, h: 760, sun: [195, 262, 122], horizon: 396, grovesize: 48, tree: { x: 195, y: 428, scale: 1.2 } })}${burst(390, 760, 195, 300, 28, 110, 28)}
<h1 class="big">First clip saved!</h1><div class="knock at" style="left:50px;right:50px;top:452px"><div style="transform:rotate(-2deg)">${card('parcel', 'Front Door', '2:14 PM')}</div></div>
<div class="at" style="right:24px;top:420px">${badge(84)}</div><div class="at" style="left:20px;right:20px;bottom:24px">${button('Watch it', 'gold', 'data-play style="width:100%"')}</div></div>`;

// Only the digits that change get a rolling column.
const digits = (value, was = value) => { const old = was.toLocaleString('en-US'); return [...value.toLocaleString('en-US')].map((d, i) => (d === old[i] ? d : `<span class="digit"><i style="--was:${old[i]};--now:${d}">${'0123456789'.split('').map((n) => `<b>${n}</b>`).join('')}</i></span>`)).join(''); };
const CARDS = [['car', 'Driveway', '2:16'], ['parcel', 'Front Door', '2:14'], ['patio', 'Backyard', '12:38'], ['lawn', 'Side Yard', '11:52'], ['porch', 'Front Door', '10:07'], ['patio', 'Backyard', '9:40']];
const save = () => `<div class="ph stage m-save" data-moment="save"><div class="top" style="height:324px">${land({ w: 390, h: 324, sun: [294, 170, 80], horizon: 262, grovesize: 38, tree: { x: 294, y: 294, scale: 0.88 } })}
<div class="at" style="left:20px;top:24px;color:#fff"><div class="brand">${icon('width:36px')}<span class="word" style="font-size:20px">Everkeep</span></div><p class="num count" style="margin-top:44px" data-count="11418">${digits(11418, 11417)}</p><p class="num" style="font-size:19px;font-weight:700;margin-top:4px">clips kept</p></div>
<div class="plus num at" style="left:236px;top:36px">+1</div></div>
<div class="cards">${CARDS.map((c) => card(...c)).join('')}</div>
<span class="fly at" style="left:168px;top:364px;--dx:126px;--dy:-90px"><i><i><svg viewBox="-12 -12 24 24" width="30"><path d="${STAR}" fill="#ffc24b" stroke="#fff" stroke-width="1.500"/></svg></i></i></span>
<div class="end over-end">${button('Save a clip', '', 'data-play')}</div></div>`;

const grow = () => `<div class="ph stage m-grow" data-moment="grow">${land({ w: 390, h: 760, sun: [262, 122, 84], horizon: 610, grovesize: 48, tree: { x: 262, y: 652, scale: 1.18, count: 6, top: -230 } })}${burst(390, 760, 262, 190, 22, 60, 24)}
<div class="at" style="left:20px;top:26px;color:#fff"><p class="num days">245</p><p class="num" style="font-size:19px;font-weight:700">days kept</p></div>
<div class="at limit" style="left:20px;right:20px;top:235px"></div><p class="num at yours" style="left:20px;top:200px">Still yours</p><p class="num at" style="left:20px;top:246px;color:#fff;font-size:20px;font-weight:700">Ring’s limit</p>
<div class="at medal" style="left:20px;top:300px">${badge(104, 'days', '180')}</div>
<div class="at" style="left:20px;right:20px;bottom:26px"><input type="range" min="0" max="245" value="245" aria-label="Days kept"></div></div>`;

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

const press = () => `<div class="stage touch" data-moment="press"><div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">${card('parcel', 'Front Door', '2:14 PM', 'tap', 'tabindex="0" role="button" aria-label="Play Front Door, 2:14 PM"')}${card('car', 'Driveway', '2:16 PM', 'tap', 'tabindex="0" role="button" aria-label="Play Driveway, 2:16 PM"')}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">${button(`${ico('down')}MP4`)}${button(`${ico('plus')}Incident`, 'soft')}</div>
<div style="display:flex;justify-content:space-around">${[['', ''], ['days', '7'], ['', '1k'], ['days', '180']].map(([l, f]) => badge(84, l, f).replace('class="cedar"', 'class="cedar tap"')).join('')}</div></div>`;

const extra = `
.at { position: absolute; } .over { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
button.btn { font: 700 17px/22px var(--display); width: 100%; } .btn em { font-style: normal; display: flex; gap: 10px; align-items: center; }
.stage { position: relative; } .ph.stage { height: 760px; border-radius: 40px; box-shadow: 0 0 0 8px var(--pine-900), 0 30px 50px -16px rgb(5 42 28 / .5); }
.ph.stage > .land { position: absolute; inset: 0; width: 100%; height: 100%; }
.big { position: absolute; left: 0; right: 0; top: 36px; text-align: center; color: #fff; font-size: 42px; line-height: 44px; }
.ph .count { font-size: 58px; line-height: 58px; font-weight: 800; letter-spacing: -.03em; } .digit b { font-weight: 800; height: 1em; }
.plus { color: #ffe79a; font-size: 34px; font-weight: 800; width: 116px; text-align: center; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 20px 20px 0; font-size: 14px; }
.m-save .clip { --fx: -181px; }
.fly { margin: -15px; z-index: 3; } .fly i { display: block; }
.over-end { position: absolute; left: 0; right: 0; bottom: 0; padding-top: 60px !important; background: linear-gradient(transparent, var(--ivory) 45%); }
.ph .days { font-size: 72px; line-height: 68px; font-weight: 800; letter-spacing: -.03em; } .m-grow .limit { border-top: 3px dashed var(--gold); } .yours { color: var(--gold); font-size: 20px; font-weight: 700; transform-origin: 0 100% !important; }
.wide { width: 720px; height: 430px; } .wide .lane i.shot, .wide .lane i.copy { overflow: visible; } .wide .lane .scene { border-radius: 9px; } .wide .copy { box-shadow: none !important; z-index: 2; } .wide .copy b { display: block; }
.playhead { left: 140px; top: 14px; width: 3px; height: 206px; border-radius: 2px; background: #ffe79a; box-shadow: 0 0 14px 3px rgb(255 194 75 / .7); }
.folder { transform-origin: 50% 100%; } .case { width: 230px !important; } .case > span { position: relative; overflow: hidden; padding: 0; } .case em { position: relative; } .case .done { position: absolute; } .bar { position: absolute; inset: 0; background: linear-gradient(#fff0b8, #ffd66f); transform-origin: 0 50%; }
.touch { display: grid; gap: 30px; align-content: space-between; } .cedar.tap { transform-origin: 50% 50%; }
input[type=range] { appearance: none; display: block; width: 100%; height: 14px; border-radius: 7px; background: rgb(255 255 255 / .22); cursor: grab; }
input[type=range]::-webkit-slider-thumb { appearance: none; width: 44px; height: 44px; border-radius: 50%; border: 0; background: linear-gradient(#ffd66f, #ffb437); box-shadow: inset 0 1.500px 0 rgb(255 255 255 / .7), 0 5px 0 #a95a10, 0 12px 18px rgb(0 0 0 / .35); }
input[type=range]::-moz-range-thumb { width: 44px; height: 44px; border-radius: 50%; border: 0; background: #ffc24b; box-shadow: 0 5px 0 #a95a10; }
input[type=range]:focus-visible { outline: 3px solid #fff; outline-offset: 18px; }`;

const PAGE = `
body { background: linear-gradient(#cfeed8, #fbf0d2 60%); min-height: 100vh; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 16px 28px; max-width: 1290px; margin: 0 auto; padding: 32px 24px; } header .brand { color: var(--pine-900); flex: 1; }
label { display: flex; align-items: center; gap: 10px; font: 700 17px/22px var(--display); cursor: pointer; } input[type=checkbox] { appearance: none; width: 56px; height: 32px; border-radius: 16px; background: #a9c9b3; position: relative; cursor: pointer; transition: background .16s; } input[type=checkbox]::after { content: ""; position: absolute; left: 3px; top: 3px; width: 26px; height: 26px; border-radius: 50%; background: #fffdf7; box-shadow: 0 2px 4px rgb(5 42 28 / .4); transition: transform .25s var(--settle); } input:checked { background: var(--green); } input:checked::after { transform: translateX(24px); } input[type=checkbox]:focus-visible { outline: 3px solid var(--ink); outline-offset: 3px; }
main { display: flex; flex-wrap: wrap; justify-content: center; gap: 44px 42px; max-width: 1330px; margin: 0 auto; padding: 0 16px 72px; } figure > .head { height: 48px; margin-bottom: 18px; } .again { border: 0; background: none; font: 700 17px/22px var(--display); color: #14694a; cursor: pointer; padding: 12px; } .again:focus-visible { outline: 3px solid var(--ink); }
.surface { padding: 28px; border-radius: 32px; background: var(--ivory); box-shadow: 0 20px 40px -16px rgb(5 42 28 / .35); } .touch { width: 412px; height: 430px; }
@media (max-width: 820px) { .fit { zoom: .47; } .surface { padding: 16px; } .touch { width: 326px; height: auto; } }
/* The "Less motion" switch does what the system setting does. */
.calm .go, .calm .go *, .calm .m-save .glow { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; } .calm .btn > span, .calm .tap, .calm .tap .play { transition: none; }`;

const SCRIPT = String.raw`
const digits = ${digits};
const root = document.documentElement;
const LIMIT = .735;
const tell = (stage) => { const age = Number(getComputedStyle(stage).getPropertyValue('--age')); stage.querySelector('.days').textContent = Math.round(Math.min(age, 1) * 245); stage.querySelector('input').value = age * 245; return age; };
function run(stage) {
  const kind = stage.dataset.moment;
  if (kind === 'press') return;
  stage.classList.remove('go', 'past'); stage.style.removeProperty('--age');
  if (kind === 'save') {
    const grid = stage.querySelector('.cards'); grid.prepend(grid.lastElementChild);
    grid.firstElementChild.querySelector('.when').textContent = 'Now';
    if (grid.children[1].querySelector('.when').textContent === 'Now') grid.children[1].querySelector('.when').textContent = '1 min';
    const count = stage.querySelector('.count'); const old = Number(count.dataset.count); count.dataset.count = old + 1; count.innerHTML = digits(old + 1, old);
  }
  void stage.offsetWidth; stage.classList.add('go');
  if (kind === 'grow') { const tick = () => { if (!stage.classList.contains('go')) return; tell(stage); if (stage.getAnimations().some((a) => a.playState === 'running')) requestAnimationFrame(tick); }; tick(); }
}
document.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', () => run(b.closest('.stage'))));
document.querySelectorAll('.again').forEach((b) => b.addEventListener('click', () => run(b.closest('figure').querySelector('.stage'))));
document.querySelector('input[type=range]').addEventListener('input', ({ target }) => { const stage = target.closest('.stage'); const age = target.value / 245; stage.classList.remove('go'); stage.style.setProperty('--age', age); stage.classList.toggle('past', age >= LIMIT); stage.querySelector('.days').textContent = target.value; });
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
<main>${figure('First clip', first())}${figure('Every save', save())}${figure('Past 180 days', grow())}${figure('Download a case', `<div class="surface"><div class="fit">${pack()}</div></div>`)}${figure('Touch everything', `<div class="surface">${press()}</div>`, false)}</main>`, SCRIPT));

// ---- Stills: the same moments, paused at a time in milliseconds ----
const STRIPS = [['First clip', first, [500, 900, 1150, 1560, 2040, 3000], 0.74], ['Every save', save, [120, 480, 850, 1130, 1350, 2400], 0.74], ['Past 180 days', grow, [500, 1100, 1800, 2300, 2720, 3700], 0.74], ['Download a case', pack, [350, 1080, 1500, 2600], 0.62]];
const FREEZE = String.raw`document.querySelectorAll('[data-t]').forEach((box) => { const stage = box.querySelector('.stage'); stage.classList.add('go'); stage.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = Number(box.dataset.t); }); const days = stage.querySelector('.days'); if (days) { const age = Number(getComputedStyle(stage).getPropertyValue('--age')); days.textContent = Math.round(Math.min(age, 1) * 245); stage.querySelector('input').value = age * 245; } });`;
writeFileSync(new URL('./html/motion-sheet.html', import.meta.url), doc('Motion stills', `body { width: max-content; padding: 40px; background: linear-gradient(#cfeed8, #fbf0d2); } .strip { display: flex; gap: 34px; margin: 18px 0 40px; } .strip > div > p { margin-top: 14px; text-align: center; font: 700 17px/22px var(--display); }`, STRIPS.map(([title, make, times, zoom]) => `<h2 style="font-size:30px;line-height:36px">${title}</h2><div class="strip">${times.map((t) => `<div data-t="${t}"><div style="zoom:${zoom};padding:8px">${make()}</div><p>${(t / 1000).toFixed(2)} s</p></div>`).join('')}</div>`).join(''), FREEZE));
