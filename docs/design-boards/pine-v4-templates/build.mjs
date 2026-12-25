// Writes the Board 005 production HTML pages into html/. Run: node build.mjs && node render.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { AUTH } from './auth.mjs';
import { COMPANION } from './companion.mjs';
import { INCIDENTS } from './incidents.mjs';
import { SETTINGS } from './settings.mjs';

export const PAGES = { ...INCIDENTS, ...AUTH, ...SETTINGS, ...COMPANION };

mkdirSync(new URL('html/', import.meta.url), { recursive: true });
for (const [name, html] of Object.entries(PAGES)) {
  writeFileSync(new URL(`html/${name}.html`, import.meta.url), html);
}
