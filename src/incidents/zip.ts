/**
 * Minimal, dependency-free ZIP archive writer using Node's built-in CRC-32.
 * Uses STORE (method 0): MP4 clips are already compressed and small PDFs open
 * instantaneously in Windows Explorer, macOS Finder, and iOS Files.
 */
import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  /** Single path segment or forward-slash relative path inside the archive. */
  name: string;
  data: Buffer;
  /** Modification time in epoch milliseconds (defaults to now). */
  mtime?: number;
  /** Unix permissions (defaults to 0o755 for folders, 0o644 for files). */
  mode?: number;
  /** Compress with DEFLATE when smaller than storing raw bytes. */
  compress?: boolean;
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

/** What the headers of one file say. */
export interface ZipFileInfo {
  name: string;
  bytes: number;
  crc32: number;
  mtime?: number;
  /** Unix permissions (defaults to 0o755 for folders, 0o644 for files). */
  mode?: number;
  /** Compression method: 0 (STORE) or 8 (DEFLATE). */
  method?: 0 | 8;
  /** Size stored in the archive when compressed (defaults to `bytes`). */
  compressedBytes?: number;
}

/** A file whose content is read only when its turn in the ZIP comes. */
export interface ZipSource extends ZipFileInfo {
  content: () => Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
}

/** The content was not what the headers, already sent, had promised. */
export class ZipContentError extends Error {
  constructor(name: string) {
    super(`The content of ${name} is not what its ZIP header says`);
    this.name = 'ZipContentError';
  }
}

const UINT16 = 0xffff;
const UINT32 = 0xffffffff;
/** The first header of a file has room for a size below 4 GiB. */
export const MAX_ZIP_FILE_BYTES = UINT32 - 1;

interface ZipLayout {
  /** One for each file: the header right before its content. */
  headers: Buffer[];
  /** The list of files that ends the ZIP. */
  end: Buffer;
  totalBytes: number;
}

/**
 * Everything in a UTF-8 ZIP except the content of the files (STORE method). Past 4 GiB or
 * 65,534 files the list at the end uses ZIP64, which Windows, macOS and Linux all open.
 */
