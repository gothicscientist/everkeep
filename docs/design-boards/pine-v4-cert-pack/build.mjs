// Builds Board 006 strict-CSP HTML pages for:
// - Ring Appstore Listing Conversion Pack v2 (Variant A: Ownership/180-day lead; Variant B: Plain MP4 + Clear Record lead)
// - PC/NAS Swap Frames (gated behind Ring Q#1 written approval per DEC-005)
// - Store Grid Legibility Proof (54px icon cards on light/dark, 160px mobile grid, 320px detail strip)
// - Production motion-app.css state showcase + strict-CSP headless Chrome verification harness
// Run: node build.mjs && node render.mjs

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { land } from '../pine-v4/land.mjs';
import { clip, ico, live, scene, tick } from '../pine-v4/parts.mjs';
import { icon, pineFlat } from '../pine-v4/pine.mjs';

const out = new URL('./html/', import.meta.url);
mkdirSync(out, { recursive: true });

// Embed self-hosted WOFF2 fonts in font.css so headless Chrome loads them cleanly on file:// URLs.
const face = (family, file, weights) => `@font-face { font-family: "${family}"; src: url("data:font/woff2;base64,${readFileSync(new URL(`../pine-v4/assets/${file}.woff2`, import.meta.url)).toString('base64')}") format("woff2"); font-weight: ${weights}; }\n`;
writeFileSync(
  new URL('font.css', out),
  face('Hanken Grotesk', 'hanken-grotesk', '400 700') + face('Bricolage Grotesque', 'bricolage-grotesque', '600 800'),
);

// Fix relative image paths in pine-v4 scene() SVGs: html/ is two levels below pine-v4/assets/.
const photo = (name, opts) => scene(name, opts).replace('../assets/', '../../pine-v4/assets/');
const parcel = () => photo('porch', { parcel: true });

const page = (name, title, body, { includeMockupApp = true, extraCss = [] } = {}) => {
  const links = [
    '<link rel="stylesheet" href="font.css">',
    ...(includeMockupApp ? ['<link rel="stylesheet" href="../../pine-v4/app.css">'] : []),
    ...extraCss.map((href) => `<link rel="stylesheet" href="${href}">`),
    '<link rel="stylesheet" href="../cert-pack.css">',
  ].join('');
  const cleanBody = body.replaceAll(' style=""', '');
  writeFileSync(
    new URL(`${name}.html`, out),
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self' data:; img-src 'self' data:;">`
    + `<title>${title}</title>${links}</head><body>${cleanBody}</body></html>\n`,
  );
};

// Reusable pieces (zero inline style attributes; pure class-based CSP compliance)
const btn = (label, cls = '') => `<span class="btn ${cls}"><span>${label}</span></span>`;
const pill = (label, kind = '') => `<span class="pill">${tick(kind)}${label}</span>`;
const bigPill = (label, cls = '') => `<div class="${cls}"><span class="big-pill">${tick()}${label}</span></div>`;

const GAP = '<div class="hatch">1:40 to 1:55</div>';

const clipsPhone = (pc = false) => {
  const pills = pc ? `${pill('This PC')}${pill('Google Drive')}` : pill('Google Drive');
  const cards = [
    clip(photo('driveCar'), 'Driveway', '2:16', 'busy'),
    clip(parcel(), 'Front Door', '2:14'),
    clip(GAP, 'Garage', '1:40', 'gap'),
    clip(photo('patio'), 'Backyard', '12:38'),
    clip(photo('driveCar'), 'Driveway', '11:52'),
    clip(photo('lawn'), 'Backyard', '10:07'),
  ].join('');
  return `<div class="ph"><div class="top ph-top">${land({ w: 390, h: 324, moon: [336, 124, 40], horizon: 262, grovesize: 38, tree: { x: 286, y: 300, scale: 0.88 } })}
<div class="ph-head"><div class="brand ph-brand-ico">${icon()}<span class="word ph-word">Everkeep</span></div><p class="num ph-num">11,418</p><p class="num ph-what">clips kept</p></div>
<div class="pills ph-pills">${live('Saving')}<div class="pills">${pills}</div></div></div>
<div class="pad ph-pad" data-scroll><h2 class="ph-h2">Today</h2><div class="ph-grid">${cards}</div></div>
<div class="tabs ph-tab-ico"><span class="on">${ico('clips')}Clips</span><span>${ico('incidents')}Incidents</span><span>${ico('settings')}Settings</span></div></div>`;
};

