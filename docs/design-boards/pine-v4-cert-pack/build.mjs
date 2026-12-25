// Builds the Board 006 pages (strict CSP, no inline styles):
// - the five Appstore listing frames in store order, and the two PC/NAS swap frames
// - the store grid illustration (54 px icon, 160 px and 320 px frames)
// - the motion-app.css showcase and its test page
// Frames 2 and 4 use captures of the real app: run capture-app.mjs first when the app's pages change.
// Run: node build.mjs && node render.mjs

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { land } from '../pine-v4/land.mjs';
import { scene, tick } from '../pine-v4/parts.mjs';
import { icon } from '../pine-v4/pine.mjs';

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

const btn = (label, cls = '') => `<span class="btn ${cls}"><span>${label}</span></span>`;
const F = (i, options) => land({ w: 1024, h: 1024, from: i * 1024, horizon: 850, grovesize: 110, ...options });

// ---- Real app captures, made by capture-app.mjs. `cut` shows one region of a page. ----
const shot = (name, cls = '') => `<div class="device shot ${cls}" data-scroll><img src="../captures/${name}.png" alt=""></div>`;
const cut = (name, cls) => `<div class="cutout ${cls}"><img src="../captures/${name}.png" alt=""></div>`;

// ---- Real file names from the same run: Everkeep/<camera>/<date>/<time> Motion.mp4 ----
const files = JSON.parse(readFileSync(new URL('./captures/drive-files.json', import.meta.url), 'utf8'))
  .map((path) => path.split('/')).map(([, camera, date, name]) => ({ camera, date, name })).slice(1).reverse();
const fileTile = (cls = '') => `<span class="file-tile ${cls}"><svg viewBox="0 0 80 96" aria-hidden="true"><path class="sheet-of" d="M10 0h42l28 28v58a10 10 0 0 1-10 10H10A10 10 0 0 1 0 86V10A10 10 0 0 1 10 0z"/><path class="fold" d="M52 0l28 28H60a8 8 0 0 1-8-8z"/><path class="tri" d="M30 34v28l24-14z"/></svg><b>MP4</b></span>`;
const fileRows = (where) => `<div class="mp4-stack">${files.map((file, i) => `<div class="mp4-row${i === 0 ? ' lit' : ''}">${fileTile()}<div class="mp4-info"><p class="mp4-name">${file.name}</p><p class="mp4-meta">${where(file)}</p></div></div>`).join('')}</div>`;

const sky = { sky: 'day', horizon: 900, trees: [{ x: 112, y: 1000, scale: 1.3 }, { x: 912, y: 1000, scale: 1.3 }] };

// =========================================================================
// 1. THE LISTING SET, in store order (Drive-only, DEC-005). Frame 1 is also the main image.
//    Frame 2 shows clip pictures. Sample ones are marked SAMPLE and must not be submitted: a real clip
//    carries Ring's watermark. Capture again with --pictures and our own test-camera stills to replace them.
// =========================================================================
const { pictures } = JSON.parse(readFileSync(new URL('./captures/source.json', import.meta.url), 'utf8'));
const listing = {
  '1-plain-mp4': `<div class="fr">${F(0, { moon: [922, 112, 66], horizon: 900 })}
    <h1 class="h-lg">Plain MP4s.<br>Yours to keep.</h1>
    ${fileRows(({ camera, date }) => `${camera} / ${date}`)}
    <div class="where">${tick()}Google Drive / Everkeep</div>
  </div>`,

  '2-saves-itself': `<div class="fr ink">${F(1, sky)}
    <h1 class="h-center">Saves itself.</h1>
    ${shot('clips-top', 'at-left')}${shot('clips-list', 'at-right')}
  </div>`,

  '3-past-180-days': `<div class="fr">${F(2, { moon: [884, 150, 92], horizon: 880, tree: { x: 868, y: 772, scale: 1.7 }, glow: [720, 640] })}
    <h1 class="h-lg">Keep past<br>180 days.</h1>
    <div class="rail"><i class="rail-before"></i><i class="rail-after"></i><i class="rail-line"></i></div>
    <div class="rail-files">${fileTile('at-1')}${fileTile('at-2')}${fileTile('at-3')}</div>
    <p class="rail-day">180 days</p>
    <p class="rail-sub">In your own Google Drive.</p>
  </div>`,

  '4-whole-case': `<div class="fr ink">${F(3, sky)}
    <h1 class="h-lg">One tap.<br>Whole case.</h1>
    ${cut('incident-top', 'case-top')}${cut('incident-top', 'case-lanes')}
    <p class="case-facts">4 clips<br>3 cameras<br>1 download</p>
  </div>`,

  '5-price': `<div class="fr">${F(4, { moon: [872, 508, 136], tree: { x: 740, y: 980, scale: 2.6 }, trees: [{ x: 390, y: 950, scale: 0.95 }, { x: 160, y: 972, scale: 1.25 }] })}
    <h1 class="h-price">$2.99</h1>
    <p class="price-sub">per camera,<br>per month</p>
    <p class="price-keep">Cancel any time.<br>Keep your files.</p>
  </div>`,
};

