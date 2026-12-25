/**
 * Minimal, dependency-free ZIP archive writer using Node's built-in CRC-32.
 * Uses STORE (method 0): MP4 clips are already compressed and small PDFs open
 * instantaneously in Windows Explorer, macOS Finder, and iOS Files.
 */
import { crc32 } from 'node:zlib';

export interface ZipEntry {
  /** Single path segment or forward-slash relative path inside the archive. */
  name: string;
  data: Buffer;
  /** Modification time in epoch milliseconds (defaults to now). */
  mtime?: number;
}

/** Strips path separators and traversal sequences so entries stay flat and safe. */
export function safeZipName(name: string, fallback = 'file'): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .replace(/[. ]+$/, '');
  return cleaned || fallback;
}

/** Makes entry names unique inside a bundle while preserving file extensions. */
export function uniqueZipName(desired: string, used: Set<string>): string {
  const clean = safeZipName(desired);
  if (!used.has(clean.toLowerCase())) {
    used.add(clean.toLowerCase());
    return clean;
  }
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
}

function dosDateTime(epochMs: number): { time: number; date: number } {
  const d = new Date(epochMs);
  const year = Math.min(Math.max(d.getUTCFullYear(), 1980), 2107);
  const date = ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const time =
    (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2);
  return { time, date };
}

const MAX_ZIP_ENTRIES = 0xffff;
const MAX_ZIP_UINT32 = 0xffffffff;

export interface ZipParts {
  /** Ordered headers, file payloads (zero-copy references), central directory, and EOCD. */
  parts: Buffer[];
  totalBytes: number;
}

/**
 * Builds standard UTF-8 ZIP archive parts (STORE method, CRC-32 verified) without
 * copying every entry payload into a second contiguous buffer.
 */
export function buildZipParts(entries: ZipEntry[]): ZipParts {
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP archive exceeds ${MAX_ZIP_ENTRIES} entries`);
  }
  const parts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  let centralSize = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32(data) >>> 0;
    const { time, date } = dosDateTime(entry.mtime ?? Date.now());
    const size = data.length;
    if (size > MAX_ZIP_UINT32 || offset > MAX_ZIP_UINT32) {
      throw new Error('ZIP archive exceeds 4 GiB limit');
    }

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed to extract (2.0)
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // compression method: STORE
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra field length
    nameBytes.copy(local, 30);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0); // central file header signature
    central.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, so that the rights below count
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(0, 10); // STORE
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    // Without rights, Linux unpacks a folder that nobody but root can open.
    const attributes = entry.name.endsWith('/') ? (0o040755 << 16) | 0x10 : 0o100644 << 16;
    central.writeUInt32LE(attributes >>> 0, 38); // external attrs
    central.writeUInt32LE(offset, 42); // relative offset of local header
    nameBytes.copy(central, 46);

    parts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
    centralSize += central.length;
  }

  if (offset > MAX_ZIP_UINT32 || centralSize > MAX_ZIP_UINT32) {
    throw new Error('ZIP archive exceeds 4 GiB limit');
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  parts.push(...centralParts, eocd);
  return { parts, totalBytes: offset + centralSize + eocd.length };
}

/** Builds a standard UTF-8 ZIP buffer (STORE method, CRC-32 verified). */
export function createZip(entries: ZipEntry[]): Buffer {
  const { parts, totalBytes } = buildZipParts(entries);
  return Buffer.concat(parts, totalBytes);
}