// Note: clipsPhone above uses layout inline styles inside the mockup phone chrome;
// for the strict-CSP motion-app-test.html we keep ZERO inline styles anywhere.
const F = (i, options) => land({ w: 1024, h: 1024, from: i * 1024, horizon: 850, grovesize: 110, ...options });

// =========================================================================
// 1. VARIANT A — Ownership / 180-Day Loss-Aversion Lead (Drive-only default)
// =========================================================================
const variantA = {
  'variant-a-1-outlives-180': `<div class="fr">${F(0, { moon: [864, 178, 114], horizon: 930, glow: [704, 560] })}
    <h1 class="h-lg">Keep past<br>180 days.</h1>
    <div class="age-card old-faded">${photo('driveCar')}<p class="age-lbl">30 days old</p></div>
    <div class="age-card kept-lit">${parcel()}<p class="age-lbl"><span>245 days old</span></p></div>
    <i class="cut-line"></i><i class="rail-muted"></i><i class="rail-live"></i>
    <span class="pine-seal">${pineFlat()}</span>
    <p class="rail-label-left">180-day limit</p>
    <p class="rail-label-right">Still yours</p>
  </div>`,

  'variant-a-2-saves-drive': `<div class="fr ink">${F(1, { sky: 'day', horizon: 900, trees: [{ x: 112, y: 1000, scale: 1.3 }, { x: 912, y: 1000, scale: 1.3 }] })}
    <h1 class="h-center">Saves itself.</h1>
    <div class="device phone-stage" data-scroll>${clipsPhone(false)}</div>
    ${bigPill('Google Drive', 'pill-drive-solo')}
  </div>`,

  'variant-a-3-plain-mp4': `<div class="fr">${F(2, { moon: [880, 152, 92], horizon: 910, tree: { x: 868, y: 996, scale: 1.9 } })}
    <h1 class="h-lg">Plain MP4s.<br>Yours to keep.</h1>
    <div class="mp4-stack">
      <div class="mp4-row lit"><div class="mp4-thumb">${parcel()}</div><div class="mp4-info"><p class="mp4-name">Front_Door_2027-11-10.mp4</p><p class="mp4-meta">2:14 PM · 8.4 MB · Saved in Google Drive</p></div><span class="mp4-ext">MP4</span></div>
      <div class="mp4-row"><div class="mp4-thumb">${photo('driveCar')}</div><div class="mp4-info"><p class="mp4-name">Driveway_2027-11-10.mp4</p><p class="mp4-meta">2:18 PM · 11.2 MB · Saved in Google Drive</p></div><span class="mp4-ext">MP4</span></div>
      <div class="mp4-row"><div class="mp4-thumb">${photo('patio')}</div><div class="mp4-info"><p class="mp4-name">Backyard_2027-11-10.mp4</p><p class="mp4-meta">12:38 PM · 6.7 MB · Saved in Google Drive</p></div><span class="mp4-ext">MP4</span></div>
    </div>
    <div class="mp4-path-pill">${tick()}Google Drive / Everkeep</div>
  </div>`,

  'variant-a-4-whole-case': `<div class="fr">${F(3, { sky: 'dawn', moon: [908, 128, 74], horizon: 850, trees: [{ x: 110, y: 1000, scale: 1.25 }, { x: 914, y: 1000, scale: 1.25 }] })}
    <h1 class="h-lg">One tap.<br>Whole case.</h1>
    <div class="case-cards">
      <div class="case-mini-clip">${parcel()}<div class="cap"><b>Front Door</b><span class="when">1:52 PM</span></div></div>
      <div class="case-mini-gap"><span class="gap-tag">1:40 – 1:55</span><b>Garage offline</b></div>
    </div>
    <div class="case-pdf-card">
      <div class="case-pdf-top"><b>Clear record</b><span class="case-pdf-badge">PDF + ZIP</span></div>
      <div class="case-pdf-lines">
        <div class="case-pdf-line"><b>Clips</b><span>4 plain MP4s</span></div>
        <div class="case-pdf-line"><b>Cameras</b><span>3 synced</span></div>
        <div class="case-pdf-line"><b>Offline gap</b><span>15 min noted</span></div>
        <div class="case-pdf-line"><b>File check</b><span>SHA-256</span></div>
      </div>
      <div class="case-pdf-hash">sha256: 9f4c…e21a</div>
    </div>
    <div class="case-cta"><div class="case-cta-zoom">${btn(`${ico('down')}Download case`, 'gold')}</div></div>
  </div>`,

  'variant-a-5-price': `<div class="fr">${F(4, { moon: [872, 508, 136], tree: { x: 740, y: 980, scale: 2.6 }, trees: [{ x: 390, y: 950, scale: 0.95 }, { x: 160, y: 972, scale: 1.25 }] })}
    <h1 class="h-price">$2.99</h1>
    <p class="price-sub">per camera,<br>per month</p>
    <p class="price-keep">Cancel any time.<br>Keep your files.</p>
  </div>`,
};

