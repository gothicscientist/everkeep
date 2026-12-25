// The component sheet. Every piece is the real component from app/components.css. Hover, pressed and focus are the browser's own states, set by render.mjs.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { ICONS, btn, clip, gapCard, gapRow, hero, ico, page, tick } from './parts.mjs';
import { incidentModal } from './search.mjs';

const tokens = readFileSync(new URL('app/tokens.css', import.meta.url), 'utf8');
const value = (name) => tokens.match(new RegExp(`--${name}: ([^;]+);`))[1];
const swatch = (name, use) => `<li><i class="sw sw-${name}"></i><b>${name}</b><code>${value(name)}</code><span class="sub">${use}</span></li>`;
const COLORS = [['pine-950', 'deep night'], ['pine-900', 'panels'], ['pine-800', 'timeline'], ['pine-700', 'chosen'], ['green', 'saved'], ['leaf', 'progress'], ['mint', 'soft fill'], ['aurora', 'saving now'],
  ['ivory', 'page'], ['card', 'cards'], ['sand', 'off'], ['line', 'dividers'], ['gold', 'top action'], ['cedar', 'encrypted'], ['ember', 'not saved'], ['ember-bg', 'not saved, soft'], ['ink', 'text'], ['ink-2', 'quiet text'], ['green-text', 'links'], ['field-line', 'field edges']];
const box = (title, body, cls = '') => `<section class="part ${cls}"><h2>${title}</h2>${body}</section>`;
const STATES = ['', 'hover', 'active', 'focus', 'disabled', 'busy'];
const extra = (state) => (state === 'disabled' ? 'disabled' : state === 'busy' ? 'aria-busy="true"' : state ? `data-force="${state === 'focus' ? 'focus-visible' : state}"` : '');
const row = (label, cls, busy = label) => `<tr>${STATES.map((state) => `<td>${btn(state === 'busy' ? busy : label, cls, extra(state))}</td>`).join('')}</tr>`;
export const swatchCss = COLORS.map(([name]) => `.sw-${name} { background: var(--${name}); }`).join('\n');

