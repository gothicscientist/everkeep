// Paints the pine scenes once, as light pictures. The app then moves one picture (the aurora) instead of redrawing a blurred SVG.
// Run: node hero.mjs. Only needed when the scene changes.
import { log } from 'node:console';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { land } from '../pine-v4/land.mjs';
import { icon } from '../pine-v4/pine.mjs';
import { openChrome } from './chrome.mjs';

const here = import.meta.dirname;
// Wider than any window needs, with the pine where object-position in components.css expects it: 55% on a desktop, 73% on a phone.
export const DESKTOP = { w: 1600, h: 252, moon: [940, 84, 50], horizon: 208, grovesize: 44, tree: { x: 880, y: 240, scale: 0.94 } };
export const PHONE = { w: 760, h: 324, moon: [605, 124, 40], horizon: 262, grovesize: 38, tree: { x: 555, y: 300, scale: 0.88 } };
const MAIL = { w: 600, h: 190, moon: [392, 64, 34], horizon: 150, grovesize: 34, tree: { x: 300, y: 178, scale: 0.68 } };
const HIDE = {
  sky: 'svg > :not(defs, rect:first-of-type, circle:not(.halo)) { display: none }',
  aurora: 'svg > :not(defs, .glow, .rays) { display: none }',
  pine: 'svg > rect:first-of-type, svg > circle:not(.halo):not(.halo ~ *), .glow, .rays { display: none }',
  quiet: '.glow, .rays { display: none }', all: '',
};
const chrome = await openChrome();
async function paint(file, scene, layer, scale, options) {
  await chrome.size(scene.w, scene.h, scale);
  await chrome.call('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await chrome.call('Page.setDocumentContent', { frameId, html: `<!doctype html><style>*{margin:0}svg{display:block;width:${scene.w}px;height:${scene.h}px}${HIDE[layer]}</style>${scene.svg ?? land(scene)}` });
  const bytes = await chrome.shot(options);
  writeFileSync(join(here, file), bytes);
  log(`${file}: ${Math.round(bytes.length / 1024)} KB`);
}
const { frameTree: { frame: { id: frameId } } } = await chrome.call('Page.getFrameTree');
const WEBP = { format: 'webp', quality: 82 };
try {
  for (const layer of ['sky', 'aurora', 'pine']) {
    const scale = layer === 'aurora' ? 1 : 2; // The aurora is a blur: twice the size adds weight and no detail.
    await paint(`app/hero/desktop-${layer}.webp`, DESKTOP, layer, scale, WEBP);
    await paint(`app/hero/phone-${layer}.webp`, PHONE, layer, scale, WEBP);
  }
  const side = { w: 216, h: 250 };
  await paint('app/hero/side.webp', { ...side, svg: land({ ...side, horizon: 206, grovesize: 40 }).replace('<svg ', '<svg style="-webkit-mask:linear-gradient(transparent,#000 45%)" ') }, 'all', 2, WEBP);
  await paint('app/icon.png', { w: 88, h: 88, svg: icon('width:88px;height:88px') }, 'all', 2);
  await paint('emails/img/banner-live.jpg', MAIL, 'all', 2, { format: 'jpeg', quality: 86 });
  await paint('emails/img/banner-quiet.jpg', MAIL, 'quiet', 2, { format: 'jpeg', quality: 86 });
} finally { chrome.close(); }