// =========================================================================
// 2. VARIANT B — Plain MP4 + Incident Clear-Record Lead (Drive-only default)
// =========================================================================
const variantB = {
  'variant-b-1-plain-mp4-lead': `<div class="fr">${F(0, { moon: [864, 494, 138], tree: { x: 736, y: 984, scale: 2.55 } })}
    <h1 class="h-lg">Plain MP4s.<br>Yours to keep.</h1>
    <div class="mp4-hero-clip">${parcel()}<div class="mp4-cap"><b>Front Door</b><span class="mp4-badge">.MP4</span></div></div>
    <div class="mp4-path-pill">${tick()}Saved in Google Drive</div>
  </div>`,

  'variant-b-2-clear-record': variantA['variant-a-4-whole-case'],

  'variant-b-3-outlives-180': `<div class="fr">${F(2, { moon: [872, 174, 108], horizon: 930, glow: [700, 560] })}
    <h1 class="h-lg">Outlives<br>180 days.</h1>
    <div class="hero-stat-card"><p class="hero-stat-num">3,026</p><p class="hero-stat-lbl">clips past<br>180 days</p></div>
    <div class="age-card kept-lit">${parcel()}<p class="age-lbl"><span>245 days old</span>${tick()}</p></div>
    <p class="rail-label-right">Still in Drive</p>
  </div>`,

  'variant-b-4-saves-drive': `<div class="fr ink">${F(1, { sky: 'day', horizon: 900, trees: [{ x: 112, y: 1000, scale: 1.3 }, { x: 912, y: 1000, scale: 1.3 }] })}
    <h1 class="h-center">Auto-saved.</h1>
    <div class="device phone-stage" data-scroll>${clipsPhone(false)}</div>
    ${bigPill('Google Drive', 'pill-drive-solo')}
  </div>`,

  'variant-b-5-price': variantA['variant-a-5-price'],
};

// =========================================================================
// 3. PC / NAS SWAP FRAMES (Gated behind Ring Q#1 written approval, DEC-005)
// =========================================================================
const swapPcNas = {
  'swap-pc-nas-saves': `<div class="fr ink">${F(1, { sky: 'day', horizon: 900, trees: [{ x: 112, y: 1000, scale: 1.3 }, { x: 912, y: 1000, scale: 1.3 }] })}
    <h1 class="h-center">PC, NAS &amp; Drive.</h1>
    <div class="device phone-stage" data-scroll>${clipsPhone(true)}</div>
    ${bigPill('PC / NAS', 'pill-pc-left')}
    ${bigPill('Google Drive', 'pill-drive-right')}
  </div>`,

  'swap-pc-nas-plain-mp4': `<div class="fr">${F(2, { moon: [880, 152, 92], horizon: 910, tree: { x: 868, y: 996, scale: 1.9 } })}
    <h1 class="h-lg">On your own<br>PC or NAS.</h1>
    <div class="mp4-stack">
      <div class="mp4-row lit"><div class="mp4-thumb">${parcel()}</div><div class="mp4-info"><p class="mp4-name">D:\\Everkeep\\Front_Door_1414.mp4</p><p class="mp4-meta">2:14 PM · 8.4 MB · PC + Google Drive</p></div><span class="mp4-ext">MP4</span></div>
      <div class="mp4-row"><div class="mp4-thumb">${photo('driveCar')}</div><div class="mp4-info"><p class="mp4-name">D:\\Everkeep\\Driveway_1418.mp4</p><p class="mp4-meta">2:18 PM · 11.2 MB · PC + Google Drive</p></div><span class="mp4-ext">MP4</span></div>
      <div class="mp4-row"><div class="mp4-thumb">${photo('patio')}</div><div class="mp4-info"><p class="mp4-name">D:\\Everkeep\\Backyard_1238.mp4</p><p class="mp4-meta">12:38 PM · 6.7 MB · PC + Google Drive</p></div><span class="mp4-ext">MP4</span></div>
    </div>
    <div class="mp4-path-pill">${tick()}This PC / NAS + Drive</div>
  </div>`,
};

