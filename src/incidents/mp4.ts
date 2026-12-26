/**
 * Lightweight MP4 inspection for owner-supplied clips: verifies the ISO BMFF
 * header, computes the checksums, and reads duration / creation time from
 * `moov -> mvhd` without shelling out to external tools. It works on the pieces
 * as they arrive, so it never needs the whole video.
 */
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

/** Seconds between 1904-01-01 (QuickTime / MP4 epoch) and 1970-01-01 (Unix epoch). */
const MP4_EPOCH_OFFSET_SEC = 2_082_844_800;

export interface Mp4Info {
  bytes: number;
  sha256: string;
  crc32: number;
  /** Whole seconds, rounded, when the `mvhd` box provides timescale and duration. */
  durationSec?: number;
  /** Epoch milliseconds from `mvhd.creation_time`, when plausible (after 2000-01-01). */
  createdAt?: number;
}

const MIN_PLAUSIBLE_MS = Date.UTC(2000, 0, 1);
/** What we read of `mvhd`: its longer version keeps the duration at bytes 24 to 32. */
const MVHD_BYTES = 32;

function parseMvhd(data: Buffer): Pick<Mp4Info, 'durationSec' | 'createdAt'> {
  if (data.length < 4) return {};
  const version = data[0];
  let creationSec: number;
  let timescale: number;
  let duration: number;
  if (version === 0) {
    if (data.length < 20) return {};
    creationSec = data.readUInt32BE(4);
    timescale = data.readUInt32BE(12);
    duration = data.readUInt32BE(16);
  } else if (version === 1) {
    if (data.length < 32) return {};
    creationSec = Number(data.readBigUInt64BE(4));
    timescale = data.readUInt32BE(20);
    duration = Number(data.readBigUInt64BE(24));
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

export function createMp4Inspector() {
  const digest = createHash('sha256');
  let crc = 0;
  let bytes = 0;
  let first: { type: string; size: number } | undefined;
  let meta: Pick<Mp4Info, 'durationSec' | 'createdAt'> = {};
  /** Where the box with the duration has to end, for `meta` to count. */
  let metaEnd = 0;

  /** The few bytes to look at next. Everything before them is passed over. */
  let want: { at: number; size: number; use: (data: Buffer) => void } | undefined;
  const held = Buffer.alloc(MVHD_BYTES);
  let got = 0;

  /** Reads the box that starts here. Stops for good at one that does not fit in its parent. */
  function box(at: number, parentEnd: number, inMoov: boolean): void {
    if (at + 8 > parentEnd) return;
    const found = (type: string, bodyStart: number, end: number) => {
      if (end < bodyStart || end > parentEnd) return;
      if (!inMoov && type === 'moov') {
        metaEnd = end;
        box(bodyStart, end, true);
      } else if (inMoov && type === 'mvhd') {
        if (metaEnd === Infinity) metaEnd = end;
        const size = Math.min(MVHD_BYTES, end - bodyStart);
        if (size > 0) want = { at: bodyStart, size, use: (data) => (meta = parseMvhd(data)) };
      } else {
        box(end, parentEnd, inMoov);
      }
    };
    want = {
      at,
      size: 8,
      use(data) {
        const size = data.readUInt32BE(0);
        const type = data.toString('latin1', 4, 8);
        if (at === 0) first = { type, size };
        // 1 means that the real size follows in 64 bits; 0 means up to the end.
        if (size === 1) {
          if (at + 16 > parentEnd) return;
          want = {
            at: at + 8,
            size: 8,
            use: (long) => found(type, at + 16, at + Number(long.readBigUInt64BE(0))),
          };
        } else {
          found(type, at + 8, size === 0 ? parentEnd : at + size);
        }
      },
    };
  }
  box(0, Infinity, false);

  return {
    /** False as soon as this cannot be an MP4. */
    update(piece: Buffer): boolean {
      const start = bytes;
      digest.update(piece);
      crc = crc32(piece, crc);
      bytes += piece.length;
      while (want && want.at + got < bytes) {
        const from = want.at + got - start;
        got += piece.copy(held, got, from, from + want.size - got);
        if (got < want.size) break;
        const { size, use } = want;
        want = undefined;
        got = 0;
        use(held.subarray(0, size));
      }
      return !first || (first.type === 'ftyp' && (first.size < 2 || first.size >= 12));
    },

    /** Undefined when what came is not a whole MP4 header. */
    finish(): Mp4Info | undefined {
      if (first?.type !== 'ftyp' || bytes < 12) return undefined;
      if (first.size === 1 ? bytes < 20 : first.size !== 0 && (first.size < 12 || first.size > bytes)) {
        return undefined;
      }
      return {
        bytes,
        sha256: digest.digest('hex'),
        crc32: crc,
        ...((metaEnd <= bytes || metaEnd === Infinity) && meta),
      };
    },
  };
}