export function layOut(files: ZipFileInfo[]): ZipLayout {
  const headers: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = Buffer.from(file.name, 'utf8');
    const { time, date } = dosDateTime(file.mtime ?? Date.now());
    const method = file.method ?? 0;
    const compressed = file.compressedBytes ?? file.bytes;
    if (file.bytes > MAX_ZIP_FILE_BYTES || compressed > MAX_ZIP_FILE_BYTES) {
      throw new Error('A file in a ZIP must be smaller than 4 GiB');
    }

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed to extract (2.0)
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(method, 8); // compression method: STORE (0) or DEFLATE (8)
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(file.crc32, 14);
    local.writeUInt32LE(compressed, 18);
    local.writeUInt32LE(file.bytes, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra field length
    nameBytes.copy(local, 30);

    const far = offset >= UINT32;
    const version = far ? 45 : 20;
    const central = Buffer.alloc(46 + nameBytes.length + (far ? 12 : 0));
    central.writeUInt32LE(0x02014b50, 0); // central file header signature
    central.writeUInt16LE((3 << 8) | version, 4); // made by Unix, so that the rights below count
    central.writeUInt16LE(version, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(method, 10); // STORE or DEFLATE
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(file.crc32, 16);
    central.writeUInt32LE(compressed, 20);
    central.writeUInt32LE(file.bytes, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(far ? 12 : 0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    // Without rights, Linux/macOS unpack folders nobody can open or scripts that will not run.
    const mode = (file.mode ?? (file.name.endsWith('/') ? 0o755 : 0o644)) & 0o777;
    const attributes = file.name.endsWith('/')
      ? ((0o040000 | mode) << 16) | 0x10
      : (0o100000 | mode) << 16;
    central.writeUInt32LE(attributes >>> 0, 38); // external attrs
    central.writeUInt32LE(far ? UINT32 : offset, 42); // relative offset of local header
    nameBytes.copy(central, 46);
    if (far) {
      const extra = 46 + nameBytes.length;
      central.writeUInt16LE(0x0001, extra); // ZIP64
      central.writeUInt16LE(8, extra + 2);
      central.writeBigUInt64LE(BigInt(offset), extra + 4);
    }

    headers.push(local);
    list.push(central);
    offset += local.length + compressed;
  }

  const listBytes = list.reduce((sum, part) => sum + part.length, 0);
  if (files.length >= UINT16 || offset >= UINT32 || listBytes >= UINT32) {
    const zip64 = Buffer.alloc(56 + 20);
    zip64.writeUInt32LE(0x06064b50, 0); // ZIP64 end of central directory signature
    zip64.writeBigUInt64LE(44n, 4); // bytes that follow in this record
    zip64.writeUInt16LE((3 << 8) | 45, 12);
    zip64.writeUInt16LE(45, 14);
    zip64.writeUInt32LE(0, 16); // disk number
    zip64.writeUInt32LE(0, 20); // central dir disk
    zip64.writeBigUInt64LE(BigInt(files.length), 24);
    zip64.writeBigUInt64LE(BigInt(files.length), 32);
    zip64.writeBigUInt64LE(BigInt(listBytes), 40);
    zip64.writeBigUInt64LE(BigInt(offset), 48);
    zip64.writeUInt32LE(0x07064b50, 56); // where to find the record above
    zip64.writeUInt32LE(0, 60);
    zip64.writeBigUInt64LE(BigInt(offset + listBytes), 64);
    zip64.writeUInt32LE(1, 72); // number of disks
    list.push(zip64);
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(Math.min(files.length, UINT16), 8);
  eocd.writeUInt16LE(Math.min(files.length, UINT16), 10);
  eocd.writeUInt32LE(Math.min(listBytes, UINT32), 12);
  eocd.writeUInt32LE(Math.min(offset, UINT32), 16);
  eocd.writeUInt16LE(0, 20); // comment length
  list.push(eocd);

  const end = Buffer.concat(list);
  return { headers, end, totalBytes: offset + end.length };
}

/**
 * A ZIP whose exact size is known before any content is read. Content is passed on piece by
 * piece, and checked on the way: it throws instead of finishing a ZIP with a damaged file.
 */
export function streamZip(files: ZipSource[]): {
  totalBytes: number;
  pieces: AsyncGenerator<Uint8Array, void>;
} {
  const { headers, end, totalBytes } = layOut(files);
  async function* pieces() {
    for (const [index, file] of files.entries()) {
      yield headers[index]!;
      let bytes = 0;
      let crc = 0;
      for await (const piece of file.content()) {
        bytes += piece.byteLength;
        crc = crc32(piece, crc);
        if (bytes > file.bytes) throw new ZipContentError(file.name);
        yield piece;
      }
      if (bytes !== file.bytes || crc !== file.crc32) throw new ZipContentError(file.name);
    }
    yield end;
  }
  return { totalBytes, pieces: pieces() };
}

/** A whole ZIP in memory, for small content or packaged downloads. */
export function createZip(entries: ZipEntry[]): Buffer {
  const prepared = entries.map(({ name, data, mtime, mode, compress }) => {
    const deflated = compress && data.length > 0 ? deflateRawSync(data) : undefined;
    const useDeflate = deflated !== undefined && deflated.length < data.length;
    const payload = useDeflate ? deflated : data;
    return {
      info: {
        name,
        bytes: data.length,
        compressedBytes: payload.length,
        method: (useDeflate ? 8 : 0) as 0 | 8,
        crc32: crc32(data),
        mtime,
        mode,
      },
      payload,
    };
  });
  const { headers, end, totalBytes } = layOut(prepared.map((item) => item.info));
  return Buffer.concat(
    [...prepared.flatMap(({ payload }, index) => [headers[index]!, payload]), end],
    totalBytes,
  );
}
