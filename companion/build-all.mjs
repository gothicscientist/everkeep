// Builds all Everkeep companion saver packages (Windows x64, macOS arm64 + x64, NAS)
// configured for a target server URL, verifies every zip, and writes a deterministic manifest.json.
//
// Run after `npm ci` and `npm run build`:
//   node companion/build-all.mjs --server https://<everkeep-host> [--out <folder>] [--targets all|windows,macos-arm64,macos-x64,nas]
//   node companion/build-all.mjs --verify-only [--out <folder>]
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { crc32, inflateRawSync } from 'node:zlib';
import { serverUrl } from '../dist/companion/sync.js';
import { createZip } from '../dist/incidents/zip.js';

const NODE_VERSION = 'v24.24.0';
const WIN_X64_SHA256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc';

export const TARGETS = [
  {
    id: 'windows',
    platform: 'windows',
    arch: 'x64',
    filename: (version) => `Everkeep-${version}-windows-x64.zip`,
    requiredEntries: [
      'Everkeep/Set up Everkeep.cmd',
      'Everkeep/Read me first.txt',
      'Everkeep/app/node.exe',
      'Everkeep/app/everkeep.json',
      'Everkeep/app/dist/companion/main.js',
    ],
  },
  {
    id: 'macos-arm64',
    platform: 'macos',
    arch: 'arm64',
    filename: (version) => `Everkeep-${version}-macos-arm64.zip`,
    requiredEntries: [
      'Everkeep/Set up Everkeep.command',
      'Everkeep/Read me first.txt',
      'Everkeep/app/bin/node',
      'Everkeep/app/everkeep.json',
      'Everkeep/app/dist/companion/main.js',
    ],
  },
  {
    id: 'macos-x64',
    platform: 'macos',
    arch: 'x64',
    filename: (version) => `Everkeep-${version}-macos-x64.zip`,
    requiredEntries: [
      'Everkeep/Set up Everkeep.command',
      'Everkeep/Read me first.txt',
      'Everkeep/app/bin/node',
      'Everkeep/app/everkeep.json',
      'Everkeep/app/dist/companion/main.js',
    ],
  },
  {
    id: 'nas',
    platform: 'nas',
    arch: 'multi',
    filename: (version) => `Everkeep-${version}-nas.zip`,
    requiredEntries: [
      'Everkeep/docker-compose.yml',
      'Everkeep/Read me first.txt',
      'Everkeep/app/package.json',
      'Everkeep/app/dist/companion/main.js',
    ],
  },
];

const TARGET_BY_ID = new Map(TARGETS.map((target) => [target.id, target]));
const here = import.meta.dirname;
const root = resolve(here, '..');

function findEocd(zip) {
  const min = Math.max(0, zip.length - 65_557);
  for (let pos = zip.length - 22; pos >= min; pos--) {
    if (zip.readUInt32LE(pos) === 0x06054b50) {
      const commentLen = zip.readUInt16LE(pos + 20);
      if (pos + 22 + commentLen === zip.length) return pos;
    }
  }
  throw new Error('Not a valid ZIP archive: missing end-of-central-directory record');
}

