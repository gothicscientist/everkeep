// Writes the mockup pages to html/. Run: node build.mjs && node render.mjs
import { URL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { icon, pineFlat } from './pine.mjs';
import { land } from './land.mjs';
import { badge, clip, ico, scene, tick } from './parts.mjs';

const out = new URL('./html/', import.meta.url);
mkdirSync(out, { recursive: true });
// Chrome blocks font files on file:// pages, so the fonts go into a stylesheet.
const face = (family, file, weights) => `@font-face { font-family: "${family}"; src: url("data:font/woff2;base64,${readFileSync(new URL(`./assets/${file}.woff2`, import.meta.url)).toString('base64')}") format("woff2"); font-weight: ${weights}; }\n`;
export const fonts = face('Hanken Grotesk', 'hanken-grotesk', '400 700') + face('Bricolage Grotesque', 'bricolage-grotesque', '600 800');
writeFileSync(new URL('font.css', out), fonts);
const page = (name, title, body) => writeFileSync(new URL(`${name}.html`, out), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="font.css"><link rel="stylesheet" href="../app.css"></head><body>${body}</body></html>
`);

const btn = (label, cls = '', style = '') => `<span class="btn ${cls}" style="${style}"><span>${label}</span></span>`;
const parcel = (style = '') => scene('porch', { parcel: true, style });
const pill = (label, kind = '') => `<span class="pill">${tick(kind)}${label}</span>`;
const side = (on, tree = false) => `<nav class="side"><div class="brand">${icon('width:44px')}<span class="word">Everkeep</span></div>
<ul>${['Clips', 'Incidents', 'Settings'].map((item) => `<li${item === on ? ' class="on"' : ''}>${ico(item.toLowerCase())}${item}</li>`).join('')}</ul>
${land({ w: 216, h: 250, sky: 'night', horizon: 206, grovesize: 40, ...(tree && { tree: { x: 108, y: 226, scale: 0.52 } }) })}</nav>`;
const tabs = (on) => `<div class="tabs">${['Clips', 'Incidents', 'Settings'].map((item) => `<span${item === on ? ' class="on"' : ''}>${ico(item.toLowerCase(), 'width:24px;height:24px')}${item}</span>`).join('')}</div>`;

// ---- Clips ----
const GAP = '<div class="hatch">1:40 to 1:55</div>';
const CLIPS = [
  clip(scene('driveCar'), 'Driveway', '2:16 PM', 'busy'), clip(parcel(), 'Front Door', '2:14 PM', '', 'on'), clip(GAP, 'Garage offline', '1:40 PM', 'gap'),
  clip(scene('patio'), 'Backyard', '12:38 PM'), clip(scene('driveCar'), 'Driveway', '11:52 AM'), clip(scene('lawn'), 'Backyard', '10:07 AM'),
];
page('clips-desktop', 'Clips', `<div class="desk">${side('Clips')}<main class="main">
<section class="vault" style="height:252px;padding:32px 36px;display:flex;flex-direction:column;justify-content:space-between">
${land({ w: 1168, h: 252, sun: [640, 118, 96], horizon: 208, grovesize: 44, tree: { x: 640, y: 234, scale: 0.95 } })}
<div><p class="num">11,418</p><p class="what" style="margin-top:6px">clips kept</p></div><div class="pills">${pill('This PC')}${pill('Google Drive, 1 copying', 'busy')}</div>
<div class="medal" style="position:absolute;right:36px;top:34px">${badge(92, 'days', '180')}<div><p class="num" style="font-size:40px;line-height:40px">3,026</p><p style="font-weight:700">past 180 days</p></div></div></section>
<div style="display:grid;grid-template-columns:1fr 520px;gap:28px;margin-top:22px"><section><div class="head" style="margin-bottom:14px"><h2>Today</h2><span class="sub">All cameras</span></div><div data-scroll style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${CLIPS.join('')}</div></section>
<aside class="panel" style="padding:14px 14px 20px;height:max-content"><div style="position:relative">${parcel('border-radius:12px')}<span class="play"></span></div>
<div style="padding:18px 10px 0"><h2>Doorbell</h2><p class="sub" style="margin-top:4px;font-size:16px">Front Door, 2:14 PM</p><p style="display:flex;align-items:center;gap:8px;margin:16px 0 26px;font-weight:700">${tick()}Saved on PC and Drive</p>
<div class="two">${btn(`${ico('down')}MP4`)}${btn(`${ico('plus')}Incident`, 'soft')}</div></div></aside></div></main></div>`);

const clipsPhone = (drive) => `<div class="ph"><div class="top" style="height:324px">${land({ w: 390, h: 324, sun: [294, 170, 80], horizon: 262, grovesize: 38, tree: { x: 294, y: 294, scale: 0.88 } })}
<div style="position:relative;padding:24px 20px;color:#fff"><div class="brand">${icon('width:36px')}<span class="word" style="font-size:20px">Everkeep</span></div><p class="num" style="font-size:58px;line-height:54px;font-weight:800;letter-spacing:-.03em;margin-top:44px">11,418</p><p class="num" style="font-size:19px;font-weight:700;margin-top:4px">clips kept</p></div>
<div class="pills" style="position:absolute;left:20px;bottom:18px">${pill('PC')}${pill('Drive', drive)}</div></div>
<div class="pad" data-scroll style="padding-top:20px;flex:1;min-height:0;overflow:hidden"><h2 style="margin-bottom:14px">Today</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:14px">${[clip(scene('driveCar'), 'Driveway', '2:16', drive), clip(parcel(), 'Front Door', '2:14'), clip(GAP, 'Garage', '1:40', 'gap'), clip(scene('patio'), 'Backyard', '12:38'), clip(scene('driveCar'), 'Driveway', '11:52'), clip(scene('lawn'), 'Backyard', '10:07')].join('')}</div></div>${tabs('Clips')}</div>`;
page('clips-phone', 'Clips', clipsPhone('busy'));

// ---- The pine: its height is the age of the oldest clip. 180 days is the most Ring keeps. ----
const ruler = (y, label, note, line = '') => `<div style="position:absolute;left:20px;right:20px;top:${y}px;border-top:2px dashed ${line || 'rgb(255 255 255 / .35)'};color:#fff;padding-top:6px"><b class="num" style="font-size:20px">${label}</b><p style="font-size:14px;line-height:18px;font-weight:600;opacity:.85">${note}</p></div>`;
page('pine-phone', 'Your pine', `<div class="ph"><div class="top" style="height:560px">${land({ w: 390, h: 560, sun: [250, 104, 80], horizon: 494, grovesize: 44, tree: { x: 250, y: 534, scale: 1.02, count: 6, top: -230 } })}
<div style="position:relative;padding:22px 20px;color:#fff"><p class="num" style="font-size:17px;font-weight:700">Your pine</p><p class="num" style="font-size:64px;line-height:60px;font-weight:800;letter-spacing:-.03em;margin-top:14px">245</p><p class="num" style="font-size:19px;font-weight:700">days kept</p></div>${ruler(192, '180 days', 'Ring’s limit', '#ffc24b')}${ruler(363, '90', '')}</div>
<div class="pad" style="padding-top:20px"><h2>Earned</h2><div style="display:flex;justify-content:space-between;margin-top:14px">${[['', '', 'First clip'], ['10k', '', '10,000 clips'], ['180', 'days', 'Evergreen']].map(([f, l, t]) => `<div class="badge">${badge(92, l, f)}${t}</div>`).join('')}</div></div>${tabs('Clips')}</div>`);

// ---- Incident. Timeline runs 1:30 to 2:30 PM. ----
const at = (min) => `${((min - 90) / 60) * 100}%`;
const lane = (cam, clips, gap) => `<div class="lane"><span>${cam}</span>${clips.map(([m, img]) => `<i style="left:${at(m)}">${img}</i>`).join('')}${gap ? `<i class="no" style="left:${at(gap[0])};width:calc(${at(gap[1])} - ${at(gap[0])})">Offline</i>` : ''}</div>`;
const timeline = `<div class="time">${lane('Front Door', [[112, parcel()], [126, parcel()], [141, scene('porch')]])}${lane('Driveway', [[138, scene('driveCar')]])}${lane('Garage', [], [100, 115])}<div class="axis">${[['1:30 PM', 90], ['1:45', 105], ['2:00', 120], ['2:15', 135], ['2:30', 150]].map(([t, m]) => `<span style="left:${at(m)}">${t}</span>`).join('')}</div></div>`;
const STORY = [
  ['1:52 PM', 'Parcel arrives', parcel()], ['2:06 PM', 'Still there', parcel()],
  ['2:18 PM', 'White car', scene('driveCar')], ['2:21 PM', 'Parcel gone', scene('porch')],
];
page('incident-desktop', 'Missing parcel', `<div class="desk">${side('Incidents', true)}<main class="main" style="padding:32px 40px 0">
<div class="head"><div><h1 style="font-size:44px;line-height:48px">Missing parcel</h1><p class="sub" style="font-size:17px;margin-top:4px">November 10, 1:30 to 2:30 PM</p></div>${btn(`${ico('down')}Download case`, 'gold')}</div>
<div style="margin:26px 0">${timeline}</div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:20px">${STORY.map(([t, note, img]) => clip(img, note, t)).join('')}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:26px"><div class="panel"><h2>Your note</h2><p style="font-size:17px;line-height:25px;margin-top:8px">Small brown box. Gone when I got home at 5:40 PM.</p></div>
<div class="panel" style="display:flex;align-items:center;gap:22px">${badge(84)}<div><h2>4 clips + 1 summary</h2><p class="sub" style="font-size:17px;margin-top:4px">31 MB, ready to share</p></div></div></div></main></div>`);

page('incident-phone', 'Missing parcel', `<div class="ph"><div class="pad" style="padding-top:26px"><h1>Missing parcel</h1><p class="sub" style="margin-top:4px">Nov 10, 1:30 to 2:30 PM</p></div>
<div style="position:relative;margin-top:22px;padding:0 20px 0 50px;display:grid;gap:12px"><i style="position:absolute;left:30px;top:20px;bottom:20px;width:4px;border-radius:2px;background:linear-gradient(#b43c14,#46cf8b 18%,#1f9a62)"></i>
${[['1:40 PM', 'Garage offline', '<div class="hatch" style="height:100%"></div>', 'gap'], ...STORY].map(([t, note, img, kind]) => `<div class="item" style="position:relative;padding:8px;min-height:0;overflow:visible">${tick(kind ?? '', 'position:absolute;left:-32px')}<div style="width:142px;height:80px;border-radius:10px;overflow:hidden">${img}</div><div><b>${note}</b><p class="sub" style="font-size:15px;line-height:20px">${t}</p></div></div>`).join('')}</div>
<div class="end"><p class="sub" style="text-align:center;font-weight:600;font-size:15px">4 clips + 1 summary, 31 MB</p>${btn(`${ico('down')}Download case`, 'gold')}</div></div>`);

// ---- First run ----
const steps = (count) => `<div class="steps">${[1, 2, 3].map((i) => `<i${i <= count ? ' class="on"' : ''}></i>`).join('')}</div>`;
const cam = (name, kind = '') => `<li class="item"><b>${name}</b>${kind === 'lock' ? `<span style="color:var(--cedar)">${ico('lock')}</span>` : tick(kind)}</li>`;
export const sparks = (w, h, count = 26) => `<svg viewBox="0 0 ${w} ${h}" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true">${Array.from({ length: count }, (_, i) => { const a = (i / count) * Math.PI * 2 + (i % 3) * 0.2; const r = 128 + (i % 4) * 26; const x = w / 2 + Math.cos(a) * r; const y = h * 0.44 + Math.sin(a) * r; const s = 5 + (i % 3) * 3; return `<path transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${i * 37})" d="M0 ${-s}Q${s * 0.2} ${-s * 0.2} ${s} 0Q${s * 0.2} ${s * 0.2} 0 ${s}Q${-s * 0.2} ${s * 0.2} ${-s} 0Q${-s * 0.2} ${-s * 0.2} 0 ${-s}Z" fill="${['#ffe79a', '#ffc24b', '#8ff0bb'][i % 3]}"/>`; }).join('')}</svg>`;
const RUN = {
  'first-run-1-linked': ['1. Linked', `${steps(1)}<div class="top" style="height:236px;margin:18px 20px 0;border-radius:24px">${land({ w: 350, h: 236, sky: 'day', sun: [175, 126, 72], horizon: 186, grovesize: 34, tree: { x: 175, y: 214, scale: 0.98, count: 1, top: 100 } })}</div>
<div class="pad" style="padding-top:24px"><h1>5 cameras linked</h1><ul class="list" style="margin-top:18px">${cam('Front Door')}${cam('Driveway')}${cam('Backyard')}${cam('Garage')}${cam('Side Gate', 'lock')}</ul></div><div class="end">${btn('Continue')}</div>`],
  'first-run-2-encryption': ['Only if a camera is encrypted', `${steps(1)}<div class="pad" style="padding-top:44px"><div style="display:grid;place-items:center;width:92px;height:92px;border-radius:26px;background:linear-gradient(#f3bd7c,#c9773a);color:#4c230d;box-shadow:0 6px 0 #8a4720,0 16px 24px -8px rgb(111 53 23 / .5)">${ico('lock', 'width:48px;height:48px')}</div>
<h1 style="margin-top:30px">Side Gate is encrypted</h1><p class="sub" style="margin-top:8px">Everkeep can’t read its video.</p>
<div class="list" style="margin-top:28px;gap:14px"><div class="panel"><h2>Keep encryption</h2><p class="sub" style="margin-top:4px">Drop Side Gate from your plan in Ring My Apps.</p></div><div class="panel"><h2>Save this camera</h2><p class="sub" style="margin-top:4px">Change encryption in the Ring app. It’s less private.</p></div></div></div>
<div class="end">${btn('Continue with 4 cameras')}<span class="txt">Open Ring My Apps</span></div>`],
  'first-run-3-destination': ['2. Pick a home', `${steps(2)}<div class="pad" style="padding-top:40px"><h1>Pick a home</h1><div class="list" style="margin-top:30px;gap:16px">
<div class="opt on"><div class="art">${ico('cloud', 'width:46px;height:46px;color:#14694a')}</div><div><h2>Google Drive</h2><p class="sub">Ready in a minute</p></div>${tick()}</div>
<div class="opt"><div class="art" style="background:linear-gradient(#ffe9b0,#ffd170)">${ico('pc', 'width:46px;height:46px;color:#7a4110')}</div><div><h2>PC or NAS</h2><p class="sub">We’ll email a link</p></div></div></div></div>
<div class="top" style="flex:1;margin-top:24px">${land({ w: 390, h: 300, sky: 'day', horizon: 170, grovesize: 44, tree: { x: 195, y: 206, scale: 0.8, count: 2, top: 54 } }).replace('class="land', 'style="-webkit-mask:linear-gradient(transparent,#000 40%)" class="land')}<div class="end" style="position:absolute;left:0;right:0;bottom:0">${btn('Connect Google Drive')}</div></div>`],
  'first-run-4-first-clip': ['3. First clip', `<div class="top" style="height:844px;color:#fff">${land({ w: 390, h: 844, sun: [195, 288, 132], horizon: 436, grovesize: 50, tree: { x: 195, y: 470, scale: 1.32 } })}${sparks(390, 650)}
<div style="position:absolute;left:20px;right:20px;top:44px;text-align:center"><h1 style="font-size:42px;line-height:44px">First clip saved!</h1></div>
<div style="position:absolute;left:44px;right:44px;top:500px;transform:rotate(-2deg)">${clip(parcel(), 'Front Door', '2:14 PM')}</div><div style="position:absolute;right:20px;top:462px;transform:rotate(8deg)">${badge(88)}</div>
<div class="end" style="position:absolute;left:0;right:0;bottom:0">${btn('Watch it', 'gold')}</div></div>`],
  'plan': ['Settings, plan', `<div class="top" style="height:300px">${land({ w: 390, h: 300, sky: 'gold', sun: [195, 128, 84], horizon: 236, grovesize: 42, tree: { x: 195, y: 268, scale: 0.98 } })}</div>
<div class="pad" style="padding-top:28px"><h1>$11.96 a month</h1><p class="sub" style="margin-top:4px">4 cameras at $2.99</p><ul class="list" style="margin-top:22px"><li class="item"><b>Active</b>${tick()}</li><li class="item"><b>Paid through</b><span class="sub">Dec 12, 2027</span></li></ul><p class="sub" style="margin-top:22px">Cancel any time in Ring My Apps. Your files stay yours.</p></div>
<div class="end">${btn('Open Ring My Apps')}</div>`],
};
for (const [name, [title, body]] of Object.entries(RUN)) page(name, title, `<div class="ph">${body}</div>`);
page('first-run-sheet', 'First run', `<div class="sheet">${Object.values(RUN).map(([title, body]) => `<figure><h2 style="margin-bottom:24px">${title}</h2><div class="ph">${body}</div></figure>`).join('')}</div>`);

// ---- Ring Appstore frames. The ridges join up from one frame to the next. ----
const F = (i, options) => land({ w: 1024, h: 1024, from: i * 1024, horizon: 850, grovesize: 110, ...options });
const big = (label, kind = '') => `<span style="display:inline-flex;align-items:center;gap:18px;height:88px;padding:0 34px 0 18px;border-radius:44px;background:var(--card);color:var(--ink);font:700 42px/50px var(--display);letter-spacing:-.02em;box-shadow:0 20px 40px -10px rgb(3 27 18 / .5)">${tick(kind, 'width:54px;height:54px')}${label}</span>`;
const clipBig = (img, name, when, w, style) => `<div style="position:absolute;width:${w}px;${style}"><div style="zoom:${(w / 300).toFixed(3)}">${clip(img, name, when)}</div></div>`;
const phone = (name, zoom, style) => `<div class="device" data-scroll style="zoom:${zoom};${style}">${name}</div>`;
const FRAMES = {
  'listing-1-own-your-footage': `<div class="fr">${F(0, { sun: [730, 620, 262], tree: { x: 730, y: 968, scale: 2.72 } })}<h1>Own your<br>Ring footage.</h1>${clipBig(parcel(), 'Front Door', '2:14 PM', 500, 'left:56px;top:500px;transform:rotate(-4deg)')}</div>`,
  'listing-2-saves-itself': `<div class="fr ink">${F(1, { sky: 'day', sun: [512, 560, 330], horizon: 900 })}<h1 style="right:60px;text-align:center">Saves itself.</h1>${phone(clipsPhone(''), 1.42, 'left:166px;top:172px')}
<div style="position:absolute;left:44px;top:560px">${big('PC')}</div><div style="position:absolute;right:32px;top:700px">${big('Drive')}</div></div>`,
  'listing-3-outlives-180-days': `<div class="fr">${F(2, { sun: [818, 330, 178], horizon: 880, tree: { x: 818, y: 976, scale: 2.12, count: 6, top: -196 } })}<h1 style="font-size:136px;line-height:130px">Outlives<br>180 days.</h1>
<div style="position:absolute;left:60px;right:0;top:600px;border-top:8px dashed #ffc24b"></div><p style="position:absolute;left:60px;top:526px;font:700 52px/60px var(--display);color:#ffd98a;letter-spacing:-.02em">Still yours</p><p style="position:absolute;left:60px;top:622px;font:700 52px/60px var(--display);letter-spacing:-.02em">Ring’s limit</p></div>`,
  'listing-4-whole-case': `<div class="fr ink">${F(3, { sky: 'gold', sun: [512, 560, 380], horizon: 850, trees: [{ x: 110, y: 990, scale: 1.3 }, { x: 914, y: 990, scale: 1.3 }] })}<h1>One tap.<br>Whole case.</h1>
<div style="position:absolute;left:60px;top:392px;width:904px"><div style="zoom:1.5;display:grid;grid-template-columns:1fr 1fr;gap:14px">${[STORY[0], STORY[3]].map(([t, note, img]) => clip(img, note, t)).join('')}</div></div>
<div style="position:absolute;left:180px;right:180px;top:778px"><div style="zoom:2">${btn(`${ico('down', 'width:24px;height:24px')}Download case`)}</div></div></div>`,
  'listing-5-price': `<div class="fr">${F(4, { sky: 'night', sun: [760, 520, 210], tree: { x: 760, y: 950, scale: 2.7 }, trees: [{ x: 400, y: 930, scale: 0.95, count: 3 }, { x: 170, y: 952, scale: 1.25, count: 3 }] })}<h1 style="font-size:280px;line-height:250px;left:52px">$2.99</h1><p style="position:absolute;left:62px;top:326px;font:700 62px/68px var(--display);letter-spacing:-.03em">per camera,<br>per month</p><p style="position:absolute;left:62px;top:490px;font:700 40px/50px var(--display);color:#ffd98a;letter-spacing:-.02em">Cancel any time.<br>Keep your files.</p></div>`,
};
for (const [name, body] of Object.entries(FRAMES)) page(name, 'Ring Appstore frame', body);
page('listing-sheet', 'Ring Appstore frames', `<div class="row5">${Object.values(FRAMES).join('')}</div>`);
page('listing-thumbnails', 'Frames at store size', `<div class="row5" style="gap:12px;padding:24px">${Object.values(FRAMES).map((f) => `<div style="width:171px;height:171px;overflow:hidden;border-radius:12px"><div style="zoom:.167">${f}</div></div>`).join('')}</div>`);

// Small stills for the motion preview. render.mjs saves them as assets/small/*.jpg.
for (const [name, img] of [['parcel', parcel()], ['porch', scene('porch')], ['car', scene('driveCar')], ['patio', scene('patio')], ['lawn', scene('lawn')]]) page(`scene-${name}`, name, img);

// ---- Icon and brand ----
page('app-icon', 'App icon', icon('width:1024px;border-radius:0'));
const swatch = (name, hex, dark = true) => `<div style="flex:1;height:150px;border-radius:20px;background:${hex};color:${dark ? '#fff' : 'var(--ink)'};padding:16px 18px;display:flex;flex-direction:column;justify-content:flex-end;box-shadow:inset 0 0 0 1px rgb(0 0 0 / .06)"><b style="font-size:18px">${name}</b><span style="font-size:15px">${hex}</span></div>`;
const card = (dark) => `<div style="display:flex;gap:14px;align-items:center;width:330px;padding:16px;border-radius:16px;background:${dark ? '#1b1d1c' : '#fff'};color:${dark ? '#fff' : '#111'};box-shadow:0 0 0 1px rgb(128 128 128 / .25)">${icon('width:54px;flex:none')}<div><b style="font-size:16px">Everkeep</b><p style="font-size:14px;line-height:18px;opacity:.75">Keep Ring clips past 180 days.</p></div></div>`;
const mark = (dark, style = '') => `<div style="display:flex;align-items:center;gap:18px;color:${dark ? '#fff' : 'var(--pine-900)'};${style}">${pineFlat('width:62px')}<span class="word" style="font-size:60px;line-height:64px">Everkeep</span></div>`;
page('brand-sheet', 'Brand', `<div style="width:1920px;height:1360px;padding:56px;display:grid;grid-template-columns:620px 1fr;grid-template-rows:620px 1fr;gap:40px;background:var(--ivory)">
${icon('width:620px;filter:drop-shadow(0 30px 40px rgb(5 42 28 / .35))')}
<div style="display:grid;grid-template-rows:1fr 1fr;gap:28px"><div class="vault" style="display:flex;align-items:center;padding:0 56px">${land({ w: 1148, h: 296, sky: 'night', horizon: 236, grovesize: 50, sun: [900, 120, 74], tree: { x: 900, y: 274, scale: 1.05 }, trees: [{ x: 720, y: 262, scale: 0.6 }, { x: 1050, y: 266, scale: 0.72 }] })}${mark(true)}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px"><div class="panel" style="display:grid;align-content:center;gap:26px;justify-items:center">${mark(false, 'zoom:.92')}<div style="display:flex;gap:26px;align-items:end;color:var(--pine-900)">${pineFlat('width:64px')}${pineFlat('width:40px;color:var(--green)')}${pineFlat('width:24px;color:var(--cedar)')}${pineFlat('width:16px')}</div></div>
<div class="panel" style="display:grid;align-content:center;justify-items:center;gap:18px">${card(false)}${card(true)}</div></div></div>
<div class="vault" style="border-radius:28px">${land({ w: 620, h: 588, sky: 'day', horizon: 496, grovesize: 54, sun: [500, 170, 70], trees: [{ x: 74, y: 540, scale: 0.7, count: 1, top: 110 }, { x: 188, y: 546, scale: 0.8, count: 2, top: 58 }, { x: 326, y: 552, scale: 0.92 }], tree: { x: 500, y: 560, scale: 1.08, count: 6, top: -190 } })}<div style="position:absolute;left:32px;top:28px;color:var(--pine-900)"><h1>It grows as you keep</h1></div></div>
<div style="display:grid;grid-template-rows:auto auto 1fr;gap:26px"><div style="display:flex;gap:14px">${swatch('Deep pine', '#052a1c')}${swatch('Pine', '#0f5139')}${swatch('Evergreen', '#1f9a62')}${swatch('New leaf', '#46cf8b', false)}${swatch('Lamplight', '#ffc24b', false)}${swatch('Cedar', '#a9562a')}${swatch('Ivory', '#fbf6ea', false)}</div>
<div style="display:flex;gap:26px;align-items:center;justify-content:space-between" class="panel">${[['', '', 'First clip'], ['7', 'days', 'First week'], ['1k', '', '1,000 clips'], ['180', 'days', 'Evergreen'], ['1', 'case', 'First case']].map(([f, l, t]) => `<div class="badge" style="font-size:17px">${badge(120, l, f)}${t}</div>`).join('')}</div>
<div style="display:grid;grid-template-columns:auto 1fr 300px;gap:30px;align-items:center"><div style="font:800 150px/140px var(--display);letter-spacing:-.05em;color:var(--pine-900)">Aa</div><div><p class="num" style="font-size:40px;line-height:44px;font-weight:800;letter-spacing:-.03em">Bricolage Grotesque</p><p style="font-size:24px;line-height:32px;margin-top:6px">Hanken Grotesk for everything small</p></div><div style="display:grid;gap:14px">${btn('Keep it')}${btn('Download case', 'gold')}</div></div></div></div>`);