for (const [name, body] of Object.entries({ ...variantA, ...variantB, ...swapPcNas })) {
  page(name, name, body);
}

// Contact sheets for Variant A, Variant B, and PC/NAS Swaps
const contactSheet = (title, badge, badgeCls, entries) => `<div class="sheet-5up">
  <div class="board-head"><div><h1>${title}</h1><p>1024 × 1024 PNGs · Under 2 MB each · Pine v4 Aurora · Zero caveat walls · Zero gamification</p></div><span class="badge-pill ${badgeCls}">${badge}</span></div>
  <div class="sheet-5up-row">${entries.map(([lbl, sub, html]) => `<div class="sheet-frame-col"><div class="sheet-frame-lbl"><b>${lbl}</b><span>${sub}</span></div><div class="sheet-frame-box">${html}</div></div>`).join('')}</div>
</div>`;

page('variant-a-sheet', 'Variant A — 180-Day Ownership Lead', contactSheet(
  'Listing Pack v2 — Variant A (180-Day Ownership Lead)',
  'Drive-Only Default (DEC-005)',
  '',
  [
    ['Frame 1 · Loss aversion', 'Keep clips past 180 days', variantA['variant-a-1-outlives-180']],
    ['Frame 2 · Automatic', 'Saves itself to Drive', variantA['variant-a-2-saves-drive']],
    ['Frame 3 · No lock-in', 'Plain MP4s, yours', variantA['variant-a-3-plain-mp4']],
    ['Frame 4 · Differentiation', 'One tap, whole case', variantA['variant-a-4-whole-case']],
    ['Frame 5 · Clear price', '$2.99 / cam / mo', variantA['variant-a-5-price']],
  ],
));

page('variant-b-sheet', 'Variant B — Plain MP4 + Clear Record Lead', contactSheet(
  'Listing Pack v2 — Variant B (Plain MP4 + Clear-Record Lead)',
  'Drive-Only Default (DEC-005)',
  '',
  [
    ['Frame 1 · File ownership', 'Plain MP4s, yours', variantB['variant-b-1-plain-mp4-lead']],
    ['Frame 2 · Clear record', 'One tap, whole case', variantB['variant-b-2-clear-record']],
    ['Frame 3 · Past 180 days', '3,026 clips past limit', variantB['variant-b-3-outlives-180']],
    ['Frame 4 · Auto-saved', 'Live Google Drive', variantB['variant-b-4-saves-drive']],
    ['Frame 5 · Clear price', '$2.99 / cam / mo', variantB['variant-b-5-price']],
  ],
));

page('swap-pc-nas-sheet', 'PC / NAS Swap Frames (Gated)', contactSheet(
  'PC / NAS Swap Frames — Ready for Ring Q#1 Written Approval',
  'GATED: Off by default (COMPANION_ENABLED=false)',
  'gated',
  [
    ['Swap for Frame 2 / 4', 'PC, NAS & Drive pills', swapPcNas['swap-pc-nas-saves']],
    ['Swap for Frame 3 / 1', 'Local folder D:\\Everkeep + Drive', swapPcNas['swap-pc-nas-plain-mp4']],
  ],
));

// =========================================================================
// 4. STORE GRID LEGIBILITY PROOF (54px icon, 160px mobile grid, 320px detail)
// =========================================================================
const compIconSvg = {
  cloud: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.3 4.4 4.4 0 0 0 7 18z"/></svg>',
  cam: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><rect x="3" y="7" width="12" height="10" rx="2"/><path d="m15 11 6-3v8l-6-3"/></svg>',
  grid: '<svg width="28" height="28" viewBox="0 0 24 24" fill="#667085"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
};

