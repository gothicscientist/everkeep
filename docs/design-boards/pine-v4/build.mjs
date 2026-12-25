// Writes the mockup pages to html/. Run: node build.mjs && node render.mjs
import { URL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_GLOW, icon, pineFlat } from './pine.mjs';
import { land } from './land.mjs';
import { clip, ico, live, scene, tick } from './parts.mjs';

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

export const btn = (label, cls = '', style = '') => `<span class="btn ${cls}" style="${style}"><span>${label}</span></span>`;
export const parcel = (style = '') => scene('porch', { parcel: true, style });
export const pill = (label, kind = '') => `<span class="pill">${tick(kind)}${label}</span>`;
export const side = (on, tree = false) => `<nav class="side"><div class="brand">${icon('width:44px')}<span class="word">Everkeep</span></div>
<ul>${['Clips', 'Incidents', 'Settings'].map((item) => `<li${item === on ? ' class="on"' : ''}>${ico(item.toLowerCase())}${item}</li>`).join('')}</ul>
${land({ w: 216, h: 250, horizon: 206, grovesize: 40, ...(tree && { tree: { x: 108, y: 230, scale: 0.55 }, moon: [142, 128, 20] }) })}</nav>`;
export const tabs = (on) => `<div class="tabs">${['Clips', 'Incidents', 'Settings'].map((item) => `<span${item === on ? ' class="on"' : ''}>${ico(item.toLowerCase(), 'width:24px;height:24px')}${item}</span>`).join('')}</div>`;

// ---- Clips ----
export const GAP = '<div class="hatch">1:40 to 1:55</div>';
const CLIPS = [
  clip(scene('driveCar'), 'Driveway', '2:16 PM', 'busy'), clip(parcel(), 'Front Door', '2:14 PM', '', 'on'), clip(GAP, 'Garage offline', '1:40 PM', 'gap'),
  clip(scene('patio'), 'Backyard', '12:38 PM'), clip(scene('driveCar'), 'Driveway', '11:52 AM'), clip(scene('lawn'), 'Backyard', '10:07 AM'),
];
// pc: false is the version for Google Drive alone. See Board 003, section 9.
export const clipsDesktop = (extra = '', pc = true) => `<div class="desk">${side('Clips')}<main class="main">
<section class="vault" style="height:252px;padding:32px 36px;display:flex;flex-direction:column;justify-content:space-between">
${land({ w: 1168, h: 252, moon: [700, 84, 50], horizon: 208, grovesize: 44, tree: { x: 640, y: 240, scale: 0.94 } })}
<div><p class="num">11,418</p><p class="what" style="margin-top:6px">clips kept</p></div><div class="pills">${pc ? pill('This PC') : ''}${pill('Google Drive, 1 copying', 'busy')}</div>
<div style="position:absolute;right:36px;top:32px">${live()}</div><div style="position:absolute;right:36px;bottom:30px;text-align:right"><p class="num" style="font-size:40px;line-height:40px">3,026</p><p class="what" style="font-size:18px">past 180 days</p></div></section>${extra}
<div style="display:grid;grid-template-columns:1fr 520px;gap:28px;margin-top:22px"><section><div class="head" style="margin-bottom:14px"><h2>Today</h2><span class="sub">All cameras</span></div><div data-scroll style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${CLIPS.join('')}</div></section>
<aside class="panel" style="padding:14px 14px 20px;height:max-content"><div style="position:relative">${parcel('border-radius:12px')}<span class="play"></span></div>
<div style="padding:18px 10px 0"><h2>Doorbell</h2><p class="sub" style="margin-top:4px;font-size:16px">Front Door, 2:14 PM</p><p style="display:flex;align-items:center;gap:8px;margin:16px 0 26px;font-weight:700">${tick()}${pc ? 'Saved on PC and Drive' : 'Saved in Google Drive'}</p>
<div class="two">${btn(`${ico('down')}MP4`)}${btn(`${ico('plus')}Incident`, 'soft')}</div></div></aside></div></main></div>`;
page('clips-desktop', 'Clips', clipsDesktop());

