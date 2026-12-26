// Run after npm run build. The builder and local restore drill use the shipped JS files.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { buildAll, verifyManifestDir, verifyZipBuffer } from '../companion/build-all.mjs';
import { createApp } from '../dist/app.js';
import { createTokenCipher } from '../dist/crypto.js';
import { createZip } from '../dist/incidents/zip.js';
import { silentLogger as logger } from '../dist/log.js';
import { createDatabaseBackup } from '../dist/ops/databaseBackup.js';
import { companionRouter } from '../dist/routes/companion.js';
import { ringWebhookRouter } from '../dist/routes/webhooks.js';
import { openSqliteStores } from '../dist/store/sqlite.js';

const run = promisify(execFile);
const server = 'https://everkeep.test';

function temporary(t) {
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-builder-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test('NAS builds repeat and verify offline, including the embedded origin and sidecar', async t => {
  const outDir = temporary(t);
  const args = ['companion/build-all.mjs', '--targets', 'nas', '--out', outDir];
  await run(process.execPath, args, { env: { ...process.env, EVERKEEP_URL: server } });
  const first = verifyManifestDir(outDir);
  const { manifest, manifestPath } = await buildAll({ server, outDir, targets: 'nas' });
  assert.deepEqual(first, manifest);
  await run(process.execPath, ['companion/build-all.mjs', '--verify-only', '--out', outDir]);
  writeFileSync(manifestPath, JSON.stringify({ ...first, server: 'https://other.test' }));
  assert.throws(() => verifyManifestDir(outDir), /configuration/);
  writeFileSync(manifestPath, JSON.stringify(first));
  const path = join(outDir, first.packages[0].filename);
  writeFileSync(path + '.sha256', 'wrong');
  assert.throws(() => verifyManifestDir(outDir), /sidecar/);
  const data = readFileSync(path);
  data[80] ^= 1;
  writeFileSync(path, data);
  assert.throws(() => verifyManifestDir(outDir), /SHA-256 mismatch/);
});

test('rejects unsafe build targets and non-origin addresses before downloading', async t => {
  const outDir = temporary(t);
  await assert.rejects(buildAll({ server, outDir, targets: 'windows,../other' }), /Unknown target/);
  await assert.rejects(buildAll({ server: 'http://example.com', outDir }), /https/);
  await assert.rejects(buildAll({ server: server + '/login', outDir }), /bare server/);
  assert.equal(existsSync(join(outDir, 'manifest.json')), false);
});

test('archive verifier checks names, corruption, duplicates, required files and compression', () => {
  const data = Buffer.alloc(1024, 7);
  const name = 'Everkeep/example';
  const zip = createZip([{ name, data, compress: true }]);
  assert.deepEqual(verifyZipBuffer(zip, [name]).get(name), data);
  assert.throws(() => verifyZipBuffer(zip, ['missing']), /missing required/);
  assert.throws(() => verifyZipBuffer(zip.subarray(0, -5)), /valid ZIP/);
  for (const path of ['Everkeep/../escape', 'Everkeep/node_modules/x', 'C:/absolute']) {
    assert.throws(() => verifyZipBuffer(createZip([{ name: path, data }])), /Unsafe|node_modules/);
  }
  assert.throws(() => verifyZipBuffer(createZip([{ name, data }, { name, data }])), /Duplicate/);
  const broken = createZip([{ name, data }]);
  broken[60] ^= 1;
  assert.throws(() => verifyZipBuffer(broken), /CRC-32/);
  zip[30] ^= 1;
  assert.throws(() => verifyZipBuffer(zip), /inconsistent/);
});

test('CLI streams built packages and restores a fresh snapshot and an existing encrypted backup in isolation', async t => {
  const work = mkdtempSync(join(tmpdir(), 'everkeep-drill-'));
  let app;
  let stores;
  t.after(() => {
    app?.close();
    stores?.close();
    rmSync(work, { recursive: true, force: true });
  });
  const packagesDir = process.env.TEST_SAVER_DIR || join(work, 'downloads');
  if (!process.env.TEST_SAVER_DIR) await buildAll({ server, outDir: packagesDir, targets: 'nas' });
  const key = randomBytes(32);
  const hmacKey = randomBytes(32).toString('hex');
  const databasePath = join(work, 'live.db');
  const folder = join(work, 'backups');
  stores = openSqliteStores(databasePath);
  stores.checkKey(createTokenCipher(key));
  const backup = await createDatabaseBackup({ databasePath, folder, key, logger }).run();
  const old = databasePath + '.replaced-20000101T010203Z';
  writeFileSync(old, 'untouched');
  const sessions = { read: req => req.headers.cookie === 'test=fixture' ? 'user' : undefined };
  const routers = [
    companionRouter({ sessions, logger, publicBaseUrl: server, packagesDir }).router,
    ringWebhookRouter({ hmacKey, queue: { async add() {} } }),
  ];
  app = createApp({ logger, routers }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const env = {
    ...process.env, NODE_ENV: 'test', BASE_URL: 'http://127.0.0.1:' + app.address().port,
    TOKEN_ENCRYPTION_KEY: key.toString('base64'), TOKEN_ENCRYPTION_KEY_WRAPPED: '',
    EVERKEEP_COOKIE: 'test=fixture', RING_HMAC_KEY: hmacKey,
  };
  const cli = (...args) => run(process.execPath, ['deploy/smoke-test.mjs', '--json',
    ...(process.env.TEST_SAVER_DIR ? ['--expect-companion'] : []), ...args], { env });
  for (const args of [['--db-path', databasePath], ['--backup-dir', folder]]) {
    const { stdout } = await cli(...args);
    assert.equal(JSON.parse(stdout).checks.filter(c => c.status === 'pass').length, 8);
    assert.equal(stdout.includes(env.TOKEN_ENCRYPTION_KEY), false);
  }
  writeFileSync(backup, 'damaged');
  await assert.rejects(cli('--backup-dir', folder), error =>
    error.code === 1 && JSON.parse(error.stdout).checks.at(-1).status === 'fail');
  assert.equal(readFileSync(old, 'utf8'), 'untouched');
  stores.ping();
});