// =========================================================================
// 2. PC / NAS SWAP FRAMES (do not submit before Ring's written approval, Question #1, DEC-005)
// =========================================================================
const swapPcNas = {
  'swap-1-pc-nas-plain-mp4': `<div class="fr">${F(0, { moon: [922, 112, 66], horizon: 900 })}
    <h1 class="h-lg">On your own<br>PC or NAS.</h1>
    ${fileRows(({ camera, date }) => `${camera} \\ ${date}`)}
    <div class="where">${tick()}D:\\Everkeep</div>
  </div>`,

  'swap-2-pc-nas-saves': `<div class="fr ink">${F(1, sky)}
    <h1 class="h-center">PC, NAS &amp; Drive.</h1>
    ${shot('clips-pc-top', 'at-left')}${shot('clips-pc-list', 'at-right')}
  </div>`,
};

for (const [name, body] of Object.entries({ ...listing, ...swapPcNas })) page(name, name, body);

const contactSheet = (title, sub, badge, badgeCls, entries) => `<div class="sheet-5up">
  <div class="board-head"><div><h1>${title}</h1><p>${sub}</p></div><span class="badge-pill ${badgeCls}">${badge}</span></div>
  <div class="sheet-5up-row">${entries.map(([label, status, html]) => `<div class="sheet-frame-col"><div class="sheet-frame-lbl"><b>${label}</b><span class="${status.startsWith('Do not') ? 'hold' : ''}">${status}</span></div><div class="sheet-frame-box">${html}</div></div>`).join('')}</div>
</div>`;

page('listing-sheet', 'Listing set', contactSheet(
  'Appstore listing set, in store order',
  'Frame 1 is also the main image. Frames 2 and 4 are captures of the real app with sample data.',
  'Google Drive only', '',
  [
    ['1', 'Ready for review. To check: real Drive file names', listing['1-plain-mp4']],
    ['2', pictures === 'sample' ? 'Do not submit yet. Needs our own camera pictures' : 'Ready for review', listing['2-saves-itself']],
    ['3', 'Ready for review', listing['3-past-180-days']],
    ['4', 'Ready for review', listing['4-whole-case']],
    ['5', 'Ready for review. To check: price Ring approved', listing['5-price']],
  ],
));

page('swap-sheet', 'PC and NAS swap frames', contactSheet(
  'PC and NAS swap frames',
  'For frames 1 and 2, only if Ring approves the PC and NAS program in writing.',
  'Do not submit', 'gated',
  [
    ['Swap for 1', 'Do not submit', swapPcNas['swap-1-pc-nas-plain-mp4']],
    ['Swap for 2', 'Do not submit', swapPcNas['swap-2-pc-nas-saves']],
  ],
));

// =========================================================================
// 3. STORE GRID ILLUSTRATION (54px icon, 160px mobile grid, 320px detail). Drawn by us, not a test result.
// =========================================================================
const compIconSvg = {
  cloud: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.3 4.4 4.4 0 0 0 7 18z"/></svg>',
  cam: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><rect x="3" y="7" width="12" height="10" rx="2"/><path d="m15 11 6-3v8l-6-3"/></svg>',
  grid: '<svg width="28" height="28" viewBox="0 0 24 24" fill="#667085"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
};

const browseCards = () => `
  <div class="store-card ours"><div class="store-icon-54">${icon()}</div><div class="store-card-txt"><b>Everkeep</b><small>Keep camera clips past 180 days as plain MP4 files in your own Google Drive.</small><p class="store-card-price">$2.99 / month / device</p></div></div>
  <div class="store-card"><div class="comp-icon c1">${compIconSvg.cloud}</div><div class="store-card-txt"><b>Example app A</b><small>Cloud camera clip storage &amp; web portal.</small><p class="store-card-price">$2.99 / month / device</p></div></div>
  <div class="store-card"><div class="comp-icon c2">${compIconSvg.cam}</div><div class="store-card-txt"><b>Example app B</b><small>Archive motion clips to cloud vault.</small><p class="store-card-price">$1.99 / month / device</p></div></div>
  <div class="store-card"><div class="comp-icon c3">${compIconSvg.grid}</div><div class="store-card-txt"><b>Example app C</b><small>Multi-provider cloud sync utility.</small><p class="store-card-price">$2.99 / month / device</p></div></div>
`;

const laptopSilhouette = `<svg class="comp-laptop-svg" viewBox="0 0 136 84" aria-hidden="true"><rect x="16" y="6" width="104" height="62" rx="5" fill="#0d172c" stroke="#7c96cc" stroke-width="2"/><rect x="24" y="14" width="42" height="24" rx="2" fill="#2c4982"/><rect x="70" y="14" width="42" height="24" rx="2" fill="#2c4982"/><rect x="24" y="42" width="88" height="18" rx="2" fill="#1f3460"/><rect x="6" y="70" width="124" height="7" rx="3" fill="#9fb2d8"/></svg>`;