function readZipEntries(zip) {
  const eocd = findEocd(zip);
  const count = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory header');
    }
    const method = zip.readUInt16LE(at + 10);
    const expectedCrc = zip.readUInt32LE(at + 16);
    const compressedSize = zip.readUInt32LE(at + 20);
    const uncompressedSize = zip.readUInt32LE(at + 24);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const localOffset = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLen);

    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Corrupt ZIP local header for ${name}`);
    }
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    if (entries.has(name) || zip.readUInt16LE(localOffset + 8) !== method ||
        zip.toString('utf8', localOffset + 30, localOffset + 30 + localNameLen) !== name) {
      throw new Error(`Duplicate or inconsistent ZIP entry: ${name}`);
    }
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) throw new Error(`Truncated ZIP entry: ${name}`);

    const raw = zip.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = inflateRawSync(raw, { maxOutputLength: 256 * 1024 * 1024 });
    else throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);

    if (data.length !== uncompressedSize) {
      throw new Error(`ZIP size mismatch for ${name}: got ${data.length}, expected ${uncompressedSize}`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`ZIP CRC-32 mismatch for ${name}`);
    }
    entries.set(name, data);
    at += 46 + nameLen + extraLen + commentLen;
  }
  if (at !== eocd) throw new Error('Invalid central directory size');
  return entries;
}

/** Verifies ZIP integrity, CRC-32 of every entry, absence of node_modules/traversal, and required files. */
export function verifyZipBuffer(zip, requiredEntries = []) {
  const entries = readZipEntries(zip);
  for (const name of entries.keys()) {
    if (!name.startsWith('Everkeep/') || name.includes(':') || name.includes('..') || name.includes('\\')) {
      throw new Error(`Unsafe ZIP entry path: ${name}`);
    }
    if (name.includes('/node_modules/') || name.startsWith('node_modules/')) {
      throw new Error(`Unexpected node_modules in package ZIP: ${name}`);
    }
  }
  for (const required of requiredEntries) {
    if (!entries.has(required)) {
      throw new Error(`Package ZIP is missing required entry: ${required}`);
    }
  }
  return entries;
}

/** Also used by the single-platform PowerShell entry point. */
export async function buildWindows(address, outDir, version) {
  const stem = `node-${NODE_VERSION}-win-x64`;
  const url = `https://nodejs.org/dist/${NODE_VERSION}/${stem}.zip`;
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
  if (actual !== WIN_X64_SHA256) {
    throw new Error(`Node.js win-x64 download has checksum ${actual}, expected ${WIN_X64_SHA256}`);
  }
  const extracted = readZipEntries(archive);
  const nodeExe = extracted.get(`${stem}/node.exe`);
  const license = extracted.get(`${stem}/LICENSE`);
  if (!nodeExe?.length) throw new Error('Node.js win-x64 archive has no node.exe');
  if (!license?.length) throw new Error('Node.js win-x64 archive has no LICENSE');

  // Keep the Windows publisher check in addition to the pinned digest on every host.
  if (process.platform === 'win32') {
    const work = mkdtempSync(join(tmpdir(), 'everkeep-publisher-'));
    try {
      writeFileSync(join(work, 'node.exe'), nodeExe);
      execFileSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), [
        '-NoProfile', '-NonInteractive', '-Command',
        "$s = Get-AuthenticodeSignature -LiteralPath ./node.exe; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'OpenJS Foundation') { exit 1 }",
      ], { cwd: work });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  mkdirSync(outDir, { recursive: true });
  const program = join(root, 'dist', 'companion');
  const winDir = join(here, 'windows');
  const crlf = (name) =>
    Buffer.from(readFileSync(join(winDir, name), 'utf8').replace(/\r?\n/g, '\r\n'), 'ascii');
  const ps1Names = ['common', 'setup', 'status', 'uninstall', 'install-task', 'uninstall-task'];
  const about = JSON.stringify({ version, server: address, node: NODE_VERSION });

  const entries = [
    { name: 'Everkeep/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/Set up Everkeep.cmd', data: crlf('Set up Everkeep.cmd'), mode: 0o644 },
    { name: 'Everkeep/Read me first.txt', data: crlf('Read me first.txt'), mode: 0o644 },
    { name: 'Everkeep/app/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/app/node.exe', data: nodeExe, mode: 0o755, compress: true },
    { name: 'Everkeep/app/LICENSE-node.txt', data: license, mode: 0o644, compress: true },
    { name: 'Everkeep/app/package.json', data: Buffer.from('{"type":"module"}'), mode: 0o644 },
    { name: 'Everkeep/app/everkeep.json', data: Buffer.from(about), mode: 0o644 },
    { name: 'Everkeep/app/dist/', data: Buffer.alloc(0), mode: 0o755 },
    { name: 'Everkeep/app/dist/companion/', data: Buffer.alloc(0), mode: 0o755 },
    ...readdirSync(program)
      .filter((name) => name.endsWith('.js') && name !== 'packages.js')
      .sort()
      .map((name) => ({
        name: `Everkeep/app/dist/companion/${name}`,
        data: readFileSync(join(program, name)),
        mode: 0o644,
        compress: true,
      })),
    { name: 'Everkeep/app/windows/', data: Buffer.alloc(0), mode: 0o755 },
    ...ps1Names.map((name) => ({
      name: `Everkeep/app/windows/${name}.ps1`,
      data: readFileSync(join(winDir, `${name}.ps1`)),
      mode: 0o644,
      compress: true,
    })),
  ];

  const zip = createZip(entries.map(entry => ({ ...entry, mtime: 0 })));
  const path = join(outDir, `Everkeep-${version}-windows-x64.zip`);
  writeFileSync(path, zip);
  writeFileSync(
    `${path}.sha256`,
    `${createHash('sha256').update(zip).digest('hex')}  ${basename(path)}\n`,
  );
  return path;
}

async function buildTarget(target, address, outDir, version) {
  if (target.id === 'windows') return buildWindows(address, outDir, version);
  const args = [join(here, target.platform, 'build-package.mjs'), '--server', address, '--out', outDir];
  if (target.platform === 'macos') args.push('--arch', target.arch);
  execFileSync(process.execPath, args);
  return join(outDir, target.filename(version));
}

function verifySidecarSha256(zipPath, sha256) {
  const sidecar = `${zipPath}.sha256`;
  const line = readFileSync(sidecar, 'utf8').trim();
  const expected = `${sha256}  ${basename(zipPath)}`;
  if (line.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(`Checksum sidecar mismatch for ${basename(zipPath)}`);
  }
}

function verifyTarget(zip, target, server, version) {
  if (!server || serverUrl(server) !== server) throw new Error('Invalid server origin');
  const entries = verifyZipBuffer(zip, target.requiredEntries);
  if (target.id === 'nas') {
    const compose = entries.get('Everkeep/docker-compose.yml').toString();
    if (compose.split('\n').some(line => line.trim() === `EVERKEEP_SERVER: ${server}`)) return;
  } else {
    const info = JSON.parse(entries.get('Everkeep/app/everkeep.json'));
    if (info.server === server && info.version === version &&
        (target.platform !== 'macos' || info.arch === target.arch)) return;
  }
  throw new Error(`Unexpected package configuration for ${target.id}`);
}

