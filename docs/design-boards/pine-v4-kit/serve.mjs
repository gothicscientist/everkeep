// Shows the kit the way the app will serve it, with the app's strict content security policy. Run: node serve.mjs, then open the address.
import { log } from 'node:console';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { argv } from 'node:process';
import { URL } from 'node:url';

// src/app.ts sends default-src 'none' today. These four additions are all the kit needs.
export const CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'";
const here = import.meta.dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const FOLDERS = { assets: 'app', samples: '../pine-v4/assets/small', pages: 'html', emails: 'emails' };
const PUBLIC = join(here, '../../public-pages/site');

export function serve(port = 0) {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replaceAll('\\', '/');
    if (path === '/favicon.ico') return response.writeHead(204).end();
    const [, folder, ...rest] = path.split('/');
    const file = rest.length && FOLDERS[folder] ? join(here, FOLDERS[folder], ...rest) : join(PUBLIC, `${folder || 'index'}.html`);
    if (!existsSync(file) || !statSync(file).isFile()) return response.writeHead(404).end('Not found');
    // Emails carry their own inline styles, as mail apps require.
    const mail = path.startsWith('/pages/email-');
    return response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...(!mail && { 'Content-Security-Policy': CSP }) }).end(readFileSync(file));
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
if (import.meta.filename === realpathSync(argv[1])) {
  const { url } = await serve(4173);
  log(['components-sheet', 'search', 'search-gaps', 'search-empty', 'email-monthly-digest', 'email-gap-alert'].map((name) => `${url}/pages/${name}.html`).concat(['privacy', 'terms', 'delete-data', 'support'].map((name) => `${url}/${name}`)).join('\n'));
}
