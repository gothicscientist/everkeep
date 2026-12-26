/**
 * The owner's own MP4 on its way from the browser. It is handed on in parts, never
 * faster than Google Drive takes them, so its size does not matter for our memory.
 */
import type { Readable } from 'node:stream';
import Busboy from 'busboy';
import type { Request } from 'express';
import { createMemoryBudget } from '../backup/memoryBudget.js';
import type { FilePart } from '../drive/api.js';
import { createMp4Inspector, type Mp4Info } from './mp4.js';

/** Google takes only multiples of 256 KB, except for the last part. */
export const UPLOAD_PART_BYTES = 8 * 1024 * 1024;
/** How long the browser may send nothing while we wait for more. */
const DEFAULT_STALL_MS = 60_000;

export class UploadError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly heading = 'Upload failed',
  ) {
    super(message);
    this.name = 'UploadError';
  }
}

/**
 * Lets `total` uploads run at once, and `perCustomer` of one customer. Those of a customer
 * who is at that limit wait outside the shared queue, so they never hold up anybody else.
 */
export function createUploadTurns(total: number, perCustomer: number) {
  const inSharedTurn = createMemoryBudget(total);
  const customers = new Map<
    string,
    { inOwnTurn: ReturnType<typeof createMemoryBudget>; uploads: number }
  >();

  return async function inTurn<T>(userId: string, work: () => Promise<T>): Promise<T> {
    let own = customers.get(userId);
    if (!own) {
      own = { inOwnTurn: createMemoryBudget(perCustomer), uploads: 0 };
      customers.set(userId, own);
    }
    own.uploads += 1;
    try {
      return await own.inOwnTurn(1, () => inSharedTurn(1, work));
    } finally {
      own.uploads -= 1;
      if (own.uploads === 0) customers.delete(userId);
    }
  };
}

const interrupted = () => new UploadError(400, 'Upload interrupted.');
const notMp4 = () => new UploadError(400, 'Use an MP4 file.');
const unreadable = () =>
  new UploadError(
    400,
    'We could not read this file as a video. It may be damaged. Use an MP4 file.',
  );

export interface Upload {
  /** What the form says before the file. */
  fields: Record<string, string>;
  fileName: string;
  file: Readable & { truncated?: boolean };
  /** Lets the rest of the request go by unread, so that the browser gets our answer. */
  discard: () => void;
}

/** Reads the form up to the file. The file itself stays in the network until it is read. */
export function openUpload(req: Request, maxFileBytes: number): Promise<Upload> {
  const contentType = req.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) return Promise.reject(notMp4());
  // It may have waited for its turn, and a request that is gone sends no more events.
  if (req.destroyed) return Promise.reject(interrupted());

  return new Promise((resolve, reject) => {
    let busboy: ReturnType<typeof Busboy>;
    try {
      busboy = Busboy({
        headers: req.headers,
        defParamCharset: 'utf8', // browsers send file names as UTF-8; the default garbles them
        limits: { files: 1, fields: 10, fieldSize: 8192, fileSize: maxFileBytes },
      });
    } catch {
      reject(notMp4());
      return;
    }
    const discard = () => {
      req.unpipe(busboy);
      busboy.destroy();
      req.resume();
    };
    // Ends the file too, with an error. Once the file is here, only its reader hears of it.
    const lost = () => {
      busboy.destroy();
      reject(interrupted());
    };
    req.on('aborted', lost);
    req.on('error', lost);

    const fields: Record<string, string> = {};
    busboy.on('field', (name, value) => {
      fields[name] = value;
    });
    busboy.on('file', (_field, file, info) => {
      file.on('error', () => {}); // it can fail while nobody reads it
      resolve({ fields, fileName: info.filename || 'clip.mp4', file, discard });
    });
    busboy.on('error', () => {
      req.unpipe(busboy);
      req.resume();
      reject(notMp4());
    });
    busboy.on('close', () => reject(notMp4())); // the form had no file
    req.pipe(busboy);
  });
}

export interface CheckedUpload {
  parts: AsyncGenerator<FilePart, void>;
  /** Known once the last part was handed out. */
  info: () => Mp4Info;
}

/**
 * The file in parts. The last one is held back until the whole file is here and is an
 * MP4 within the limit: Google keeps nothing of an upload that never gets its last part.
 */
export function checkedParts(
  { file }: Pick<Upload, 'file'>,
  maxFileBytes: number,
  { partBytes = UPLOAD_PART_BYTES, stallMs = DEFAULT_STALL_MS } = {},
): CheckedUpload {
  const inspector = createMp4Inspector();
  let info: Mp4Info | undefined;

  async function* read(): AsyncGenerator<FilePart, void> {
    let timer: NodeJS.Timeout | undefined;
    // Only while we wait for the browser: Google may need longer to take a part.
    const expectMore = () => {
      timer = setTimeout(() => file.destroy(interrupted()), stallMs);
    };
    // New memory for each part, because the connection to Google may still hold the last one.
    let part = Buffer.allocUnsafeSlow(partBytes);
    let filled = 0;
    try {
      expectMore();
      for await (const piece of file as AsyncIterable<Buffer>) {
        clearTimeout(timer);
        if (!inspector.update(piece)) throw unreadable();
        for (let at = 0; at < piece.length; ) {
          if (filled === partBytes) {
            yield { data: part, last: false };
            part = Buffer.allocUnsafeSlow(partBytes);
            filled = 0;
          }
          const copied = piece.copy(part, filled, at);
          filled += copied;
          at += copied;
        }
        expectMore();
      }
    } catch (error) {
      throw error instanceof UploadError ? error : interrupted();
    } finally {
      clearTimeout(timer);
    }
    if (file.truncated) {
      throw new UploadError(
        413,
        `Choose an MP4 under ${Math.round(maxFileBytes / (1024 * 1024))} MB.`,
        'File is too large',
      );
    }
    if (filled === 0) throw notMp4();
    info = inspector.finish();
    if (!info) throw unreadable();
    // Never past what arrived: the rest of the memory was not cleared.
    yield { data: part.subarray(0, filled), last: true };
  }

  return {
    parts: read(),
    info() {
      if (!info) throw new Error('The file was not read to its end');
      return info;
    },
  };
}