export function verifyManifestDir(outDir) {
  const resolvedOut = resolve(outDir);
  const manifestPath = join(resolvedOut, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (typeof manifest?.version !== 'string' || !Array.isArray(manifest?.packages) || manifest.packages.length === 0) {
    throw new Error('manifest.json must contain version and a non-empty packages array');
  }
  const seen = new Set();
  for (const pkg of manifest.packages) {
    const target = TARGET_BY_ID.get(pkg.id);
    if (!target) throw new Error(`Unknown package id in manifest.json: ${pkg.id}`);
    if (pkg.platform !== target.platform || pkg.arch !== target.arch) {
      throw new Error(`Manifest platform/arch mismatch for ${pkg.id}`);
    }
    if (seen.has(pkg.id) || pkg.version !== manifest.version) throw new Error('Duplicate package or version mismatch');
    seen.add(pkg.id);
    if (pkg.filename !== target.filename(manifest.version) || !/^[A-Za-z0-9._-]+\.zip$/.test(pkg.filename)) {
      throw new Error(`Unsafe filename in manifest.json: ${pkg.filename}`);
    }
    const zipPath = join(resolvedOut, pkg.filename);
    const info = lstatSync(zipPath);
    if (!info.isFile()) throw new Error('Expected a regular ZIP file');
    const bytes = info.size;
    if (bytes !== pkg.bytes) {
      throw new Error(`Size mismatch for ${pkg.filename}: disk ${bytes}, manifest ${pkg.bytes}`);
    }
    const zip = readFileSync(zipPath);
    const sha256 = createHash('sha256').update(zip).digest('hex');
    if (sha256 !== pkg.sha256) {
      throw new Error(`SHA-256 mismatch for ${pkg.filename}: disk ${sha256}, manifest ${pkg.sha256}`);
    }
    verifySidecarSha256(zipPath, sha256);
    verifyTarget(zip, target, manifest.server, manifest.version);
  }
  return manifest;
}

export async function buildAll({ server, outDir = join(root, 'out'), targets = 'all' }) {
  if (!server) throw new Error('Needs --server https://<everkeep-host> (or EVERKEEP_URL)');
  const address = serverUrl(server);
  if (server !== address && server !== address + '/') throw new Error('Use a bare server origin');
  if (!existsSync(join(root, 'dist', 'companion', 'main.js'))) {
    throw new Error('Run npm run build first.');
  }
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const selectedIds =
    targets === 'all'
      ? TARGETS.map((t) => t.id)
      : String(targets)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
  if (selectedIds.length === 0) throw new Error('No build targets selected');
  for (const id of selectedIds) {
    if (!TARGET_BY_ID.has(id)) {
      throw new Error(`Unknown target "${id}". Use: ${TARGETS.map((t) => t.id).join(', ')}`);
    }
  }
  // Keep deterministic canonical order regardless of flag ordering.
  const selected = TARGETS.filter((target) => selectedIds.includes(target.id));
  const resolvedOut = resolve(outDir);
  mkdirSync(resolvedOut, { recursive: true });

  const packages = [];
  for (const target of selected) {
    const zipPath = await buildTarget(target, address, resolvedOut, version);
    const zip = readFileSync(zipPath);
    verifyTarget(zip, target, address, version);
    const sha256 = createHash('sha256').update(zip).digest('hex');
    verifySidecarSha256(zipPath, sha256);
    packages.push({
      id: target.id,
      platform: target.platform,
      arch: target.arch,
      filename: basename(zipPath),
      bytes: zip.length,
      sha256,
      version,
    });
  }

  const manifest = { version, server: address, packages };
  const manifestPath = join(resolvedOut, 'manifest.json');
  const tmpPath = `${manifestPath}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, manifestPath);
  return { manifest, manifestPath };
}

const isMain = resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({
    options: {
      server: { type: 'string' },
      out: { type: 'string', default: join(root, 'out') },
      targets: { type: 'string', default: 'all' },
      'verify-only': { type: 'boolean', default: false },
    },
  });
  if (values['verify-only']) {
    const manifest = verifyManifestDir(values.out);
    process.stdout.write(
      `Verified ${manifest.packages.length} package(s) in ${resolve(values.out)} (v${manifest.version})\n`,
    );
  } else {
    const { manifest, manifestPath } = await buildAll({
      server: values.server || process.env.EVERKEEP_URL,
      outDir: values.out,
      targets: values.targets,
    });
    process.stdout.write(`${manifestPath}\n`);
    for (const pkg of manifest.packages) {
      process.stdout.write(`  ${pkg.id.padEnd(12)} ${pkg.filename} (${pkg.bytes} bytes) ${pkg.sha256}\n`);
    }
  }
}
