// Writes app/icons.svg and the sample pages in html/. Run: node build.mjs && node render.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { HOME } from './home.mjs';
import { SEARCH } from './search.mjs';
import { sheet, sheetCss } from './sheet.mjs';
import { sprite } from './parts.mjs';
import { EMAILS } from './emails/samples.mjs';

mkdirSync(new URL('html/', import.meta.url), { recursive: true });
const put = (file, text) => writeFileSync(new URL(file, import.meta.url), text);
put('app/icons.svg', sprite);
put('html/sheet.css', sheetCss);
for (const [name, html] of Object.entries({ 'components-sheet': sheet, ...HOME, ...SEARCH, ...EMAILS })) put(`html/${name}.html`, html);