export const sheet = page('Everkeep components', `<main class="kit">
<header><h1>Everkeep components</h1><p class="sub">Pine v4. Every piece below is live HTML from tokens.css and components.css.</p></header>
${box('Colors', `<ul class="swatches">${COLORS.map((color) => swatch(...color)).join('')}</ul>`, 'w12')}
${box('Hero, saving', hero(), 'w12')}
${box('Hero, stopped', hero({ live: false }), 'w12')}
${box('Buttons', `<table class="states"><thead><tr>${['Normal', 'Hover', 'Pressed', 'Focus', 'Off', 'Working'].map((name) => `<th>${name}</th>`).join('')}</tr></thead><tbody>${row('Download', '', 'Preparing')}${row('Subscribe', 'gold', 'Opening')}${row('Cancel', 'soft', 'Closing')}${row('Delete', 'danger', 'Deleting')}</tbody></table>`, 'w8')}
${box('Type', `<ul class="types"><li class="num t1">11,418</li><li><h1>Missing parcel</h1></li><li><h2>Today</h2></li><li class="t4">Download case</li><li class="t5">Small brown box by the door.</li><li>Front Door, 2:14 PM</li><li class="t7">Added by you</li></ul><p class="sub spec">Count 76/72, title 34/38, heading 22/26, action 17/22 in Bricolage Grotesque. Lead 17/24, body 15/20, small 13/16 in Hanken Grotesk.</p>`, 'w4')}
${box('Clip cards', `<ul class="six">${[clip({ camera: 'Front Door', when: '2:14 PM', photo: 'parcel' }), clip({ camera: 'Driveway', when: '2:16 PM', photo: 'car', status: 'copying' }), clip({ camera: 'Front Door', when: '2:18 PM', photo: 'porch', cls: 'new' }), clip({ camera: 'Backyard', when: '12:38 PM', photo: 'patio', pick: 'checked' }), clip({ camera: 'Backyard', when: '10:07 AM' }), gapCard('Garage', '1:40 PM', '40 min')].map((card, i) => `<div><p class="sub">${['Saved', 'Copying', 'Just saved', 'Selected', 'No picture', 'Offline gap'][i]}</p>${card.replace('<li', '<div').replace(/li>$/, 'div>')}</div>`).join('')}</ul>`, 'w12')}
${box('Status', `<div class="flow"><span class="flow is-live night"><span class="pill live"><i class="beat"></i>Saving new clips</span><span class="pill stopped"><i class="beat"></i>Stopped</span><span class="pill">${tick()}Google Drive</span><span class="pill">${tick('copying')}1 copying</span></span></div>
<div class="flow">${tick()}${tick('copying')}${tick('failed')}<span class="chip">Paid through May 1</span><span class="chip off">Off</span><span class="tag">Added by you</span></div>
<label class="field">Downloading 12 of 31 MB<progress class="bar" value="12" max="31"></progress></label>
<div class="toast" role="status">${tick()}3 clips added<a href="/incidents">Open</a></div>`, 'w5 stack')}
${box('Offline gap and coverage', `<ul>${gapRow('Garage', '1:40 to 2:20 PM', '40 min')}</ul>
<div class="banner"><span class="art gold">${ico('camera')}</span><div><h2>2 cameras not backed up yet</h2><p>Back Door and Shed. $2.99 each per month.</p></div>${btn('Open Ring My Apps')}<button class="icon-btn" aria-label="Hide">${ico('close')}</button></div>
<div class="banner stop"><span class="art ember">${ico('cloud')}</span><div><h2>Google Drive is full</h2><p>New clips can't be saved.</p></div>${btn('Free up space')}</div>`, 'w7 stack')}
${box('Fields', `<label class="field">Incident name<input class="input" value="Missing parcel"></label><label class="field">Incident name<input class="input" aria-invalid="true" aria-describedby="e"><small class="bad" id="e">Add a name.</small></label>
<label class="field">Camera<select class="input"><option>Front Door</option></select></label><div class="flow"><label class="check"><input class="box" type="checkbox" checked>Garage</label><label class="check"><input class="box" type="checkbox">Backyard</label><label class="check"><input class="switch" type="checkbox" role="switch" checked>Alerts</label></div>`, 'w4 stack')}
${box('Filters and bulk bar', `<div class="search"><label>${ico('search')}<input class="input" type="search" placeholder="Search cameras and notes" aria-label="Search"></label></div>
<div class="filters"><span class="filter on">Front Door${ico('chevron')}</span><span class="filter">Date${ico('chevron')}</span><span class="filter on">Offline gaps${ico('close')}</span></div>
<div class="results still"><label class="pick"><input type="checkbox" checked aria-label="Sample"></label><label class="pick"><input type="checkbox" checked aria-label="Sample"></label><div class="bulk"><p class="bulk-count">selected</p>${btn('Add to incident', 'soft small')}${btn('Download MP4s', 'gold small')}</div></div>
<div class="panel empty small"><span class="art">${ico('search')}</span><h2>No clips found</h2><p>Try a camera name or a word from your notes.</p></div>`, 'w4 stack')}
${box('Modal', `<div class="stage">${incidentModal(' open').replaceAll('formaction="/incidents/add"', '')}</div>`, 'w4')}
${box('Icons', `<ul class="icons">${Object.keys(ICONS).map((name) => `<li>${ico(name)}<span class="sub">${name}</span></li>`).join('')}</ul>`, 'w12')}
${box('Space, corners, shadows', `<div class="flow end">${[1, 2, 3, 4, 5, 6, 8, 10, 12].map((step) => `<span class="step"><i class="space s-${step}"></i>${step * 4}</span>`).join('')}${[['item', 12], ['card', 16], ['panel', 20], ['hero', 24]].map(([name, px]) => `<span class="step"><i class="corner r-${name}"></i>${name} ${px}</span>`).join('')}${['lift', 'lift-pine', 'lift-modal', 'glow-new'].map((name) => `<span class="step"><i class="shade ${name}"></i>${name}</span>`).join('')}</div>`, 'w12')}
</main>`, '<link rel="stylesheet" href="/pages/sheet.css">');

export const sheetCss = `/* Layout of the component sheet only. Not for the app. Written by build.mjs. */
.kit { width: 1840px; padding: 48px; display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 40px 32px; }
.kit > header { grid-column: 1 / -1; } .kit > header h1 { font-size: 52px; line-height: 56px; } .kit > header p { font: var(--type-lead); font-size: 20px; margin-top: 8px; }
.w4 { grid-column: span 4; } .w5 { grid-column: span 5; } .w7 { grid-column: span 7; } .w8 { grid-column: span 8; } .w12 { grid-column: span 12; }
.part > h2 { margin-bottom: 18px; } .stack { display: grid; gap: 20px; align-content: start; } .stack > h2 { margin-bottom: 0; } .stack > * { justify-self: stretch; } .stack > .toast { justify-self: start; }
.swatches { display: grid; grid-template-columns: repeat(10, 1fr); gap: 20px 16px; } .swatches li { display: grid; gap: 1px; } .sw { height: 68px; border-radius: 14px; box-shadow: inset 0 0 0 1px rgb(18 41 30 / .14); margin-bottom: 6px; } code { font: 500 14px/18px Consolas, monospace; }
${swatchCss}
.states { border-spacing: 0; width: 100%; } .states th { text-align: left; font: var(--type-label); color: var(--ink-2); padding-bottom: 14px; } .states td { padding: 0 12px 26px 0; } 
.types { display: grid; gap: 12px; } .t1 { font: var(--type-count); letter-spacing: -.03em; } .t4 { font: var(--type-action); } .t5 { font: var(--type-lead); } .t7 { font: var(--type-small); } .spec { margin-top: 14px; }
.six { display: grid; grid-template-columns: repeat(6, 1fr); gap: 20px; } .six > div > p { margin-bottom: 10px; font-weight: 700; }
.flow { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; } .night { background: var(--face-pine); padding: 18px; border-radius: 18px; }
.kit .hero { max-width: 1544px; }
.still { position: relative; padding: 0 !important; } .still .pick { visibility: hidden; height: 0; overflow: hidden; } .still .bulk { position: static; } .still .bulk-count { font-size: 19px; }
.panel.small { padding: 28px 20px; }
.stage { display: grid; place-items: center; height: 480px; border-radius: 20px; background: linear-gradient(rgb(5 42 28 / .62), rgb(5 42 28 / .62)), var(--ivory); } .stage .modal { position: static; margin: 0; }
.icons { display: grid; grid-template-columns: repeat(10, 1fr); gap: 20px 8px; } .icons li { display: grid; justify-items: center; gap: 6px; } .icons .ico { width: 28px; height: 28px; }
.end { align-items: flex-end; gap: 22px; } .step { display: grid; justify-items: center; gap: 8px; color: var(--ink-2); font-weight: 700; } .space { height: 40px; border-radius: 3px; background: var(--leaf); }
${[1, 2, 3, 4, 5, 6, 8, 10, 12].map((step) => `.s-${step} { width: var(--s-${step}); }`).join(' ')} .s-1, .s-2 { border-radius: 2px; }
.corner, .shade { width: 96px; height: 64px; background: var(--card); } .corner { border: 2px solid var(--pine-700); } ${['item', 'card', 'panel', 'hero'].map((name) => `.r-${name} { border-radius: var(--r-${name}); }`).join(' ')}
.shade { border-radius: 16px; margin: 0 18px; } ${['lift', 'lift-pine', 'lift-modal', 'glow-new'].map((name) => `.${name} { box-shadow: var(--${name}); }`).join(' ')}
`;