export const clipsPhone = (drive, extra = '', pc = true) => `<div class="ph"><div class="top" style="height:324px">${land({ w: 390, h: 324, moon: [336, 124, 40], horizon: 262, grovesize: 38, tree: { x: 286, y: 300, scale: 0.88 } })}
<div style="position:relative;padding:24px 20px;color:#fff"><div class="brand">${icon('width:36px')}<span class="word" style="font-size:20px">Everkeep</span></div><p class="num" style="font-size:58px;line-height:54px;font-weight:800;letter-spacing:-.03em;margin-top:44px">11,418</p><p class="num" style="font-size:19px;font-weight:700;margin-top:4px">clips kept</p></div>
<div class="pills" style="position:absolute;left:20px;bottom:18px;display:grid;justify-items:start">${live('Saving')}<div class="pills">${pc ? pill('PC') : ''}${pill(pc ? 'Drive' : 'Google Drive', drive)}</div></div></div>
${extra}<div class="pad" data-scroll style="padding-top:20px;flex:1;min-height:0;overflow:hidden"><h2 style="margin-bottom:14px">Today</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:14px">${[clip(scene('driveCar'), 'Driveway', '2:16', drive), clip(parcel(), 'Front Door', '2:14'), clip(GAP, 'Garage', '1:40', 'gap'), clip(scene('patio'), 'Backyard', '12:38'), clip(scene('driveCar'), 'Driveway', '11:52'), clip(scene('lawn'), 'Backyard', '10:07')].join('')}</div></div>${tabs('Clips')}</div>`;
page('clips-phone', 'Clips', clipsPhone('busy'));

// ---- Incident. Timeline runs 1:30 to 2:30 PM. ----
const at = (min) => `${((min - 90) / 60) * 100}%`;
export const lane = (cam, clips, gap) => `<div class="lane"><span>${cam}</span>${clips.map(([m, img, cls = '']) => `<i class="${cls}" style="left:${at(m)}">${img}</i>`).join('')}${gap ? `<i class="no" style="left:${at(gap[0])};width:calc(${at(gap[1])} - ${at(gap[0])})">Offline</i>` : ''}</div>`;
const timeline = `<div class="time">${lane('Front Door', [[112, parcel()], [126, parcel()], [141, scene('porch')]])}${lane('Driveway', [[138, scene('driveCar')]])}${lane('Garage', [], [100, 115])}<div class="axis">${[['1:30 PM', 90], ['1:45', 105], ['2:00', 120], ['2:15', 135], ['2:30', 150]].map(([t, m]) => `<span style="left:${at(m)}">${t}</span>`).join('')}</div></div>`;
export const STORY = [
  ['1:52 PM', 'Parcel arrives', parcel()], ['2:06 PM', 'Still there', parcel()],
  ['2:18 PM', 'White car', scene('driveCar')], ['2:21 PM', 'Parcel gone', scene('porch')],
];
page('incident-desktop', 'Missing parcel', `<div class="desk">${side('Incidents', true)}<main class="main" style="padding:32px 40px 0">
<div class="head"><div><h1 style="font-size:44px;line-height:48px">Missing parcel</h1><p class="sub" style="font-size:17px;margin-top:4px">November 10, 1:30 to 2:30 PM</p></div>${btn(`${ico('down')}Download case`, 'gold')}</div>
<div style="margin:26px 0">${timeline}</div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:20px">${STORY.map(([t, note, img]) => clip(img, note, t)).join('')}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:26px"><div class="panel"><h2>Your note</h2><p style="font-size:17px;line-height:25px;margin-top:8px">Small brown box. Gone when I got home at 5:40 PM.</p></div>
<div class="panel" style="display:flex;align-items:center;gap:22px"><div style="display:grid;place-items:center;width:84px;height:84px;border-radius:18px;background:linear-gradient(#e2f6e8,#c4ead1);color:#14694a;flex:none">${ico('incidents', 'width:46px;height:46px')}</div><div><h2>4 clips + 1 summary</h2><p class="sub" style="font-size:17px;margin-top:4px">31 MB, ready to share</p></div></div></div></main></div>`);