const browseCards = () => `
  <div class="store-card ours"><div class="store-icon-54">${icon()}</div><div class="store-card-txt"><b>Everkeep</b><small>Keep camera clips past 180 days as plain MP4 files.</small><p class="store-card-price">$2.99 / month / device</p></div></div>
  <div class="store-card"><div class="comp-icon c1">${compIconSvg.cloud}</div><div class="store-card-txt"><b>Competitor A (generic blue cloud)</b><small>Cloud camera clip storage &amp; web portal.</small><p class="store-card-price">$2.99 / month / device</p></div></div>
  <div class="store-card"><div class="comp-icon c2">${compIconSvg.cam}</div><div class="store-card-txt"><b>Competitor B (flat grey camera)</b><small>Archive motion clips to cloud vault.</small><p class="store-card-price">$1.99 / month / device</p></div></div>
  <div class="store-card"><div class="comp-icon c3">${compIconSvg.grid}</div><div class="store-card-txt"><b>Competitor C (multi-icon grid)</b><small>Multi-provider cloud sync utility.</small><p class="store-card-price">$2.99 / month / device</p></div></div>
`;

const laptopSilhouette = `<svg class="comp-laptop-svg" viewBox="0 0 136 84" aria-hidden="true"><rect x="16" y="6" width="104" height="62" rx="5" fill="#0d172c" stroke="#7c96cc" stroke-width="2"/><rect x="24" y="14" width="42" height="24" rx="2" fill="#2c4982"/><rect x="70" y="14" width="42" height="24" rx="2" fill="#2c4982"/><rect x="24" y="42" width="88" height="18" rx="2" fill="#1f3460"/><rect x="6" y="70" width="124" height="7" rx="3" fill="#9fb2d8"/></svg>`;

const thumb160 = (html, lbl, sub, ours = true) => `<div class="thumb-160-wrap"><div class="thumb-160-box ${ours ? 'ours-ring' : ''}"><div class="thumb-160-inner">${html}</div></div><p class="thumb-lbl">${lbl}</p><p class="thumb-sub">${sub}</p></div>`;

const legibilityBody = `<div class="board-wrap">
  <div class="board-head">
    <div><h1>Store Grid Legibility Proof (54px · 160px · 320px)</h1><p>Verifying instant silhouette pop and 3-word headline readability at real Ring Appstore sizes next to anonymized competitor silhouettes</p></div>
    <span class="badge-pill">Pine v4 Aurora · Drive-Only Default</span>
  </div>

  <section class="legibility-sec">
    <h2>1. Browse Catalog Cards — 54 px App Icon (Light &amp; Dark Surfaces)</h2>
    <p>Ring browse cards display the app icon (not screenshots). Deep evergreen + crisp white moon + aurora creates immediate figure-ground separation.</p>
    <div class="browse-pair">
      <div class="browse-surface light">${browseCards()}</div>
      <div class="browse-surface dark">${browseCards()}</div>
    </div>
  </section>

  <section class="legibility-sec">
    <h2>2. Mobile Appstore Grid — Exact 160 × 160 px Thumbnails</h2>
    <p>Everkeep's 132 px+ headlines read effortlessly at 160 px wide, while typical competitor laptop mockups, bullet walls, and logo grids collapse into grey noise.</p>
    <div class="grid-160-row">
      ${thumb160(variantA['variant-a-1-outlives-180'], 'Everkeep · Var A #1', '180-day loss aversion')}
      ${thumb160(variantB['variant-b-1-plain-mp4-lead'], 'Everkeep · Var B #1', 'Plain MP4 ownership')}
      ${thumb160(variantA['variant-a-2-saves-drive'], 'Everkeep · Auto #2', 'Saves itself to Drive')}
      ${thumb160(variantA['variant-a-4-whole-case'], 'Everkeep · Case #4', 'One tap · Clear record')}
      ${thumb160(variantA['variant-a-5-price'], 'Everkeep · Price #5', '$2.99 clean anchor')}
      <div class="thumb-160-wrap"><div class="thumb-160-box"><div class="comp-frame laptop"><p class="comp-tiny-h">Access All Your Video Clips From Any Web Browser Anytime</p>${laptopSilhouette}<p class="comp-tiny-p">Unlimited cloud retention · Searchable timeline · Fast exports</p></div></div><p class="thumb-lbl">Silhouette A</p><p class="thumb-sub">Laptop mockup + small headline</p></div>
      <div class="thumb-160-wrap"><div class="thumb-160-box"><div class="comp-frame bullets"><p class="comp-tiny-h">Automatic Multi-Cloud Video Backup Solution</p><p class="comp-tiny-p">• Connects in minutes with secure OAuth<br>• Supports multiple cameras per location<br>• Export clips directly from your dashboard<br>• Compatible with major storage providers<br>• Cancel your monthly plan whenever you want</p><p class="comp-tiny-p">Terms and storage limits apply.</p></div></div><p class="thumb-lbl">Silhouette B</p><p class="thumb-sub">Dense bullet wall</p></div>
      <div class="thumb-160-wrap"><div class="thumb-160-box"><div class="comp-frame logos"><p class="comp-tiny-h">Sync to Your Favorite Cloud Services</p><div class="comp-logo-grid"><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span></div><p class="comp-tiny-p">Drive · Dropbox · OneDrive · S3 · NAS · Local</p></div></div><p class="thumb-lbl">Silhouette C</p><p class="thumb-sub">Generic provider logo grid</p></div>
    </div>
  </section>

  <section class="legibility-sec">
    <h2>3. App Details Carousel — 320 × 320 px Strip (Variant A Recommended Default)</h2>
    <p>Continuous forest ridge connects all five frames into one cohesive story at full Appstore detail size.</p>
    <div class="grid-320-row">
      ${Object.values(variantA).map((html) => `<div class="thumb-320-box"><div class="thumb-320-inner">${html}</div></div>`).join('')}
    </div>
  </section>
</div>`;

