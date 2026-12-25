// The search page in its different states. One page for desktop and phone; it needs no script.
import { btn, clip, frame, gapRow, ico, page } from './parts.mjs';

const CAMERAS = [['Front Door', '4,962'], ['Driveway', '3,871'], ['Backyard', '1,846'], ['Garage', '739']];
const check = (label, count, on, name) => `<label class="check"><input class="box" type="checkbox" name="${name}" value="${label}"${on ? ' checked' : ''}>${label}${count ? `<span class="sub">${count}</span>` : ''}</label>`;
const menu = (label, title, body, { on, open } = {}) => `<details class="menu" name="filter"${open ? ' open' : ''}><summary class="filter${on ? ' on' : ''}">${label}${ico('chevron')}</summary><form class="menu-panel" action="/clips"><h2>${title}</h2>${body}${btn('Show clips', 'wide')}</form></details>`;
const toggle = (label, on) => `<a class="filter${on ? ' on' : ''}" href="/clips"${on ? ' aria-current="true"' : ''}>${label}${on ? `${ico('close')}<span class="sr-only">, on. Turn off</span>` : ''}</a>`;
const date = (label, name, value = '') => `<label class="field">${label}<input class="input" type="date" name="${name}" value="${value}"></label>`;

// Filters that are on come first, so a phone always shows them.
const top = ({ q = '', cameras = [], open, on = [] }) => `<h1 class="sr-only">Clips</h1><form class="search" role="search" action="/clips"><label>${ico('search')}<span class="sr-only">Search cameras and notes</span><input class="input" type="search" name="q" value="${q}" placeholder="Search cameras and notes" enterkeyhint="search"></label></form>
<nav class="filters" aria-label="Filters">${[
  [cameras.length, menu(cameras.length > 1 ? `${cameras.length} cameras` : cameras[0] ?? 'Camera', 'Camera', CAMERAS.map(([name, count]) => check(name, count, cameras.includes(name), 'camera')).join(''), { on: cameras.length, open: open === 'camera' })],
  [0, menu('Date', 'Date', `<div class="two">${date('From', 'from', '2026-10-01')}${date('To', 'to', '2026-11-10')}</div>`, { open: open === 'date' })],
  ...['Past 180 days', 'Offline gaps', 'In an incident'].map((name) => [on.includes(name), toggle(name, on.includes(name))]),
  [0, menu('More', 'Type', `${['Motion', 'Doorbell', 'Person', 'Vehicle', 'Package'].map((name) => check(name, '', false, 'type')).join('')}<h2>Status</h2>${['Copying', 'Not saved'].map((name) => check(name, '', false, 'show')).join('')}`, { open: open === 'more' })],
].sort((a, b) => Boolean(b[0]) - Boolean(a[0])).map(([, html]) => html).join('')}</nav>`;

const INCIDENTS = [['Missing parcel', '4 clips'], ['Fence damage', '7 clips']];
export const incidentModal = (attributes = '') => `<dialog class="modal" id="add" aria-labelledby="add-title"${attributes}><h2 id="add-title">Add to incident</h2><div class="choices">${INCIDENTS.map(([name, count], i) => `<label class="choice"><input class="radio" type="radio" name="incident" value="${i}"${i ? '' : ' checked'}><b>${name}</b><span class="sub">${count}</span></label>`).join('')}<label class="choice"><input class="radio" type="radio" name="incident" value="new"><b>New incident</b></label></div><div class="actions">${btn('Cancel', 'soft', 'type="button" commandfor="add" command="close"')}${btn('Add clips', '', 'formaction="/incidents/add"')}</div></dialog>`;
// "Add to incident" opens the dialog in current browsers. Older ones submit the form and get the same choices as a page.
const bulk = `<div class="bulk"><p class="bulk-count">selected</p><a class="txt" href="/clips">Clear</a>${btn(`${ico('plus')}Add to incident`, 'soft', 'commandfor="add" command="show-modal" formaction="/incidents/add"')}${btn(`${ico('down')}Download MP4s`, 'gold', 'formaction="/clips/download"')}</div>`;

const hit = (text) => text.replace(/parcel/i, '<mark>$&</mark>');
// Search results run on without day headings, so a few hits from many days still fit on one screen.
const FOUND = [['Front Door', 'Nov 10, 2:18 PM', 'Parcel gone', 'porch'], ['Front Door', 'Nov 10, 2:06 PM', 'Parcel still there', 'parcel'], ['Front Door', 'Nov 10, 1:52 PM', 'Parcel arrives', 'parcel'],
  ['Driveway', 'Oct 23, 11:21 AM', 'Parcel van outside', 'car'], ['Front Door', 'Oct 23, 11:20 AM', 'Pharmacy parcel', 'parcel'], ['Front Door', 'Apr 28, 4:05 PM', 'Parcel at the side', 'porch'], ['Driveway', 'Apr 28, 3:51 PM', 'Wrong parcel', 'car']];
const found = (picked) => `<ul class="grid">${FOUND.map(([camera, when, note, photo], i) => clip({ id: String(i + 1), camera, when, note: hit(note), photo, pick: picked > i ? 'checked' : true })).join('')}</ul>`;
const results = (label, body) => `<form class="results" method="post"><div class="head"><p class="sub count">${label}</p><a class="link" href="/clips">Select all</a></div>${body}${bulk}${incidentModal()}</form>`;

const GAPS = [['November 10', [['Garage', '1:40 to 2:20 PM', '40 min']]], ['November 2', [['Garage', '6:12 to 8:47 AM', '2 h 35 min']]], ['October 19', [['Backyard', '11:05 to 11:31 PM', '26 min'], ['Driveway', '11:04 to 11:31 PM', '27 min']]]];
const gaps = `<div class="head"><p class="sub count">4 gaps since October 1</p></div>${GAPS.map(([day, rows]) => `<section><h2 class="day">${day}</h2><ul class="gaps">${rows.map((row) => gapRow(...row)).join('')}</ul></section>`).join('')}`;
const empty = (title, text, action) => `<div class="empty"><span class="art">${ico('search')}</span><h2>${title}</h2><p>${text}</p>${action}</div>`;

const LINK = '<link rel="stylesheet" href="/assets/search.css">';
const screen = (options, body) => page('Clips', frame('Clips', top(options) + body), LINK);
export const SEARCH = {
  search: screen({ q: 'parcel', cameras: ['Front Door', 'Driveway'] }, results('7 clips', found(3))),
  'search-results': screen({ q: 'parcel', cameras: ['Front Door', 'Driveway'] }, results('7 clips', found(0))),
  'search-camera': screen({ q: 'parcel', cameras: ['Front Door', 'Driveway'], open: 'camera' }, results('7 clips', found(0))),
  'search-gaps': screen({ on: ['Offline gaps'] }, gaps),
  'search-empty': screen({ q: 'ladder' }, empty('No clips found', 'Try a camera name or a word from your notes.', '<a class="btn soft" href="/clips"><span>Clear search</span></a>')),
  'search-older': screen({ on: ['Past 180 days'] }, empty('Nothing here yet', 'Your oldest clip turns 180 days old on October 9.', '')),
};
