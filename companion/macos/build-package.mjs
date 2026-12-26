// Makes the macOS download: a zip with everything Everkeep needs, Node.js included.
// Run after `npm ci` and `npm run build`:
//   node companion/macos/build-package.mjs --server https://<everkeep-host> [--arch arm64|x64|all] [--out <folder>]
// To move to another Node.js version, copy its checksums from
// https://nodejs.org/dist/<version>/SHASUMS256.txt
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { serverUrl } from '../../dist/companion/sync.js';
import { createZip } from '../../dist/incidents/zip.js';

const NODE_VERSION = 'v24.24.0';
const NODE_SHA256 = {
  arm64: 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
  x64: '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272',
};

const here = import.meta.dirname;
const root = resolve(here, '../..');
const defaultArch = process.platform === 'darwin' && process.arch === 'x64' ? 'x64' : 'arm64';
const { values } = parseArgs({
  options: {
    server: { type: 'string' },
    arch: { type: 'string', default: defaultArch },
    out: { type: 'string', default: join(root, 'out') },
  },
});

if (!values.server) throw new Error('Needs --server https://<everkeep-host>');
const address = serverUrl(values.server);

const arches =
  values.arch === 'all'
    ? ['arm64', 'x64']
    : values.arch === 'arm64' || values.arch === 'x64'
      ? [values.arch]
      : null;
if (!arches) throw new Error('Use --arch arm64, x64, or all');

const program = join(root, 'dist', 'companion');
if (!existsSync(join(program, 'main.js'))) throw new Error('Run npm run build first.');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

function readNullTerminated(buffer, start, length) {
  const end = buffer.indexOf(0, start);
  const stop = end !== -1 && end < start + length ? end : start + length;
  return buffer.toString('utf8', start, stop);
}

function readTarSize(buffer, start) {
  // GNU base-256 encoding when the high bit is set; standard ASCII octal otherwise.
  if ((buffer[start] & 0x80) !== 0) {
    let size = 0;
    for (let i = 1; i < 12; i++) size = size * 256 + buffer[start + i];
    return size;
  }
  const text = readNullTerminated(buffer, start, 12).trim();
  return text ? parseInt(text, 8) : 0;
}

/** Extracts selected regular files from a .tar.gz archive without external tools. */
function extractFromTarGz(tarGz, wantedPaths) {
  const tar = gunzipSync(tarGz);
  const wanted = new Set(wantedPaths);
  const found = new Map();
  let offset = 0;
  while (offset + 512 <= tar.length && found.size < wanted.size) {
    let empty = true;
    for (let i = 0; i < 512; i++) {
      if (tar[offset + i] !== 0) {
        empty = false;
        break;
      }
    }
    if (empty) break;

    const name = readNullTerminated(tar, offset, 100);
    const prefix = readNullTerminated(tar, offset + 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const size = readTarSize(tar, offset + 124);
    const type = tar[offset + 156];
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.length) throw new Error('Corrupt Node.js archive');
    if ((type === 0 || type === 48) && wanted.has(fullName)) {
      found.set(fullName, Buffer.from(tar.subarray(dataStart, dataEnd)));
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return found;
}

async function downloadNode(arch) {
  const stem = `node-${NODE_VERSION}-darwin-${arch}`;
  const url = `https://nodejs.org/dist/${NODE_VERSION}/${stem}.tar.gz`;
  const expected = NODE_SHA256[arch];
  let archive;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await globalThis.fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
      archive = Buffer.from(await response.arrayBuffer());
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await wait(5_000 * attempt);
    }
  }
  const actual = createHash('sha256').update(archive).digest('hex');
  if (actual !== expected) {
    throw new Error(`Node.js ${arch} download has checksum ${actual}, expected ${expected}`);
  }

  const nodePath = `${stem}/bin/node`;
  const licensePath = `${stem}/LICENSE`;
  const files = extractFromTarGz(archive, [nodePath, licensePath]);
  const nodeBin = files.get(nodePath);
  const license = files.get(licensePath);
  if (!nodeBin?.length) throw new Error(`Node.js ${arch} archive has no bin/node`);
  if (!license?.length) throw new Error(`Node.js ${arch} archive has no LICENSE`);

  if (process.platform === 'darwin') {
    const temp = mkdtempSync(join(tmpdir(), 'everkeep-codesign-'));
    try {
      const binary = join(temp, 'node');
      writeFileSync(binary, nodeBin);
      chmodSync(binary, 0o755);
      execFileSync('/usr/bin/codesign', ['--verify', '--strict', binary], { stdio: 'pipe' });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  return { nodeBin, license };
}

const text = (name) => Buffer.from(readFileSync(join(here, name), 'utf8').replaceAll('\r\n', '\n'));
const companionJs = readdirSync(program)
  .filter((name) => name.endsWith('.js') && name !== 'packages.js')
  .sort()
  .map((name) => ({
    name: `Everkeep/app/dist/companion/${name}`,
    data: readFileSync(join(program, name)),
    mode: 0o644,
    compress: true,
  }));

const outDir = resolve(values.out);
mkdirSync(outDir, { recursive: true });

for (const arch of arches) {
  const { nodeBin, license } = await downloadNode(arch);
  const about = JSON.stringify({ version, server: address, node: NODE_VERSION, arch });
  const entries = [
    { name: 'Everkeep/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/Set up Everkeep.command', data: text('Set up Everkeep.command'), mode: 0o755 },
    { name: 'Everkeep/Read me first.txt', data: text('Read me first.txt'), mode: 0o644 },
    { name: 'Everkeep/app/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/app/bin/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/app/bin/node', data: nodeBin, mode: 0o755, compress: true },
    { name: 'Everkeep/app/LICENSE-node.txt', data: license, mode: 0o644, compress: true },
    { name: 'Everkeep/app/package.json', data: Buffer.from('{"type":"module"}'), mode: 0o644 },
    { name: 'Everkeep/app/everkeep.json', data: Buffer.from(about), mode: 0o644 },
    { name: 'Everkeep/app/dist/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/app/dist/companion/', data: Buffer.alloc(0), mode: 0o755 },
    ...companionJs,
    { name: 'Everkeep/app/macos/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/app/macos/common.sh', data: text('common.sh'), mode: 0o644, compress: true },
    { name: 'Everkeep/app/macos/setup.sh', data: text('setup.sh'), mode: 0o755, compress: true },
    { name: 'Everkeep/app/macos/status.sh', data: text('status.sh'), mode: 0o755, compress: true },
    { name: 'Everkeep/app/macos/uninstall.sh', data: text('uninstall.sh'), mode: 0o755, compress: true },
    {
      name: 'Everkeep/app/macos/install-agent.sh',
      data: text('install-agent.sh'),
      mode: 0o755,
      compress: true,
    },
    {
      name: 'Everkeep/app/macos/uninstall-agent.sh',
      data: text('uninstall-agent.sh'),
      mode: 0o755,
      compress: true,
    },
  ];

  const zip = createZip(entries.map(entry => ({ ...entry, mtime: 0 })));
  const path = join(outDir, `Everkeep-${version}-macos-${arch}.zip`);
  writeFileSync(path, zip);
  writeFileSync(
    `${path}.sha256`,
    `${createHash('sha256').update(zip).digest('hex')}  ${basename(path)}\n`,
  );
  process.stdout.write(`${path}\n`);
}
