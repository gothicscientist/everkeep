// Renders all Board 006 PNGs using ../pine-v4/render.mjs and copies them to Shared/design-boards/pine-v4-cert-pack/.
// Run: node build.mjs && node render.mjs

import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { argv, exit } from 'node:process';
import { log } from 'node:console';
import { render } from '../pine-v4/render.mjs';

const FRAME = [1024, 1024, 1];
const JOBS = {
  // The listing set in store order. Frame 1 is also the main image.
  '1-plain-mp4': FRAME,
  '2-saves-itself': FRAME,
  '3-past-180-days': FRAME,
  '4-whole-case': FRAME,
  '5-price': FRAME,
  'listing-sheet': [5352, 1288, 0.5],

  // PC/NAS swap frames: do not submit before Ring's written approval (Question #1, DEC-005)
  'swap-1-pc-nas-plain-mp4': FRAME,
  'swap-2-pc-nas-saves': FRAME,
  'swap-sheet': [2184, 1288, 0.75],

  'store-grid-illustration': [1920, 1480, 1],

  // Production motion-app.css showcase
  'motion-app-states': [1680, 1060, 1],
};

const problems = await render(import.meta.dirname, JOBS, argv.slice(2));

// Copy rendered PNGs into the canonical Shared folder for Chief of Staff / Founder visibility.
const sharedOut = 'C:/Users/Bharat/OpenBot/Shared/design-boards/pine-v4-cert-pack';
mkdirSync(sharedOut, { recursive: true });
const pngDir = join(import.meta.dirname, 'png');
let copied = 0;
for (const file of readdirSync(pngDir).filter((f) => f.endsWith('.png'))) {
  copyFileSync(join(pngDir, file), join(sharedOut, file));
  copied++;
}
log(`Copied ${copied} PNGs to ${sharedOut}`);
exit(problems ? 1 : 0);
