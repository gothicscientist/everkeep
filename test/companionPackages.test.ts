import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  linkSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadCompanionEnabled, loadCompanionPackagesDir } from '../src/config.js';
import { createZip } from '../src/incidents/zip.js';
import { HMAC_KEY, link, ORIGIN, setup } from './helpers/setup.js';

const version = '0.1.0';
const list = '/api/companion/packages';
const get = '/api/companion/download/';
const zip = createZip([{ name: 'Everkeep/Read me first.txt', data: Buffer.alloc(200_000, 7) }]);
const digest = createHash('sha256').update(zip).digest('hex');
const packages = ['windows', 'macos-arm64', 'macos-x64', 'nas'].map(id => ({
  id, version, platform: id.split('-')[0],
  arch: id === 'nas' ? 'multi' : id === 'macos-arm64' ? 'arm64' : 'x64',
  filename: `Everkeep-${version}-${id === 'windows' ? 'windows-x64' : id}.zip`,
  bytes: zip.length, sha256: digest,
}));
const win = packages[0]!;
const account = { accountId: 'ava1.ring.account.packages', email: 'packages@example.com' };
let temp: string;
let dir: string;
let manifest: string;
let file: string;
let context: ReturnType<typeof setup>;
let cookie: string;

function publish(entries: unknown[], server = ORIGIN) {
  writeFileSync(manifest, JSON.stringify({ version, server, packages: entries }));
}

beforeEach(async () => {
  temp = mkdtempSync(join(tmpdir(), 'everkeep-downloads-'));
  dir = join(temp, 'packages');
  mkdirSync(dir);
  manifest = join(dir, 'manifest.json');
  file = join(dir, win.filename);
  publish(packages);
  for (const pkg of packages) writeFileSync(join(dir, pkg.filename), zip);
  context = setup({ companion: true, companionPackagesDir: dir });
  const res = await link(context, account);
  cookie = res.headers['set-cookie']![0]!.split(';')[0]!;
});

afterEach(async () => {
  await context.queue.idle();
  context.stores.close();
  rmSync(temp, { recursive: true, force: true });
});

const signed = (path: string) => request(context.app).get(path).set('Cookie', cookie);

