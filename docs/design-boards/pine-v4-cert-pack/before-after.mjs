// Draws png/before-after.png: the frames as they were and as they are now, at the real store size (160 px) and larger.
// Run: node before-after.mjs <folder with the old PNGs>    (after build.mjs and render.mjs)
// The old PNGs come from git, for example: git show <old commit>:docs/design-boards/pine-v4-cert-pack/png/5-price.png > old/5-price.png

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argv, exit } from 'node:process';
import { icon } from '../pine-v4/pine.mjs';
import { render } from '../pine-v4/render.mjs';

if (!argv[2]) throw new Error('Usage: node before-after.mjs <folder with the old PNGs>');
const here = import.meta.dirname;
const FRAMES = ['1-plain-mp4', '2-saves-itself', '3-past-180-days', '4-whole-case', '5-price'];
const image = (folder, name, size) => `<img width="${size}" height="${size}" alt="" src="data:image/png;base64,${readFileSync(join(folder, `${name}.png`)).toString('base64')}">`;
const row = (label, folder, size) => `<div class="ba-row"><b>${label}</b>${FRAMES.map((name) => image(folder, name, size)).join('')}</div>`;
const pack = readFileSync(join(here, '..', '..', 'CERTIFICATION_SUBMISSION_PACK.md'), 'utf8');
const field = (tag) => pack.match(new RegExp(`\`\`\`portal:${tag}\\r?\\n(.*?)\\r?\\n`))[1];
const card = `<div class="store-card"><div class="store-icon-54">${icon()}</div><div class="store-card-txt"><b>${field('public-name')}</b><small>${field('short-drive')}</small><p class="store-card-price">$2.99 / month / device</p></div></div>`;
const before = resolve(argv[2]);
const after = join(here, 'png');

writeFileSync(join(here, 'html', 'before-after.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Before and after</title>
<link rel="stylesheet" href="font.css"><link rel="stylesheet" href="../../pine-v4/app.css"><link rel="stylesheet" href="../cert-pack.css"></head><body><div class="board-wrap ba">
<div class="board-head"><div><h1>Listing pictures, before and after</h1><p>Frame 2 is not for submission yet: its clip pictures are samples.</p></div></div>
<section class="grid-sec"><h2>Real store size, 160 px</h2>${row('Before', before, 160)}${row('After', after, 160)}</section>
<section class="grid-sec"><h2>Twice as large, 320 px</h2>${row('Before', before, 320)}${row('After', after, 320)}</section>
<section class="grid-sec"><h2>Icon, title and short description: no change</h2><div class="browse-pair"><div class="browse-surface light">${card}</div><div class="browse-surface dark">${card}</div></div></section>
</div></body></html>\n`);
exit((await render(here, { 'before-after': [1920, 1760, 1] }, [])) ? 1 : 0);
