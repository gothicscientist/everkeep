/**
 * Lightweight MP4 inspection for owner-supplied clips: verifies the ISO BMFF
 * header, computes the SHA-256 fingerprint, and reads duration / creation time
 * from `moov -> mvhd` without shelling out to external tools.
 */
import { createHash } from 'node:crypto';

/** Seconds between 1904-01-01 (QuickTime / MP4 epoch) and 1970-01-01 (Unix epoch). */
const MP4_EPOCH_OFFSET_SEC = 2_082_844_800;

export interface Mp4Info {
  bytes: number;
  sha256: string;
  /** Whole seconds, rounded, when the `mvhd` box provides timescale and duration. */
  durationSec?: number;
  /** Epoch milliseconds from `mvhd.creation_time`, when plausible (after 2000-01-01). */
  createdAt?: number;
}

const MIN_PLAUSIBLE_MS = Date.UTC(2000, 0, 1);

/** True when `data` begins with a valid ISO Base Media File Format `ftyp` box. */
export function isMp4(data: Buffer): boolean {
  if (data.length < 12) return false;
  const size = data.readUInt32BE(0);
  const type = data.toString('latin1', 4, 8);
  if (type !== 'ftyp') return false;
  // size === 1 means 64-bit extended size (at least 16 bytes); size === 0 means to EOF.
  if (size === 1) return data.length >= 20;
  return size === 0 || (size >= 12 && size <= data.length);
}

function readBox(
  data: Buffer,
  offset: number,
  end: number,
): { type: string; bodyStart: number; next: number } | undefined {
  if (offset + 8 > end) return undefined;
  let size = data.readUInt32BE(offset);
  const type = data.toString('latin1', offset + 4, offset + 8);
  let bodyStart = offset + 8;
  if (size === 1) {
    if (offset + 16 > end) return undefined;
    const big = data.readBigUInt64BE(offset + 8);
    if (big > BigInt(end - offset)) return undefined;
    size = Number(big);
    bodyStart = offset + 16;
  } else if (size === 0) {
    size = end - offset;
  }
  if (size < bodyStart - offset || offset + size > end) return undefined;
  return { type, bodyStart, next: offset + size };
}

function parseMvhd(
  data: Buffer,
  start: number,
  end: number,
): Pick<Mp4Info, 'durationSec' | 'createdAt'> {
  if (start + 4 > end) return {};
  const version = data[start];
  let creationSec: number;
  let timescale: number;
  let duration: number;
  if (version === 0) {
    if (start + 20 > end) return {};
    creationSec = data.readUInt32BE(start + 4);
    timescale = data.readUInt32BE(start + 12);
    duration = data.readUInt32BE(start + 16);
  } else if (version === 1) {
    if (start + 32 > end) return {};
    creationSec = Number(data.readBigUInt64BE(start + 4));
    timescale = data.readUInt32BE(start + 20);
    duration = Number(data.readBigUInt64BE(start + 24));
  } else {
    return {};
  }
  const result: Pick<Mp4Info, 'durationSec' | 'createdAt'> = {};
  if (timescale > 0 && duration > 0) {
    result.durationSec = Math.max(1, Math.round(duration / timescale));
  }
  if (creationSec > MP4_EPOCH_OFFSET_SEC) {
    const ms = (creationSec - MP4_EPOCH_OFFSET_SEC) * 1000;
    if (ms >= MIN_PLAUSIBLE_MS && Number.isFinite(ms)) result.createdAt = ms;
  }
  return result;
}

/** Validates MP4 header, computes SHA-256, and reads optional `mvhd` metadata. */
export function inspectMp4(data: Buffer): Mp4Info | undefined {
  if (!isMp4(data)) return undefined;
  let meta: Pick<Mp4Info, 'durationSec' | 'createdAt'> = {};
  let offset = 0;
  while (offset < data.length) {
    const box = readBox(data, offset, data.length);
    if (!box) break;
    if (box.type === 'moov') {
      let inner = box.bodyStart;
      while (inner < box.next) {
        const child = readBox(data, inner, box.next);
        if (!child) break;
        if (child.type === 'mvhd') {
          meta = parseMvhd(data, child.bodyStart, child.next);
          break;
        }
        inner = child.next;
      }
      break;
    }
    offset = box.next;
  }
  return {
    bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
    ...meta,
  };
}
