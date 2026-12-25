// Puts captures side by side on one picture, so a reviewer can compare them.
// Run: node sheet.mjs <out.png> <picture height> <label=picture.png> ...

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env } from 'node:process';
import { pathToFileURL } from 'node:url';

const [file, tall, ...items] = argv.slice(2);
const height = Number(tall);
/** A PNG keeps its size in bytes 16 to 23. */
const ratio = (path) => {
  const png = readFileSync(path);
  return png.readUInt32BE(16) / png.readUInt32BE(20);
};
const cards = items.map((item) => {
  const [label, path] = item.split('=');
  return { label, url: pathToFileURL(resolve(path)).href, width: Math.round(height * ratio(path)) };
});
const width = cards.reduce((sum, card) => sum + card.width + 20, 20);
const page = join(mkdtempSync(join(tmpdir(), 'everkeep-sheet-')), 'sheet.html');
writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:14px 20px 20px;display:flex;gap:20px;background:#dcd5c2;font:700 17px/1 system-ui;color:#12291e}
figure{margin:0}figcaption{height:28px}img{display:block;height:${height}px;border-radius:12px}</style>
${cards.map(({ label, url }) => `<figure><figcaption>${label}</figcaption><img src="${url}"></figure>`).join('')}`);
execFileSync(env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--hide-scrollbars', '--allow-file-access-from-files',
  `--screenshot=${resolve(file)}`, `--window-size=${width},${height + 62}`, pathToFileURL(page).href,
], { stdio: 'ignore' });