page('incident-phone', 'Missing parcel', `<div class="ph"><div class="pad" style="padding-top:26px"><h1>Missing parcel</h1><p class="sub" style="margin-top:4px">Nov 10, 1:30 to 2:30 PM</p></div>
<div style="position:relative;margin-top:22px;padding:0 20px 0 50px;display:grid;gap:12px"><i style="position:absolute;left:30px;top:20px;bottom:20px;width:4px;border-radius:2px;background:linear-gradient(#b43c14,#46cf8b 18%,#1f9a62)"></i>
${[['1:40 PM', 'Garage offline', '<div class="hatch" style="height:100%"></div>', 'gap'], ...STORY].map(([t, note, img, kind]) => `<div class="item" style="position:relative;padding:8px;min-height:0;overflow:visible">${tick(kind ?? '', 'position:absolute;left:-32px')}<div style="width:142px;height:80px;border-radius:10px;overflow:hidden">${img}</div><div><b>${note}</b><p class="sub" style="font-size:15px;line-height:20px">${t}</p></div></div>`).join('')}</div>
<div class="end"><p class="sub" style="text-align:center;font-weight:600;font-size:15px">4 clips + 1 summary, 31 MB</p>${btn(`${ico('down')}Download case`, 'gold')}</div></div>`);

// ---- First run ----
export const steps = (count) => `<div class="steps">${[1, 2, 3].map((i) => `<i${i <= count ? ' class="on"' : ''}></i>`).join('')}</div>`;
export const cam = (name, kind = '') => `<li class="item"><b>${name}</b>${kind === 'lock' ? `<span style="color:var(--cedar)">${ico('lock')}</span>` : tick(kind)}</li>`;
export const pickHome = (pc = true) => `${steps(2)}<div class="pad" style="padding-top:40px"><h1>${pc ? 'Pick a home' : 'Connect Google Drive'}</h1>${pc ? '' : '<p class="sub" style="margin-top:8px">Your clips are saved there, as plain video files.</p>'}<div class="list" style="margin-top:30px;gap:16px">
<div class="opt on"><div class="art">${ico('cloud', 'width:46px;height:46px;color:#14694a')}</div><div><h2>Google Drive</h2><p class="sub">Ready in a minute</p></div>${tick()}</div>
${pc ? `<div class="opt"><div class="art" style="background:linear-gradient(#ffe9b0,#ffd170)">${ico('pc', 'width:46px;height:46px;color:#7a4110')}</div><div><h2>PC or NAS</h2><p class="sub">We’ll email a link</p></div></div>` : ''}</div></div>
<div class="top" style="flex:1;margin-top:24px">${land({ w: 390, h: 300, sky: 'day', horizon: 170, grovesize: 44, tree: { x: 195, y: 212, scale: 0.72 } }).replace('class="land', 'style="-webkit-mask:linear-gradient(transparent,#000 24%)" class="land')}<div class="end" style="position:absolute;left:0;right:0;bottom:0">${btn('Connect Google Drive')}</div></div>`;
const RUN = {
  'first-run-1-linked': ['1. Linked', `${steps(1)}<div class="top" style="height:236px;margin:18px 20px 0;border-radius:24px">${land({ w: 350, h: 236, sky: 'day', moon: [222, 78, 32], horizon: 186, grovesize: 34, tree: { x: 175, y: 220, scale: 0.82 } })}</div>
<div class="pad" style="padding-top:24px"><h1>5 cameras linked</h1><ul class="list" style="margin-top:18px">${cam('Front Door')}${cam('Driveway')}${cam('Backyard')}${cam('Garage')}${cam('Side Gate', 'lock')}</ul></div><div class="end">${btn('Continue')}</div>`],
  'first-run-2-encryption': ['Only if a camera is encrypted', `${steps(1)}<div class="pad" style="padding-top:44px"><div style="display:grid;place-items:center;width:92px;height:92px;border-radius:26px;background:linear-gradient(#f3bd7c,#c9773a);color:#4c230d;box-shadow:0 6px 0 #8a4720,0 16px 24px -8px rgb(111 53 23 / .5)">${ico('lock', 'width:48px;height:48px')}</div>
<h1 style="margin-top:30px">Side Gate is encrypted</h1><p class="sub" style="margin-top:8px">Everkeep can’t read its video.</p>
<div class="list" style="margin-top:28px;gap:14px"><div class="panel"><h2>Keep encryption</h2><p class="sub" style="margin-top:4px">Skipping it here won’t stop its $2.99. Remove it in Ring My Apps.</p></div><div class="panel"><h2>Save this camera</h2><p class="sub" style="margin-top:4px">Change encryption in the Ring app. It’s less private.</p></div></div></div>
<div class="end">${btn('Continue with 4 cameras')}<span class="txt">Open Ring My Apps</span></div>`],
  'first-run-3-destination': ['2. Pick a home', pickHome()],
  'first-run-4-first-clip': ['3. First clip', `<div class="top" style="height:844px;color:#fff">${land({ w: 390, h: 844, moon: [262, 232, 72], horizon: 436, grovesize: 50, tree: { x: 195, y: 482, scale: 1.34 }, glow: [195, 330] })}
<div style="position:absolute;left:20px;right:20px;top:44px;text-align:center"><h1 style="font-size:42px;line-height:44px">First clip saved</h1></div>
<div style="position:absolute;left:36px;right:36px;top:508px">${clip(parcel(), 'Front Door', '2:14 PM', '', 'new')}</div>
<div class="end" style="position:absolute;left:0;right:0;bottom:0">${btn('Watch it', 'gold')}</div></div>`],
  'plan': ['Settings, plan', `<div class="top" style="height:300px">${land({ w: 390, h: 300, moon: [250, 92, 44], horizon: 236, grovesize: 42, tree: { x: 195, y: 274, scale: 0.98 } })}</div>
<div class="pad" style="padding-top:28px"><h2 style="color:#147a4c;margin-bottom:6px">Automatic backup</h2><h1>$11.96 a month</h1><p class="sub" style="margin-top:4px">4 cameras at $2.99</p><ul class="list" style="margin-top:22px"><li class="item"><b>Active</b>${tick()}</li><li class="item"><b>Paid through</b><span class="sub">Dec 12, 2027</span></li></ul><p class="sub" style="margin-top:22px">Cancel in Ring My Apps and saving goes on through Dec 12, 2027. Your files stay yours.</p></div>
<div class="end">${btn('Open Ring My Apps')}</div>`],
};
for (const [name, [title, body]] of Object.entries(RUN)) page(name, title, `<div class="ph">${body}</div>`);
page('first-run-sheet', 'First run', `<div class="sheet">${Object.values(RUN).map(([title, body]) => `<figure><h2 style="margin-bottom:24px">${title}</h2><div class="ph">${body}</div></figure>`).join('')}</div>`);

