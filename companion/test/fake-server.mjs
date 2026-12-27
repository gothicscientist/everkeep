// Stands in for Everkeep in the package tests: approves every code at once, offers one clip,
// and writes what it was asked to a file. With a file "offer-old" beside that one it also offers
// a clip of 200 days ago, and with "remove-old" it wants that clip gone.
// Not the real server: see test/companion.test.ts.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { argv } from 'node:process';
import { URL } from 'node:url';

const folder = argv[2];
const clip = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom sample clip')]);
let token = 0;
let paired = false;
let saved = false;
let oldSaved = false;
const DAY_MS = 24 * 60 * 60_000;
const oldTime = Date.now() - 200 * DAY_MS;
const wants = (what) => existsSync(join(folder, what));

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  req.resume();
  appendFileSync(join(folder, 'requests.txt'), `${req.method} ${url.pathname}\n`);
  if (url.pathname === '/api/companion/pair/start') {
    const approveUrl = `http://127.0.0.1:${server.address().port}/ring/linked`;
    return json(201, { code: 'ABCD-EFGH', secret: 's', expiresInSeconds: 600, approveUrl });
  }
  if (url.pathname === '/api/companion/pair/poll') {
    paired = true;
    return json(200, { token: `token-${++token}` });
  }
  if (!paired || req.headers.authorization !== `Bearer token-${token}`) {
    return json(401, { error: 'not_paired' });
  }
  if (url.pathname === '/api/companion/jobs') {
    const files = [{ part: 1, folders: ['Front Door', '2026-12-25'], name: '13-59-35 Motion.mp4' }];
    const jobs = saved ? [] : [{ clipId: 'clip-1', version: '1', files }];
    if (wants('offer-old') && !oldSaved) {
      const date = new Date(oldTime).toISOString().slice(0, 10);
      const file = { part: 1, folders: ['Front Door', date], name: 'old.mp4' };
      jobs.push({ clipId: 'clip-old', version: '1', files: [file] });
    }
    const before = Date.now() - 100 * DAY_MS;
    const copies = [[createHash('sha256').update(clip).digest('hex')]];
    const old = { clipId: 'clip-old', eventTime: oldTime, before, copies };
    return json(200, { jobs, ...(wants('remove-old') && { remove: [old] }) });
  }
  if (url.pathname === '/api/companion/clips/clip-old/remove') {
    return json(200, { remove: true, now: Date.now() });
  }
  if (/^\/api\/companion\/clips\/clip-(1|old)\/parts\/1$/.test(url.pathname)) {
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': clip.length });
    return res.end(clip);
  }
  if (url.pathname === '/api/companion/clips/clip-1/done') saved = true;
  else if (url.pathname === '/api/companion/clips/clip-old/done') oldSaved = true;
  else if (url.pathname === '/api/companion/unpair') paired = false;
  else if (url.pathname !== '/api/companion/clips/clip-old/removed') return json(404, {});
  res.writeHead(204).end();
});
server.listen(0, '127.0.0.1', () => {
  writeFileSync(join(folder, 'port.txt'), String(server.address().port));
});
