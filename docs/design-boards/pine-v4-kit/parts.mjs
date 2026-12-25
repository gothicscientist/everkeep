// Markup for the kit's pages. Copy these shapes into the app's templates: class names and states match app/components.css.
export const ICONS = {
  clips: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>',
  incidents: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8"/>',
  settings: '<circle cx="8" cy="7" r="2.500"/><path d="M11 7h10M3 7h2.500M13 17H3M21 17h-2.500"/><circle cx="16" cy="17" r="2.500"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  down: '<path d="M12 4v11m-5-4.500 5 5 5-5M5 20h14"/>', plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>', back: '<path d="m15 5-7 7 7 7"/>', check: '<path d="m4.500 12.500 5 5L19.500 7"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  camera: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 11 5-3v8l-5-3"/>',
  offline: '<path d="M4 4l16 16M8.500 6H13a3 3 0 0 1 3 3v2l5-3v8l-2-1.200M16 18H6a3 3 0 0 1-3-3V9"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.950A6 6 0 0 0 6.100 9.300 4.400 4.400 0 0 0 7 18z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 8 8 5 8-5"/>', card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h3"/>',
  bin: '<path d="M5 7h14M10 3.500h4M7 7l1 12a1.500 1.500 0 0 0 1.500 1.400h5A1.500 1.500 0 0 0 16 19l1-12"/>',
};
export const sprite = `<svg xmlns="http://www.w3.org/2000/svg">\n${Object.entries(ICONS).map(([name, shape]) => `<symbol id="${name}" viewBox="0 0 24 24">${shape.replace(/(\.\d*?[1-9])0+(?=\D)/g, '$1')}</symbol>`).join('\n')}\n</svg>\n`;
export const ico = (name) => `<svg class="ico" aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`;
export const btn = (label, cls = '', attributes = '') => `<button class="btn${cls && ` ${cls}`}"${attributes && ` ${attributes}`}><span>${label}</span></button>`;

const STATUS = { saved: ['', 'check', 'Saved'], copying: [' busy', 'up', 'Copying'], failed: [' gap', 'close', 'Not saved'] };
export const tick = (status = 'saved') => `<span class="tick${STATUS[status][0]}">${ico(STATUS[status][1])}<span class="sr-only">${STATUS[status][2]}</span></span>`;

/** One clip. `photo` is a picture from our own server, or nothing. `pick` adds the tick box: false, true or 'checked'.
 *  With a tick box, saved clips lose their green mark, so two marks never compete. Clips that are not saved yet have no tick box. */
export const clip = ({ id = '1', camera, when, note = '', photo, status = 'saved', pick = false, cls = '' }) => `<li class="clip${cls && ` ${cls}`}"><a href="/clips/${id}"><span class="clip-pic">${photo ? `<img src="/samples/${photo}.jpg" alt="" width="640" height="360" loading="lazy">` : ico('camera')}</span><span class="cap"><b>${camera}</b><span class="when">${when}</span>${note && `<span class="note">${note}</span>`}</span></a>${pick && status === 'saved' ? '' : tick(status)}${pick && status === 'saved' ? `<label class="pick"><input type="checkbox" name="clip" value="${id}"${pick === 'checked' ? ' checked' : ''}><span class="sr-only">Select ${camera}, ${when}</span></label>` : ''}</li>`;
/** An offline gap between clips. `long` is what to show on the stripe, for example "15 min". */
export const gapCard = (camera, when, long) => `<li class="clip gap"><span class="clip-pic hatch">${long}</span>${tick('failed').replace('Not saved', 'Nothing saved')}<span class="cap"><b>${camera} offline</b><span class="when">${when}</span></span></li>`;
export const gapRow = (camera, when, long) => `<li class="gap-row"><span class="hatch">${long}</span><div><b>${camera} offline</b><p class="sub">${when}</p></div></li>`;

const layer = (name, cls = '') => `<picture><source media="(max-width: 759.9px)" srcset="/assets/hero/phone-${name}.webp"><img${cls && ` class="${cls}"`} src="/assets/hero/desktop-${name}.webp" alt=""></picture>`;
/** Put is-live on the section only while the server says saving works. Without it the aurora is off. */
export const hero = ({ live = true, count = '11,418', older = '3,026', stopped = 'Saving stopped' } = {}) => `<section class="hero${live ? ' is-live' : ''}"><div class="hero-art" aria-hidden="true">${layer('sky')}${layer('aurora', 'aurora')}${layer('pine')}</div>
<div class="hero-count"><p class="num">${count}</p><p class="what">clips kept</p></div><p class="hero-live"><span class="pill ${live ? 'live' : 'stopped'}"><i class="beat"></i>${live ? 'Saving new clips' : stopped}</span></p>
<div class="hero-pills"><span class="pill">${tick(live ? 'saved' : 'failed')}Google Drive${live ? '' : ' is full'}</span></div><div class="hero-older"><p class="num">${older}</p><p class="what">past 180 days</p></div></section>`;

export const frame = (on, main) => `<a class="skip" href="#main">Skip to clips</a><div class="app"><header class="side"><a class="brand" href="/clips"><img src="/assets/icon.png" alt="" width="44" height="44">Everkeep</a><nav class="nav" aria-label="Main">${['Clips', 'Incidents', 'Settings'].map((item) => `<a href="/${item.toLowerCase()}"${item === on ? ' aria-current="page"' : ''}>${ico(item.toLowerCase())}${item}</a>`).join('')}</nav></header><main class="main" id="main">${main}</main></div>`;
export const page = (title, body, styles = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="icon" href="/assets/icon.png">
<link rel="stylesheet" href="/assets/tokens.css"><link rel="stylesheet" href="/assets/components.css">${styles}</head><body>${body}</body></html>
`;