describe('authenticated package delivery', () => {
  it('requires both an enabled feature and a nonempty directory setting', async () => {
    expect(loadCompanionEnabled({ COMPANION_ENABLED: '1' })).toBe(false);
    expect(loadCompanionEnabled({ COMPANION_ENABLED: 'true' })).toBe(true);
    expect(loadCompanionPackagesDir({ COMPANION_PACKAGES_DIR: ' ' })).toBeUndefined();
    expect(loadCompanionPackagesDir({ COMPANION_PACKAGES_DIR: ' /downloads ' })).toBe('/downloads');
    for (const options of [{ companion: true }, { companion: false, companionPackagesDir: dir }]) {
      const other = setup(options);
      try {
        await request(other.app).get(list).expect(404);
        await request(other.app).get(get + 'windows').expect(404);
      } finally {
        other.stores.close();
      }
    }
  });

  it('requires a valid browser session even on conditional requests', async () => {
    for (const path of [list, get + 'windows']) {
      await request(context.app).get(path).expect(401);
      await request(context.app).get(path).set('Cookie', cookie + 'x')
        .set('If-None-Match', '*').expect(401);
    }
  });

  it('publishes canonical metadata only, streams exact bytes and supports HEAD and revalidation', async () => {
    publish([...packages].reverse().map(p => ({ ...p, secret: 'ignore', downloadPath: '//wrong' })));
    const expected = packages.map(pkg => ({ ...pkg, downloadPath: get + pkg.id }));
    await signed(list).expect(200, { version, packages: expected });
    const etag = '"' + digest + '"';
    for (const pkg of packages) {
      const path = get + pkg.id;
      const res = await signed(path).responseType('blob').expect(200)
        .expect('Content-Type', 'application/zip').expect('X-Content-Type-Options', 'nosniff')
        .expect('Content-Disposition', `attachment; filename="${pkg.filename}"`)
        .expect('Cache-Control', 'private, no-cache').expect('ETag', etag);
      expect(Buffer.compare(res.body, zip)).toBe(0);
      await request(context.app).head(path).set('Cookie', cookie)
        .expect(200).expect('Content-Length', String(zip.length));
      await signed(path).set('If-None-Match', `"old", W/${etag}`).expect(304);
    }
  });

  it('shows the customer where to get the program, before and after a computer is connected', async () => {
    const page = async () => (await signed('/ring/linked').expect(200)).text;
    const links = (text: string) => [...text.matchAll(/href="(\/api\/companion\/download\/[^"]+)"/g)].map(([, to]) => to);
    const all = packages.map(({ id }) => get + id);
    const first = await page();
    expect(links(first)).toEqual(all);
    expect(first).toContain('Get the Everkeep program, open it, then type its code here.');
    for (const path of all) await request(context.app).head(path).set('Cookie', cookie).expect(200);

    await context.stores.companions.add({
      id: 'home-pc', accountId: account.accountId, name: 'Home PC', tokenHash: 'x', pairedAt: 1,
    });
    const later = await page();
    expect(later).toContain('Connect another computer');
    expect(links(later)).toEqual(all);

    // Only what can really be downloaded is offered.
    rmSync(file);
    expect(links(await page())).toEqual(all.slice(1));
    rmSync(manifest);
    const none = await page();
    expect(links(none)).toEqual([]);
    expect(none).toContain('PC or NAS');
  });

  it('does not accept aliases, separators or traversal in a URL or manifest', async () => {
    for (const id of ['macos', 'windows.zip', 'WINDOWS', 'windows%00', '..%5Csecret', '..%2Fmanifest.json', 'constructor']) {
      await signed(get + id).expect(404);
    }
    for (const filename of ['../hidden.zip', 'a\\b.zip', 'other.zip', 'x"\r\n.zip']) {
      publish([{ ...win, filename }]);
      await signed(list).expect(404);
    }
  });

  it('ignores invalid metadata, duplicates, missing files and packages for another host', async () => {
    for (const override of [{ arch: 'multi' }, { bytes: 10 }, { sha256: 'x' }, { version: '1' }, { id: 'unknown' }]) {
      publish([{ ...win, ...override }]);
      await signed(get + win.id).expect(404);
    }
    publish([win, win]);
    await signed(list).expect(404);
    publish(packages, 'https://staging.example');
    await signed(list).expect(404);
    publish(packages);
    rmSync(file);
    expect((await signed(list).expect(200)).body.packages).toHaveLength(3);
    await signed(get + win.id).expect(404);
    writeFileSync(manifest, '{');
    await signed(list).expect(404);
    rmSync(manifest);
    await signed(list).expect(404);
  });

  it('detects same-size replacements before sending cached 304 or a body', async () => {
    publish([win]);
    await signed(list).expect(200);
    renameSync(file, join(temp, 'old'));
    writeFileSync(file, Buffer.alloc(zip.length));
    await signed(get + 'windows').set('If-None-Match', '*').expect(404);
    await signed(list).expect(404);
  });

  it('rejects hard links to files outside the package folder', async () => {
    publish([win]);
    linkSync(file, join(temp, 'outside'));
    await signed(list).expect(404);
  });

  it.skipIf(process.platform === 'win32')('rejects symlinked archives and manifests', async () => {
    publish([win]);
    for (const path of [file, manifest]) {
      const target = join(temp, 'outside');
      renameSync(path, target);
      symlinkSync(target, path);
      await signed(list).expect(404);
      rmSync(path);
      renameSync(target, path);
    }
  });

  it('limits downloads separately from the list and from other accounts', async () => {
    for (let i = 0; i < 20; i++) {
      await request(context.app).head(get + win.id).set('Cookie', cookie).expect(200);
    }
    await signed(get + win.id).expect(429);
    for (let i = 0; i < 60; i++) await signed(list).expect(200);
    await signed(list).expect(429);
    const other = await link(context, { accountId: 'another', email: 'second@example.com' }, 'code-2');
    const theirs = other.headers['set-cookie']![0]!.split(';')[0]!;
    await request(context.app).get(list).set('Cookie', theirs).expect(200);
    await request(context.app).head(get + win.id).set('Cookie', theirs).expect(200);
  });
});

async function smoke(args: string[], env: NodeJS.ProcessEnv) {
  const server = context.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  try {
    return await new Promise<{ code: number; output: string }>((resolve, reject) => {
      execFile(process.execPath, ['deploy/smoke-test.mjs', '--json', ...args], {
        env: { ...process.env, BASE_URL: base, EVERKEEP_COOKIE: '', RING_HMAC_KEY: '', ...env },
        timeout: 15000,
      }, (error, stdout, stderr) => {
        if (error && !stdout) return reject(new Error(stderr));
        resolve({ code: Number(error?.code ?? 0), output: stdout });
      });
    });
  } finally {
    server.close();
  }
}

describe('smoke CLI against a real ephemeral Everkeep server', () => {
  it('verifies signed and unsigned webhooks and all four packages without printing credentials', async () => {
    const { code, output } = await smoke(['--expect-signed', '--expect-companion'], {
      RING_HMAC_KEY: HMAC_KEY, EVERKEEP_COOKIE: cookie,
    });
    expect(output).not.toContain(HMAC_KEY);
    expect(output).not.toContain(cookie);
    expect(code, output).toBe(0);
    expect(JSON.parse(output).checks.map((item: { status: string }) => item.status)).toEqual(Array(7).fill('pass').concat('skip'));
  });

  it('fails closed on a bad key, a missing required cookie or an incomplete release', async () => {
    const result = await smoke(['--expect-companion'], { RING_HMAC_KEY: 'wrong' });
    expect(result.code).toBe(1);
    expect(result.output).toContain('Missing EVERKEEP_COOKIE');
    expect(result.output).toContain('got 401');
    publish([win]);
    const partial = await smoke(['--expect-companion'], { EVERKEEP_COOKIE: cookie });
    expect(partial.code).toBe(1);
    expect(partial.output).toContain('Expected all four packages');
  });
});
