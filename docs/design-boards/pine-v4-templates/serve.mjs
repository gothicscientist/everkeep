// Serves Board 005 templates under the app's strict CSP. Uses ../pine-v4-kit/app when present, else ./vendor/app.
import { log } from 'node:console';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { argv } from 'node:process';
import { URL } from 'node:url';

export const CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'";
const here = import.meta.dirname;
const kitApp = join(here, '../pine-v4-kit/app');
const appRoot = existsSync(kitApp) ? kitApp : join(here, 'vendor/app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

export function serve(port = 0) {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replaceAll('\\', '/');
    if (path === '/favicon.ico') return response.writeHead(204).end();
    const [, folder, ...rest] = path.split('/');
    let file;
    if (folder === 'assets' && rest.join('/') === 'templates.css') file = join(here, 'templates.css');
    else if (folder === 'assets') file = join(appRoot, ...rest);
    else if (folder === 'samples') file = join(here, '../pine-v4/assets/small', ...rest);
    else if (folder === 'pages') file = join(here, 'html', ...rest);
    if (!file || !existsSync(file) || !statSync(file).isFile()) return response.writeHead(404).end('Not found');
    return response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP }).end(readFileSync(file));
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

if (import.meta.filename === realpathSync(argv[1])) {
  const { url } = await serve(4174);
  log(`${url}/pages/incidents-timeline.html`);
}