page('store-grid-legibility', 'Store Grid Legibility Proof', legibilityBody);

// =========================================================================
// 5. PRODUCTION MOTION-APP.CSS SHOWCASE & HEADLESS VERIFICATION HARNESS
//    Loads the real production stylesheets directly from pine-v4-kit & pine-v4-templates on main.
// =========================================================================
const prodCss = [
  '../../pine-v4-kit/app/tokens.css',
  '../../pine-v4-kit/app/components.css',
  '../../pine-v4-templates/templates.css',
  '../motion-app.css',
];

const motionShowcaseBody = `<div class="motion-board">
  <div class="board-head">
    <div><h1>Production Micro-Interaction Pack (motion-app.css)</h1><p>Strict-CSP CSS-only hooks aligned to tokens.css &amp; components.css · Zero timers · Event-gated success · Zero prefers-reduced-motion leaks</p></div>
    <span class="badge-pill">Zero-JS · Compositor-Safe</span>
  </div>

  <div class="motion-grid-2">
    <section class="motion-card">
      <div class="motion-card-head"><h2>1. Just-saved clip emerald aurora pulse</h2><span class="motion-hook">.clip.is-just-saved</span></div>
      <p class="sub">Fires once ONLY when the server confirms the MP4 is closed and verified in Google Drive. Idle cards stay calm.</p>
      <div class="motion-row-clips">
        <div class="clip is-just-saved">${parcel()}${tick()}<div class="cap"><b>Front Door</b><span class="when">Just saved</span></div></div>
        <div class="clip">${photo('driveCar')}${tick()}<div class="cap"><b>Driveway</b><span class="when">2:06 PM</span></div></div>
      </div>
    </section>

    <section class="motion-card">
      <div class="motion-card-head"><h2>2. Bulk action bar entrance</h2><span class="motion-hook">.results:has(:checked) .bulk</span></div>
      <p class="sub">Zero-JS CSS counter reveals the dark pine bar smoothly only when one or more saved clips are checked.</p>
      <div class="motion-bulk-demo">
        <div class="results">
          <div class="motion-hidden-checks">
            <span class="motion-chip-check"><label class="pick"><input type="checkbox" checked aria-label="Front Door"></label>Front Door</span>
            <span class="motion-chip-check"><label class="pick"><input type="checkbox" checked aria-label="Driveway"></label>Driveway</span>
            <span class="motion-chip-check"><label class="pick"><input type="checkbox" checked aria-label="Backyard"></label>Backyard</span>
          </div>
          <div class="bulk"><span class="bulk-count">clips selected</span>${btn('Add to incident', 'soft')}${btn('Download MP4s', 'gold')}</div>
        </div>
      </div>
    </section>

    <section class="motion-card">
      <div class="motion-card-head"><h2>3. Incident timeline hover &amp; keyboard focus</h2><span class="motion-hook">.timeline .seg:hover / :focus-visible</span></div>
      <p class="sub">Saved clips lift with an aurora edge; owner-added clips lift with a gold edge; offline gaps stay grounded and non-interactive.</p>
      <div class="timeline"><div class="lanes">
        <div class="lane"><span class="lane-name">Front Door</span><div class="lane-track"><button type="button" class="seg saved c1-3 seg-demo-hover">1:52 PM</button><button type="button" class="seg saved c7-3">2:21 PM</button></div></div>
        <div class="lane"><span class="lane-name">Garage</span><div class="lane-track"><span class="seg gap c2-3">Offline 15 min</span></div></div>
        <div class="lane"><span class="lane-name">Side Gate · Added by you</span><div class="lane-track"><button type="button" class="seg owner c5-4 seg-demo-focus">2:06 PM · Added by you</button></div></div>
      </div></div>
    </section>

    <section class="motion-card">
      <div class="motion-card-head"><h2>4. Case ZIP ready confirmation glow</h2><span class="motion-hook">[data-export-state="ready"]</span></div>
      <p class="sub">Remains hidden while data-export-state="preparing". Fires once ONLY after the final ZIP byte and SHA-256 hash are confirmed.</p>
      <div class="case-bar" data-export-state="ready"><div><b>Missing parcel · Clear record</b></div><span class="export-ready-badge">${tick()}Clear record ready</span></div>
      <div class="export-ready" data-export-state="ready">
        <div class="motion-card-head"><b>Missing_parcel_case.zip (31.4 MB)</b>${tick()}</div>
        <div class="hash-box">SHA-256: 9f4c82b1d704e31a6c5e08f41b2a7d930e8a45c61f2b3c4d5e6f7a8b9c0de21a</div>
      </div>
    </section>
  </div>
</div>`;

