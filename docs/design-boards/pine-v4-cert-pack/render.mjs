// Renders all Board 006 PNGs using ../pine-v4/render.mjs and copies them to Shared/design-boards/pine-v4-cert-pack/.
// Run: node build.mjs && node render.mjs

import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { argv, exit } from 'node:process';
import { log } from 'node:console';
import { render } from '../pine-v4/render.mjs';

const FRAME = [1024, 1024, 1];
const JOBS = {
  // Variant A — 180-Day Ownership / Loss-Aversion Lead (Drive-only default)
  'variant-a-1-outlives-180': FRAME,
  'variant-a-2-saves-drive': FRAME,
  'variant-a-3-plain-mp4': FRAME,
  'variant-a-4-whole-case': FRAME,
  'variant-a-5-price': FRAME,
  'variant-a-sheet': [5352, 1288, 0.5],

  // Variant B — Plain MP4 + Incident Clear-Record Differentiation Lead (Drive-only default)
  'variant-b-1-plain-mp4-lead': FRAME,
  'variant-b-2-clear-record': FRAME,
  'variant-b-3-outlives-180': FRAME,
  'variant-b-4-saves-drive': FRAME,
  'variant-b-5-price': FRAME,
  'variant-b-sheet': [5352, 1288, 0.5],

  // PC/NAS Swap Frames (Gated behind Ring Q#1 written approval per DEC-005)
  'swap-pc-nas-saves': FRAME,
  'swap-pc-nas-plain-mp4': FRAME,
  'swap-pc-nas-sheet': [2184, 1288, 0.75],

  // Store Grid Legibility Proof (54px icon cards, 160px mobile grid, 320px detail strip)
  'store-grid-legibility': [1920, 1480, 1],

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
