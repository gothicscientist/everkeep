// Arranges capture PNGs side by side at a fixed card width so tall phone screens
// stay sharp and readable without caption clipping.
// Run: node sheet.mjs <out.png> <card width> <label=picture.png> ...

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env } from 'node:process';
import { pathToFileURL } from 'node:url';

const [file, widthArg, ...items] = argv.slice(2);
const cardWidth = Number(widthArg);
const dims = (path) => {
  const png = readFileSync(path);
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
};
const cards = items.map((item) => {
  const [label, path] = item.split('=');
  const { w, h } = dims(path);
  return {
    label,
    url: pathToFileURL(resolve(path)).href,
    height: Math.round((cardWidth * h) / w),
  };
});
const totalWidth = cards.length * (cardWidth + 24) + 24;
const maxHeight = Math.max(...cards.map((c) => c.height));
const totalHeight = maxHeight + 82;
const page = join(mkdtempSync(join(tmpdir(), 'everkeep-clips-sheet-')), 'sheet.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}
body{margin:0;padding:18px 24px 24px;display:flex;align-items:flex-start;gap:24px;background:#e4ddcc;font:700 16px/1.25 system-ui,-apple-system,sans-serif;color:#12291e}
figure{margin:0;width:${cardWidth}px;flex:none}
figcaption{margin:0 0 10px;min-height:22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
img{display:block;width:${cardWidth}px;height:auto;border-radius:14px;box-shadow:0 8px 22px -8px rgb(18 41 30 / .28)}
</style>
${cards.map(({ label, url }) => `<figure><figcaption>${label}</figcaption><img src="${url}"></figure>`).join('')}`,
);
execFileSync(
  env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--hide-scrollbars',
    '--allow-file-access-from-files',
    `--screenshot=${resolve(file)}`,
    `--window-size=${totalWidth},${totalHeight}`,
    pathToFileURL(page).href,
  ],
  { stdio: 'ignore' },
);
