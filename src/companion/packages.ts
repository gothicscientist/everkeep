/** Read only the four known installer names from an operator-owned, read-only folder. */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { type FileHandle, lstat, open, realpath } from 'node:fs/promises';
import { join } from 'node:path';

const targets = [
  { id: 'windows', platform: 'windows', arch: 'x64', suffix: 'windows-x64' },
  { id: 'macos-arm64', platform: 'macos', arch: 'arm64', suffix: 'macos-arm64' },
  { id: 'macos-x64', platform: 'macos', arch: 'x64', suffix: 'macos-x64' },
  { id: 'nas', platform: 'nas', arch: 'multi', suffix: 'nas' },
] as const;

interface PackageInfo {
  id: string;
  platform: string;
  arch: string;
  filename: string;
  bytes: number;
  sha256: string;
  version: string;
  downloadPath: string;
}

// Only literal or generated basenames reach here. Reject links, directories and special files.
// Use the same descriptor for verification and streaming even during an atomic replacement.
async function regular(root: string, name: string) {
  const path = join(root, name);
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n) return;
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat({ bigint: true });
    if (info.isFile() && info.dev === before.dev && info.ino === before.ino) return { file, info };
  } catch (error) {
    await file.close();
    throw error;
  }
  await file.close();
}

async function readManifest(root: string, origin: string): Promise<PackageInfo[]> {
  const opened = await regular(root, 'manifest.json');
  if (!opened) return [];
  try {
    if (opened.info.size > 16_384n) return [];
    const raw = JSON.parse(await opened.file.readFile('utf8'));
    const version = raw?.version;
    if (raw?.server !== origin || typeof version !== 'string' ||
        !/^[0-9][a-zA-Z0-9.+-]{0,63}$/.test(version) || !Array.isArray(raw.packages) ||
        raw.packages.length > targets.length) return [];
    const result: PackageInfo[] = [];
    for (const { id, platform, arch, suffix } of targets) {
      const matches = raw.packages.filter((entry: PackageInfo) => entry?.id === id);
      if (matches.length !== 1) continue;
      const item = matches[0];
      const filename = `Everkeep-${version}-${suffix}.zip`;
      if (item.platform !== platform || item.arch !== arch || item.version !== version ||
          item.filename !== filename || !Number.isSafeInteger(item.bytes) || item.bytes <= 0 ||
          typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(item.sha256)) continue;
      result.push({
        id, platform, arch, version, filename, bytes: item.bytes, sha256: item.sha256,
        downloadPath: `/api/companion/download/${id}`,
      });
    }
    return result;
  } finally {
    await opened.file.close();
  }
}

async function digest(file: FileHandle) {
  const hash = createHash('sha256');
  for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
  return hash.digest('hex');
}

export function createPackageStore(directory: string, origin: string) {
  // One digest per platform. Concurrent requests for the same file share the first read.
  const cache = new Map<string, { key: string; hash: Promise<string> }>();
  async function verified(root: string, pkg: PackageInfo) {
    const opened = await regular(root, pkg.filename).catch(() => undefined);
    if (!opened) return;
    const { info, file } = opened;
    try {
      if (info.size === BigInt(pkg.bytes)) {
        const key = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
        let cached = cache.get(pkg.id);
        if (cached?.key !== key) {
          cached = { key, hash: digest(file) };
          cache.set(pkg.id, cached);
        }
        if (await cached.hash === pkg.sha256) return file;
      }
    } catch {
      cache.delete(pkg.id);
    }
    await file.close();
  }

  async function available() {
    const root = await realpath(directory);
    return { root, entries: await readManifest(root, origin) };
  }

  return {
    async list() {
      const data = await available().catch(() => undefined);
      if (!data) return;
      const packages = [];
      for (const pkg of data.entries) {
        const file = await verified(data.root, pkg);
        if (!file) continue;
        await file.close();
        packages.push(pkg);
      }
      if (packages.length) return { version: packages[0]!.version, packages };
    },
    async download(id: string) {
      if (!targets.some(target => target.id === id)) return;
      const data = await available().catch(() => undefined);
      const pkg = data?.entries.find(item => item.id === id);
      if (!data || !pkg) return;
      const file = await verified(data.root, pkg);
      if (file) return { pkg, file };
    },
  };
}
