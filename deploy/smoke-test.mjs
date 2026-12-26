#!/usr/bin/env node
// Zero-dependency staging/production smoke-test CLI for Everkeep.
//
// Usage:
//   node deploy/smoke-test.mjs --base-url https://<host> [options]
//
// Secrets come only from the environment. Never redirect authenticated probes.
import { Buffer } from 'node:buffer';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';

const ids = ['windows', 'macos-arm64', 'macos-x64', 'nas'];
const { values } = parseArgs({
  options: {
    'base-url': { type: 'string' },
    'expect-companion': { type: 'boolean' },
    'expect-signed': { type: 'boolean' },
    'backup-dir': { type: 'string' },
    'db-path': { type: 'string' },
    'timeout-ms': { type: 'string', default: '60000' },
    json: { type: 'boolean' },
  },
});

function assert(ok, message) {
  if (!ok) throw new Error(message);
}

const env = process.env;
const timeout = Number(values['timeout-ms']);
assert(Number.isInteger(timeout) && timeout > 0 && timeout <= 2_147_483_647, 'Invalid timeout');
const url = new globalThis.URL(values['base-url'] || env.BASE_URL);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
assert((url.protocol === 'https:' || (local && url.protocol === 'http:')) &&
  !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
  'Use an HTTPS origin, or HTTP on loopback');
const baseUrl = url.origin;
const checks = [];

async function check(name, run, skip) {
  const start = Date.now();
  try {
    const detail = skip || await run();
    checks.push({ name, status: skip ? 'skip' : 'pass', detail, ms: Date.now() - start });
  } catch (error) {
    checks.push({ name, status: 'fail', detail: error.message, ms: Date.now() - start });
  }
}

// Keep the timeout active until the last byte, including stalled downloads.
async function probe(path, options, consume) {
  const res = await globalThis.fetch(baseUrl + path, {
    ...options, redirect: 'manual', signal: globalThis.AbortSignal.timeout(timeout),
  });
  try {
    return await consume(res);
  } finally {
    if (!res.bodyUsed) await res.body?.cancel();
  }
}

function expectStatus(res, status) {
  assert(res.status === status, `Expected HTTP ${status}, got ${res.status}`);
}

for (const [name, status] of [['healthz', 'ok'], ['readyz', 'ready']]) {
  await check(name, () => probe('/' + name, {}, async res => {
    expectStatus(res, 200);
    assert((await res.json()).status === status, 'Unexpected service status');
    return status;
  }));
}

await check('security-headers', () => probe('/healthz', {}, res => {
  expectStatus(res, 200);
  const h = res.headers;
  assert(h.get('x-content-type-options') === 'nosniff', 'Expected nosniff');
  assert(/max-age=[1-9]\d*/i.test(h.get('strict-transport-security')), 'Missing HSTS');
  assert(h.get('content-security-policy')?.includes("frame-ancestors 'none'"), 'Missing CSP');
  assert(h.get('referrer-policy') === 'no-referrer', 'Missing no-referrer');
  assert(!h.has('x-powered-by') && !h.has('server'), 'Unexpected server details');
}));

function webhook(signed) {
  // Unknown type and unlinked account. Exercises the queue without a camera or billing action.
  const body = JSON.stringify({
    meta: { time: new Date().toISOString(), request_id: randomUUID(), account_id: 'smoke.test.unlinked' },
    data: { id: 'smoke', type: 'smoke_ping' },
  });
  const mac = signed ? createHmac('sha256', env.RING_HMAC_KEY).update(body).digest('hex') : '0'.repeat(64);
  return probe('/webhooks/ring', {
    method: 'POST', body,
    headers: { 'content-type': 'application/json', 'x-signature': 'sha256=' + mac },
  }, async res => {
    expectStatus(res, signed ? 200 : 401);
    const reply = await res.json();
    assert(signed ? reply.status === 'ok' : reply.error === 'bad_signature', 'Unexpected webhook response');
  });
}

await check('webhook-hmac-reject', () => webhook(false));
await check('webhook-hmac-accept', () => {
  assert(env.RING_HMAC_KEY, 'Missing RING_HMAC_KEY');
  return webhook(true);
}, !env.RING_HMAC_KEY && !values['expect-signed'] && 'No signing key');

const list = '/api/companion/packages';
const download = '/api/companion/download/';
await check('companion-auth-guard', async () => {
  for (const path of [list, download + 'windows']) {
    await probe(path, {}, res => {
      if (res.status !== 404 || values['expect-companion']) expectStatus(res, 401);
    });
  }
});