// ---- Ring Appstore frames. The ridges join up from one frame to the next. ----
const F = (i, options) => land({ w: 1024, h: 1024, from: i * 1024, horizon: 850, grovesize: 110, ...options });
const big = (label, kind = '') => `<span style="display:inline-flex;align-items:center;gap:18px;height:88px;padding:0 34px 0 18px;border-radius:44px;background:var(--card);color:var(--ink);font:700 42px/50px var(--display);letter-spacing:-.02em;box-shadow:0 20px 40px -10px rgb(3 27 18 / .5)">${tick(kind, 'width:54px;height:54px')}${label}</span>`;
const clipBig = (img, name, when, w, style) => `<div style="position:absolute;width:${w}px;${style}"><div style="zoom:${(w / 300).toFixed(3)}">${clip(img, name, when)}</div></div>`;
export const phone = (name, zoom, style) => `<div class="device" data-scroll style="zoom:${zoom};${style}">${name}</div>`;
const old = (img, label, style, lit = false) => `<div style="position:absolute;${style};border-radius:26px;overflow:hidden;background:var(--card);color:var(--ink);box-shadow:${lit ? '0 0 0 8px #a9ffd8,0 0 90px 10px rgb(95 239 174 / .6)' : '0 24px 44px -10px rgb(3 27 18 / .6)'}">${img}<p style="padding:${lit ? '14px 26px 18px' : '8px 18px 12px'};font:700 ${lit ? 50 : 38}px/1.1 var(--display);letter-spacing:-.02em">${label}</p></div>`;
export const savesItself = (pc = true) => `<div class="fr ink">${F(1, { sky: 'day', horizon: 900, trees: [{ x: 112, y: 1000, scale: 1.3 }, { x: 912, y: 1000, scale: 1.3 }] })}<h1 style="right:60px;text-align:center">Saves itself.</h1>${phone(clipsPhone('', '', pc), 1.42, 'left:166px;top:172px')}
${pc ? `<div style="position:absolute;left:44px;top:560px">${big('PC')}</div><div style="position:absolute;right:32px;top:700px">${big('Drive')}</div>` : `<div style="position:absolute;right:32px;top:640px">${big('Google Drive')}</div>`}</div>`;
const FRAMES = {
  'listing-1-own-your-footage': `<div class="fr">${F(0, { moon: [862, 524, 142], tree: { x: 722, y: 984, scale: 2.6 } })}<h1>Own your<br>Ring footage.</h1>${clipBig(parcel(), 'Front Door', '2:14 PM', 500, 'left:56px;top:500px;transform:rotate(-4deg)')}</div>`,
  'listing-2-saves-itself': savesItself(),
  // A rail of time: two real clips, Ring's limit between them, and the pine at the end.
  'listing-3-outlives-180-days': `<div class="fr">${F(2, { moon: [858, 186, 116], horizon: 930, glow: [700, 560] })}<h1 style="font-size:136px;line-height:130px">Outlives<br>180 days.</h1>
${old(scene('driveCar'), '30 days old', 'left:60px;top:470px;width:306px')}${old(parcel(), '245 days old', 'left:466px;top:384px;width:498px', true)}
<i style="position:absolute;left:408px;top:384px;height:464px;border-left:8px dashed #fff"></i><i style="position:absolute;left:60px;top:772px;width:356px;height:16px;border-radius:8px;background:rgb(255 255 255 / .38)"></i><i style="position:absolute;left:412px;top:768px;width:470px;height:24px;border-radius:12px;background:linear-gradient(90deg,#5fefae,#d9fff0);box-shadow:0 0 44px 12px rgb(95 239 174 / .7)"></i>
<span style="position:absolute;left:846px;top:714px;display:grid;place-items:center;width:132px;height:132px;border-radius:50%;background:#f8fffb;color:var(--pine-900);box-shadow:0 0 60px 16px rgb(150 255 210 / .75)">${pineFlat('width:72px')}</span>
<p style="position:absolute;left:232px;width:360px;text-align:center;top:864px;font:700 52px/58px var(--display);letter-spacing:-.02em">Ring’s limit</p><p style="position:absolute;right:44px;top:864px;font:700 52px/58px var(--display);letter-spacing:-.02em;color:#a9ffd8">Still yours</p></div>`,
  'listing-4-whole-case': `<div class="fr">${F(3, { sky: 'dawn', moon: [908, 128, 74], horizon: 850, trees: [{ x: 110, y: 1000, scale: 1.25 }, { x: 914, y: 1000, scale: 1.25 }] })}<h1>One tap.<br>Whole case.</h1>
<div style="position:absolute;left:60px;top:392px;width:904px"><div style="zoom:1.5;display:grid;grid-template-columns:1fr 1fr;gap:14px">${[STORY[0], STORY[3]].map(([t, note, img]) => clip(img, note, t)).join('')}</div></div>
<div style="position:absolute;left:180px;right:180px;top:778px"><div style="zoom:2">${btn(`${ico('down', 'width:24px;height:24px')}Download case`, 'gold')}</div></div></div>`,
  'listing-5-price': `<div class="fr">${F(4, { moon: [872, 508, 136], tree: { x: 740, y: 980, scale: 2.6 }, trees: [{ x: 390, y: 950, scale: 0.95 }, { x: 160, y: 972, scale: 1.25 }] })}<h1 style="font-size:280px;line-height:250px;left:52px">$2.99</h1><p style="position:absolute;left:62px;top:326px;font:700 62px/68px var(--display);letter-spacing:-.03em">per camera,<br>per month</p><p style="position:absolute;left:62px;top:490px;font:700 40px/50px var(--display);color:#a9ffd8;letter-spacing:-.02em">Cancel any time.<br>Keep your files.</p></div>`,
};
for (const [name, body] of Object.entries(FRAMES)) page(name, 'Ring Appstore frame', body);
page('listing-sheet', 'Ring Appstore frames', `<div class="row5">${Object.values(FRAMES).join('')}</div>`);
page('listing-thumbnails', 'Frames at store size', `<div class="row5" style="gap:12px;padding:24px">${Object.values(FRAMES).map((f) => `<div style="width:171px;height:171px;overflow:hidden;border-radius:12px"><div style="zoom:.167">${f}</div></div>`).join('')}</div>`);