page('motion-app-states', 'Production Micro-Interaction Pack', motionShowcaseBody, { includeMockupApp: false, extraCss: prodCss });

// Clean, ZERO-inline-style strict-CSP DOM test harness for check.mjs
const motionTestBody = `<main class="motion-test-shell">
  <section id="hero" class="hero motion-demo-hero">
    <div class="hero-art"><div class="aurora motion-demo-aurora"></div></div>
    <h1>11,418 clips kept</h1>
    <span class="pill live"><i class="beat"></i>Saving new clips</span>
  </section>

  <section id="results" class="results">
    <div class="motion-row-clips">
      <div id="clip-saved" class="clip">
        <label class="pick"><input id="pick-1" type="checkbox" aria-label="Select Front Door"></label>
        ${parcel()}${tick()}
        <div class="cap"><b>Front Door</b><span class="when">2:14 PM</span></div>
      </div>
      <div id="clip-idle" class="clip">
        <label class="pick"><input id="pick-2" type="checkbox" aria-label="Select Driveway"></label>
        ${photo('driveCar')}${tick()}
        <div class="cap"><b>Driveway</b><span class="when">2:06 PM</span></div>
      </div>
    </div>
    <div id="bulk" class="bulk"><span class="bulk-count">selected</span><button id="btn-bulk" type="button" class="btn gold"><span>Download MP4s</span></button></div>
  </section>

  <section class="timeline">
    <div class="lanes">
      <div class="lane"><span class="lane-name">Front Door</span><div class="lane-track"><button id="seg-saved" type="button" class="seg saved c1-3">1:52 PM</button><span id="seg-gap" class="seg gap c5-4">Offline 15 min</span><button id="seg-owner" type="button" class="seg owner c9-3">Added by you</button></div></div>
    </div>
  </section>

  <section class="motion-card">
    <div id="case-bar" class="case-bar" data-export-state="preparing"><b>Missing parcel</b><span id="ready-badge" class="export-ready-badge">Clear record ready</span></div>
    <div id="export-ready" class="export-ready" data-export-state="preparing"><b id="export-title">Missing_parcel_case.zip</b>${tick()}</div>
    <button id="btn-primary" type="button" class="btn"><span>Download case</span></button>
  </section>
</main>`;

page('motion-app-test', 'motion-app.css Verification Harness', motionTestBody, { includeMockupApp: false, extraCss: prodCss });