await check('companion-packages-checksums', async () => {
  assert(env.EVERKEEP_COOKIE, 'Missing EVERKEEP_COOKIE');
  const headers = { cookie: env.EVERKEEP_COOKIE };
  const manifest = await probe(list, { headers }, res => {
    expectStatus(res, 200);
    return res.json();
  });
  const { packages, version } = manifest;
  assert(version && Array.isArray(packages) && packages.length > 0, 'Empty manifest');
  const seen = new Set();
  for (const pkg of packages) {
    const path = download + pkg.id;
    assert(ids.includes(pkg.id) && !seen.has(pkg.id) && path === pkg.downloadPath, 'Unexpected download path');
    seen.add(pkg.id);
    assert(pkg.version === version && /^[a-f0-9]{64}$/.test(pkg.sha256) &&
      Number.isSafeInteger(pkg.bytes) && pkg.bytes > 0, 'Invalid package metadata');
    const etag = '"' + pkg.sha256 + '"';
    await probe(path, { headers }, async res => {
      expectStatus(res, 200);
      const h = res.headers;
      assert(h.get('x-content-type-options') === 'nosniff' &&
        h.get('content-disposition') === `attachment; filename="${pkg.filename}"` &&
        h.get('content-type') === 'application/zip' && h.get('content-length') === String(pkg.bytes) &&
        h.get('etag') === etag, 'Invalid download headers');
      let bytes = 0;
      const hash = createHash('sha256');
      for await (const chunk of res.body) {
        bytes += chunk.byteLength;
        assert(bytes <= pkg.bytes, 'Package too large');
        hash.update(chunk);
      }
      assert(bytes === pkg.bytes && hash.digest('hex') === pkg.sha256, 'Package checksum mismatch');
    });
    await probe(path, { headers: { ...headers, 'if-none-match': etag, 'cache-control': 'max-age=0' } },
      res => expectStatus(res, 304));
  }
  if (values['expect-companion']) assert(seen.size === ids.length, 'Expected all four packages');
  await probe(download + '..%2Fmanifest.json', { headers }, res => expectStatus(res, 404));
  return `${seen.size} verified`;
}, !env.EVERKEEP_COOKIE && !values['expect-companion'] && 'No signed-in cookie');

// Explicit local paths only. Never run the pruning backup job on the live database.
const db = values['db-path'];
const folder = values['backup-dir'];
await check('backup-restore-sanity', async () => {
  assert(!(db && folder), 'Choose --db-path or --backup-dir');
  const { openTokenKey } = await import('../dist/aws/kms.js');
  const { loadTokenKeyConfig } = await import('../dist/config.js');
  const { createTokenCipher } = await import('../dist/crypto.js');
  const { openSqliteStores } = await import('../dist/store/sqlite.js');
  const ops = await import('../dist/ops/databaseBackup.js');
  const key = await openTokenKey(loadTokenKeyConfig(env));
  assert(Buffer.isBuffer(key) && key.length === 32, 'Invalid database key');
  const scratch = mkdtempSync(join(tmpdir(), 'everkeep-smoke-'));
  try {
    let file;
    if (db) {
      const copy = join(scratch, 'source.db');
      await ops.copyDatabase(db, copy);
      file = await ops.createDatabaseBackup({
        databasePath: copy, folder: join(scratch, 'backups'), key, logger: { info() {} },
      }).run();
    } else {
      const latest = readdirSync(folder, { withFileTypes: true })
        .filter(item => item.isFile() && /^everkeep-\d{8}T\d{6}Z\.db\.enc$/.test(item.name))
        .map(item => item.name).sort().at(-1);
      assert(latest, 'No encrypted backup found');
      file = join(folder, latest);
    }
    const databasePath = join(scratch, 'restored.db');
    const result = await ops.restoreDatabase({ file, key, databasePath, folder: folder || scratch });
    const stores = openSqliteStores(databasePath);
    try {
      stores.checkKey(createTokenCipher(key));
      stores.ping();
    } finally {
      stores.close();
    }
    return `Isolated restore passed, ${result.repeated} deletions replayed`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, !db && !folder && 'No local restore source');

const ok = checks.every(item => item.status !== 'fail');
if (values.json) {
  process.stdout.write(JSON.stringify({ ok, baseUrl, checks }) + '\n');
} else {
  for (const item of checks) {
    process.stdout.write(`[${item.status}] ${item.name} ${item.detail || ''}\n`);
  }
}
if (!ok) process.exitCode = 1;