// Small stills for the motion preview. render.mjs saves them as assets/small/*.jpg.
for (const [name, img] of [['parcel', parcel()], ['porch', scene('porch')], ['car', scene('driveCar')], ['patio', scene('patio')], ['lawn', scene('lawn')]]) page(`scene-${name}`, name, img);

// ---- Icon and brand ----
page('app-icon', 'App icon', icon('width:1024px;border-radius:0'));
const swatch = (name, hex, dark = true) => `<div style="flex:1;height:150px;border-radius:20px;background:${hex};color:${dark ? '#fff' : 'var(--ink)'};padding:16px 18px;display:flex;flex-direction:column;justify-content:flex-end;box-shadow:inset 0 0 0 1px rgb(0 0 0 / .06)"><b style="font-size:18px">${name}</b><span style="font-size:15px">${hex}</span></div>`;
export const card = (dark, glow = DEFAULT_GLOW) => `<div style="display:flex;gap:14px;align-items:center;width:330px;padding:16px;border-radius:16px;background:${dark ? '#1b1d1c' : '#fff'};color:${dark ? '#fff' : '#111'};box-shadow:0 0 0 1px rgb(128 128 128 / .25)">${icon('width:54px;flex:none', glow)}<div><b style="font-size:16px">Everkeep</b><p style="font-size:14px;line-height:18px;opacity:.75">Keep camera clips past 180 days.</p></div></div>`;
const mark = (dark, style = '') => `<div style="display:flex;align-items:center;gap:18px;color:${dark ? '#fff' : 'var(--pine-900)'};${style}">${pineFlat('width:62px')}<span class="word" style="font-size:60px;line-height:64px">Everkeep</span></div>`;
page('brand-sheet', 'Brand', `<div style="width:1920px;height:1360px;padding:56px;display:grid;grid-template-columns:620px 1fr;grid-template-rows:620px 1fr;gap:40px;background:var(--ivory)">
${icon('width:620px;filter:drop-shadow(0 30px 40px rgb(5 42 28 / .35))')}
<div style="display:grid;grid-template-rows:1fr 1fr;gap:28px"><div class="vault" style="display:flex;align-items:center;padding:0 56px">${land({ w: 1148, h: 296, horizon: 236, grovesize: 50, moon: [972, 98, 56], tree: { x: 900, y: 280, scale: 1.05 }, trees: [{ x: 730, y: 270, scale: 0.6 }, { x: 1060, y: 274, scale: 0.7 }] })}${mark(true)}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px"><div class="panel" style="display:grid;align-content:center;gap:26px;justify-items:center">${mark(false, 'zoom:.92')}<div style="display:flex;gap:26px;align-items:end;color:var(--pine-900)">${pineFlat('width:64px')}${pineFlat('width:40px;color:var(--green)')}${pineFlat('width:24px;color:#14694a')}${pineFlat('width:16px')}</div></div>
<div class="panel" style="display:grid;align-content:center;justify-items:center;gap:18px">${card(false)}${card(true)}</div></div></div>
<div class="vault" style="border-radius:28px">${land({ w: 620, h: 588, horizon: 496, grovesize: 54, moon: [412, 214, 78], tree: { x: 310, y: 572, scale: 1.72 }, glow: [310, 460] })}<div style="position:absolute;left:32px;right:32px;top:28px;display:flex;justify-content:space-between;align-items:center"><h1>Glows while it saves</h1>${live('Saving')}</div></div>
<div style="display:grid;grid-template-rows:auto auto 1fr;gap:26px"><div style="display:flex;gap:14px">${swatch('Deep pine', '#052a1c')}${swatch('Pine', '#0f5139')}${swatch('Evergreen', '#1f9a62')}${swatch('New leaf', '#46cf8b', false)}${swatch('Aurora', '#7dffc4', false)}${swatch('Moon', '#ffffff', false)}${swatch('Gold', '#ffc24b', false)}${swatch('Ivory', '#fbf6ea', false)}</div>
<div style="display:grid;grid-template-columns:300px 1fr;gap:26px;align-items:center"><div>${clip(parcel(), 'Front Door', '2:14 PM', '', 'new')}</div><div class="vault" style="border-radius:20px;height:100%;padding:0 34px;display:grid;grid-template-columns:auto 1fr auto auto;align-content:center;gap:34px 22px;background:linear-gradient(var(--pine-800),var(--pine-900));font:700 20px/26px var(--display)">${[[live('Saving new clips'), 'Live'], [pill('Saved'), 'On PC or Drive'], [pill('Copying', 'busy'), 'On its way'], [pill('Offline', 'gap'), 'Not saved']].map(([p, t]) => `<div style="font:700 16px/20px 'Hanken Grotesk'">${p}</div><div style="align-self:center">${t}</div>`).join('')}</div></div>
<div style="display:grid;grid-template-columns:auto 1fr 300px;gap:30px;align-items:center"><div style="font:800 150px/140px var(--display);letter-spacing:-.05em;color:var(--pine-900)">Aa</div><div><p class="num" style="font-size:40px;line-height:44px;font-weight:800;letter-spacing:-.03em">Bricolage Grotesque</p><p style="font-size:24px;line-height:32px;margin-top:6px">Hanken Grotesk for everything small</p></div><div style="display:grid;gap:14px">${btn('Keep it')}${btn('Download case', 'gold')}</div></div></div></div>`);