const thumb160 = (html, lbl, sub, ours = true) => `<div class="thumb-160-wrap"><div class="thumb-160-box ${ours ? 'ours-ring' : ''}"><div class="thumb-160-inner">${html}</div></div><p class="thumb-lbl">${lbl}</p><p class="thumb-sub">${sub}</p></div>`;

const storeGridBody = `<div class="board-wrap">
  <div class="board-head">
    <div><h1>Store grid illustration (54 px, 160 px, 320 px)</h1><p>Our frames at the sizes the Ring Appstore uses, next to made-up neighbours. An illustration, not a test with people and not a store capture.</p></div>
    <span class="badge-pill">Illustration</span>
  </div>

  <section class="grid-sec">
    <h2>1. Browse cards: 54 px icon, light and dark</h2>
    <p>Browse cards show the icon and text, not the frames.</p>
    <div class="browse-pair">
      <div class="browse-surface light">${browseCards()}</div>
      <div class="browse-surface dark">${browseCards()}</div>
    </div>
  </section>

  <section class="grid-sec">
    <h2>2. Frames at 160 × 160 px</h2>
    <p>At this size only the headline can be read, so each headline has to work alone. The three on the right are common layouts we drew ourselves, not real apps.</p>
    <div class="grid-160-row">
      ${thumb160(listing['1-plain-mp4'], 'Everkeep 1', 'Also the main image')}
      ${thumb160(listing['2-saves-itself'], 'Everkeep 2', 'Real Clips page. Do not submit yet, needs our own camera pictures')}
      ${thumb160(listing['3-past-180-days'], 'Everkeep 3', 'Past 180 days')}
      ${thumb160(listing['4-whole-case'], 'Everkeep 4', 'Real incident page')}
      ${thumb160(listing['5-price'], 'Everkeep 5', 'Price')}
      <div class="thumb-160-wrap"><div class="thumb-160-box"><div class="comp-frame laptop"><p class="comp-tiny-h">Access All Your Video Clips From Any Web Browser Anytime</p>${laptopSilhouette}<p class="comp-tiny-p">Unlimited cloud retention · Searchable timeline · Fast exports</p></div></div><p class="thumb-lbl">Drawn example A</p><p class="thumb-sub">Laptop picture, small headline</p></div>
      <div class="thumb-160-wrap"><div class="thumb-160-box"><div class="comp-frame bullets"><p class="comp-tiny-h">Automatic Multi-Cloud Video Backup Solution</p><p class="comp-tiny-p">• Connects in minutes with secure OAuth<br>• Supports multiple cameras per location<br>• Export clips directly from your dashboard<br>• Compatible with major storage providers<br>• Cancel your monthly plan whenever you want</p><p class="comp-tiny-p">Terms and storage limits apply.</p></div></div><p class="thumb-lbl">Drawn example B</p><p class="thumb-sub">List of points</p></div>
      <div class="thumb-160-wrap"><div class="thumb-160-box"><div class="comp-frame logos"><p class="comp-tiny-h">Sync to Your Favorite Cloud Services</p><div class="comp-logo-grid"><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span><span class="comp-logo-tile"></span></div><p class="comp-tiny-p">Drive · Dropbox · OneDrive · S3 · NAS · Local</p></div></div><p class="thumb-lbl">Drawn example C</p><p class="thumb-sub">Logo grid</p></div>
    </div>
  </section>

  <section class="grid-sec">
    <h2>3. Frames at 320 × 320 px</h2>
    <p>The five frames in store order.</p>
    <div class="grid-320-row">
      ${Object.values(listing).map((html) => `<div class="thumb-320-box"><div class="thumb-320-inner">${html}</div></div>`).join('')}
    </div>
  </section>
</div>`;

page('store-grid-illustration', 'Store grid illustration', storeGridBody);

// =========================================================================
// 4. PRODUCTION MOTION-APP.CSS SHOWCASE & HEADLESS VERIFICATION HARNESS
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
      <p class="sub">Remains hidden while data-export-state="preparing". Fires once ONLY after the last ZIP byte and the file check are confirmed.</p>
      <div class="case-bar" data-export-state="ready"><div><b>Missing parcel · Clear record</b></div><span class="export-ready-badge">${tick()}Clear record ready</span></div>
      <div class="export-ready" data-export-state="ready">
        <div class="motion-card-head"><b>Missing_parcel_case.zip (31.4 MB)</b>${tick()}</div>
      </div>
    </section>
  </div>
</div>`;

page('motion-app-states', 'Production Micro-Interaction Pack', motionShowcaseBody, { includeMockupApp: false, extraCss: prodCss });

// Clean, ZERO-inline-style strict-CSP DOM test harness for check.mjs
const motionTestBody = `<main class="motion-test-shell">
  <section id="hero" class="hero motion-demo-hero">
    <div class="hero-art"><div class="aurora motion-demo-aurora"></div></div>
    <h1>153 clips kept</h1>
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
    <button id="btn-primary" type="button" class="btn"><span>Download case bundle (ZIP)</span></button>
  </section>
</main>`;

page('motion-app-test', 'motion-app.css Verification Harness', motionTestBody, { includeMockupApp: false, extraCss: prodCss });