// ---- Four glows to choose from ----
const GLOW_NAMES = [['moonlight', 'A', 'Moonlight'], ['aurora', 'B', 'Aurora'], ['star', 'C', 'North star'], ['fireflies', 'D', 'Fireflies']];
page('logo-options', 'Pick a glow', `<div style="width:1920px;height:940px;padding:56px;display:grid;grid-template-columns:repeat(4,1fr);gap:40px;background:var(--ivory)">${GLOW_NAMES.map(([glow, letter, name]) => `<div>${icon('width:422px;filter:drop-shadow(0 24px 30px rgb(5 42 28 / .35))', glow)}
<div style="display:flex;align-items:center;gap:14px;margin:34px 0 26px;height:44px"><h1 style="font-size:40px;line-height:44px"><span style="color:#147a4c">${letter}</span> ${name}</h1>${glow === DEFAULT_GLOW ? `<span style="display:inline-flex;align-items:center;gap:8px;font:700 18px/24px var(--display);color:#147a4c;margin-left:auto">${tick()}Our pick</span>` : ''}</div>
<div style="display:grid;gap:16px">${card(false, glow)}${card(true, glow)}</div><div style="display:flex;align-items:center;gap:20px;margin-top:26px">${[96, 48, 32, 20].map((size) => icon(`width:${size}px`, glow)).join('')}</div></div>`).join('')}</div>`);
