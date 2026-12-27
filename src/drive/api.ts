/** The few Google Drive calls we make: find, make a folder, upload, read, delete. */
import { parseRetryAfterMs } from '../ring/http.js';

export class DriveError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly reason: string,
    readonly retryAfterMs?: number,
  ) {
    super(`Google Drive failed with status ${httpStatus} (${reason})`);
    this.name = 'DriveError';
  }

  get storageFull(): boolean {
    return this.reason === 'storageQuotaExceeded';
  }
}

export interface NewFile {
  name: string;
  parentId: string;
  mimeType: string;
  appProperties: Record<string, string>;
}

export interface UploadInput extends NewFile {
  data: Buffer;
}

/** A piece of a file whose size is not known yet. All but the last: a multiple of 256 KB. */
export interface FilePart {
  data: Buffer;
  last: boolean;
}

export interface DriveApiOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** How long Google may stay silent in the middle of a file. */
  stallMs?: number;
}

/** What Google knows about a file, without reading it. */
export interface DriveFileInfo {
  bytes: number;
  /** Google does not have one for every file. */
  sha256?: string;
}

/** What Google says about a file or folder that we made, to check it before it goes. */
export interface DriveEntry {
  name?: string;
  bytes?: number;
  sha256?: string;
  trashed: boolean;
  ownedByMe: boolean;
  parents: string[];
  appProperties: Record<string, unknown>;
  /** NaN when Google did not say. */
  createdAt: number;
  /** What time it is for Google. NaN when it did not say. */
  answeredAt: number;
}

/** Runs a call with a working access token. */
export type WithToken = <T>(call: (token: string) => Promise<T>) => Promise<T>;

const MAX_ATTEMPTS = 3;
const MAX_RESUMES = 3;
const MAX_WAIT_MS = 10_000;
const DEFAULT_STALL_MS = 60_000;
/** For one part of a file that still arrives: its sender waits meanwhile. */
const PART_TIMEOUT_MS = 2 * 60_000;
const UPLOAD_PIECE_BYTES = 256 * 1024;
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/** Worth another try later in the same file: the connection or Google failed, not the file. */
const isPassing = (error: unknown): boolean =>
  error instanceof DriveError
    ? error.httpStatus === 0 || error.httpStatus === 429 || error.httpStatus >= 500
    : isTimeoutError(error) || error instanceof TypeError; // fetch reports a lost connection so

async function failure(response: Response, now: number): Promise<DriveError> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: { errors?: { reason?: string }[] };
  };
  const retryAfterMs =
    response.status === 429 || response.status === 503
      ? parseRetryAfterMs(response.headers.get('retry-after'), now)
      : undefined;
  return new DriveError(response.status, body.error?.errors?.[0]?.reason ?? 'unknown', retryAfterMs);
}

/**
 * The video in small pieces. Given a whole buffer, fetch makes copies of it: measured on
 * Node 22 and 24, two to three times the video on top of the video itself.
 */
export function inPieces(data: Buffer): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (at >= data.length) return controller.close();
        controller.enqueue(data.subarray(at, at + UPLOAD_PIECE_BYTES));
        at += UPLOAD_PIECE_BYTES;
      },
    },
    { highWaterMark: 0 },
  );
}

export function createDriveApi(
  apiBaseUrl: string,
  doFetch: typeof fetch = fetch,
  options: DriveApiOptions = {},
) {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const stallMs = options.stallMs ?? DEFAULT_STALL_MS;
  const expectedOrigin = new URL(apiBaseUrl).origin;

  function validateUploadSession(location: string | null): string {
    if (!location) throw new Error('Google Drive returned no upload session');
    let parsed: URL;
    try {
      parsed = new URL(location);
    } catch {
      throw new Error('Google Drive returned an unexpected upload session');
    }
    if (parsed.origin !== expectedOrigin || parsed.username || parsed.password || parsed.hash) {
      throw new Error('Google Drive returned an unexpected upload session');
    }
    return parsed.toString();
  }

  async function call(
    accessToken: string,
    url: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
    timeoutMs = 30_000,
  ): Promise<Response> {
    return doFetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
      redirect: 'manual', // 308 means "resume", not "go elsewhere"
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });
  }

  /** Retries 429, Drive rate-limit 403s, and (when idempotent) transient 5xx and network errors. */
  async function request(
    accessToken: string,
    url: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
    { idempotent = true, timeoutMs = 30_000, accept404 = false } = {},
  ): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await call(accessToken, url, init, timeoutMs);
      } catch (error) {
        if (!idempotent || isTimeoutError(error) || attempt >= MAX_ATTEMPTS) throw error;
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      if (response.ok || (accept404 && response.status === 404)) return response;

      const at = now();
      const err = await failure(response, at);
      const retryable =
        err.httpStatus === 429 ||
        (err.httpStatus === 403 && RATE_LIMIT_REASONS.has(err.reason)) ||
        (idempotent && err.httpStatus >= 500);
      if (!retryable || attempt >= MAX_ATTEMPTS) throw err;

      const waitMs = err.retryAfterMs ?? 500 * 2 ** (attempt - 1);
      if (waitMs > MAX_WAIT_MS) throw err;
      await sleep(waitMs);
    }
  }

  /**
   * Bytes `from` up to `to` of a file, in the small pieces in which they arrive. Only the
   * time that we wait for Google is limited: the reader may take a piece whenever it likes.
   */
  async function open(
    accessToken: string,
    fileId: string,
    from: number,
    to: number,
    stop: AbortSignal,
  ): Promise<AsyncGenerator<Uint8Array, void>> {
    const silence = new AbortController();
    const signal = AbortSignal.any([stop, silence.signal]);
    async function answered<T>(work: Promise<T>): Promise<T> {
      const timer = setTimeout(
        () => silence.abort(new DOMException('Google Drive stopped answering', 'TimeoutError')),
        stallMs,
      );
      try {
        return await work;
      } finally {
        clearTimeout(timer);
      }
    }

    const response = await answered(
      request(accessToken, `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
        headers: { Range: `bytes=${from}-${to - 1}` },
        signal,
      }),
    );
    async function* pieces() {
      const reader = response.body?.getReader();
      if (!reader) return;
      // An answer that ignores the range starts at the first byte.
      let skip = response.status === 206 ? 0 : from;
      let left = to - from;
      try {
        while (left > 0) {
          const { done, value } = await answered(reader.read());
          if (done) return;
          const piece = value.subarray(skip, skip + left);
          skip -= Math.min(skip, value.byteLength);
          left -= piece.byteLength;
          if (piece.byteLength > 0) yield piece;
        }
      } finally {
        // Also when the reader stops early: the rest must not keep coming.
        await reader.cancel().catch(() => {});
      }
    }
    return pieces();
  }

  async function idFrom(response: Response): Promise<string> {
    const { id } = (await response.json()) as { id?: unknown };
    if (typeof id !== 'string') throw new Error('Google Drive returned no file id');
    return id;
  }

  async function startUpload(accessToken: string, file: NewFile, total?: number): Promise<string> {
    const start = await request(
      accessToken,
      `${apiBaseUrl}/upload/drive/v3/files?uploadType=resumable`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': file.mimeType,
          ...(total !== undefined && { 'X-Upload-Content-Length': String(total) }),
        },
        body: JSON.stringify({
          name: file.name,
          parents: [file.parentId],
          appProperties: file.appProperties,
        }),
      },
      { idempotent: false },
    );
    const session = validateUploadSession(start.headers.get('location'));
    await start.body?.cancel();
    return session;
  }

  /**
   * Sends the bytes of a file from `from` on. After a dropped connection only the missing
   * ones are sent again. Returns the id of the file, or undefined when more has to follow:
   * without a `total`, Google waits for the rest.
   */
  async function sendBytes(
    withToken: WithToken,
    session: string,
    data: Buffer,
    { from, total, timeoutMs }: { from: number; total: number | undefined; timeoutMs: number },
  ): Promise<string | undefined> {
    const end = from + data.length;
    const size = total ?? '*';
    const put = (init: () => Parameters<typeof call>[2], timeout?: number) =>
      withToken(async (token) => {
        const response = await call(token, session, { method: 'PUT', ...init() }, timeout);
        if (response.status === 401) throw await failure(response, now());
        return response;
      });
    /** The first byte that Google does not have. */
    const nextByte = (response: Response): number => {
      const received = /bytes=0-(\d+)/.exec(response.headers.get('range') ?? '');
      return received ? Number(received[1]) + 1 : 0;
    };

    let offset = from;
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        response = await put(
          () => ({
            headers: {
              'Content-Length': String(end - offset),
              ...((offset > 0 || total === undefined) && {
                'Content-Range': `bytes ${offset}-${end - 1}/${size}`,
              }),
            },
            body: inPieces(data.subarray(offset - from)),
            duplex: 'half',
          }),
          timeoutMs,
        );
      } catch (error) {
        if (attempt >= MAX_RESUMES || !isPassing(error)) throw error;
      }
      if (response?.status === 200 || response?.status === 201) return idFrom(response);
      if (response && response.status !== 308 && response.status !== 429 && response.status < 500) {
        throw await failure(response, now());
      }
      if (response?.status === 308 && total === undefined && nextByte(response) === end) {
        await response.body?.cancel();
        return undefined;
      }
      if (attempt >= MAX_RESUMES) {
        if (response) throw await failure(response, now());
        throw new DriveError(0, 'upload_incomplete');
      }
      if (response?.status !== 308) {
        const retryAfterMs =
          response && (response.status === 429 || response.status === 503)
            ? parseRetryAfterMs(response.headers.get('retry-after'), now())
            : undefined;
        const waitMs = retryAfterMs ?? 250 * 2 ** attempt;
        if (waitMs > MAX_WAIT_MS) {
          if (response) throw await failure(response, now());
          throw new DriveError(0, 'upload_incomplete');
        }
        await response?.body?.cancel();
        await sleep(waitMs);
      } else {
        await response.body?.cancel();
      }

      // Ask how far it got.
      let status: Response;
      try {
        status = await put(() => ({ headers: { 'Content-Range': `bytes */${size}` } }));
      } catch (error) {
        if (isTimeoutError(error) || attempt >= MAX_RESUMES || !isPassing(error)) throw error;
        await sleep(250 * 2 ** attempt);
        continue;
      }
      if (status.status === 200 || status.status === 201) return idFrom(status);
      if (status.status === 429 || status.status >= 500) {
        if (attempt >= MAX_RESUMES) throw await failure(status, now());
        const retryAfterMs = parseRetryAfterMs(status.headers.get('retry-after'), now());
        const waitMs = retryAfterMs ?? 250 * 2 ** attempt;
        if (waitMs > MAX_WAIT_MS) throw await failure(status, now());
        await status.body?.cancel();
        await sleep(waitMs);
        continue;
      }
      if (status.status !== 308) throw await failure(status, now());
      await status.body?.cancel();
      const next = nextByte(status);
      if (total === undefined && next === end) return undefined;
      // Before `from` are bytes that we no longer have.
      if (!Number.isSafeInteger(next) || next < from || (end > 0 && next >= end)) {
        throw new DriveError(status.status, 'upload_incomplete');
      }
      offset = next;
    }
  }

  /** The ids of our own files with this marker. */
  async function marked(accessToken: string, key: string, value: string, more = '') {
    const url = new URL(`${apiBaseUrl}/drive/v3/files`);
    url.search = new URLSearchParams({
      q: `appProperties has { key='${key}' and value='${value}' } and trashed = false${more}`,
      fields: 'files(id)',
    }).toString();
    const response = await request(accessToken, url.toString());
    const { files } = (await response.json()) as { files?: { id?: string }[] };
    return files?.map(({ id }) => id) ?? [];
  }

  return {
    /** Finds one of our own files by the marker we put on it. */
    async find(accessToken: string, key: string, value: string): Promise<string | undefined> {
      return (await marked(accessToken, key, value))[0];
    },

    /**
     * Whether one of our own files is directly in My Drive. We may not look at My Drive
     * itself, so its id means nothing to us: Google has to compare. False when it does not say.
     */
    async isAtTop(accessToken: string, id: string, key: string, value: string): Promise<boolean> {
      return (await marked(accessToken, key, value, " and 'root' in parents")).includes(id);
    },

    async createFolder(
      accessToken: string,
      name: string,
      parentId: string | undefined,
      appProperties: Record<string, string>,
    ): Promise<string> {
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: parentId ? [parentId] : undefined,
            appProperties,
          }),
        },
        { idempotent: false },
      );
      return idFrom(response);
    },

    async upload(accessToken: string, { data, ...file }: UploadInput): Promise<string> {
      const session = await startUpload(accessToken, file, data.length);
      const id = await sendBytes((call) => call(accessToken), session, data, {
        from: 0,
        total: data.length,
        timeoutMs: 10 * 60_000,
      });
      return id!; // with the total known, it ends with a file or an error
    },

    /**
     * Uploads a file while it still arrives. Google makes the file only when it gets the
     * last part, so when `parts` fails before that, nothing is left in the customer's Drive.
     */
    async uploadParts(
      withToken: WithToken,
      file: NewFile,
      parts: AsyncIterable<FilePart>,
    ): Promise<string> {
      const session = await withToken((token) => startUpload(token, file));
      let from = 0;
      for await (const { data, last } of parts) {
        const id = await sendBytes(withToken, session, data, {
          from,
          total: last ? from + data.length : undefined,
          timeoutMs: PART_TIMEOUT_MS,
        });
        if (last) return id!;
        from += data.length;
      }
      throw new DriveError(0, 'upload_incomplete');
    },

    /** Google empties the trash after 30 days. Until then the customer can restore it. */
    async trash(accessToken: string, fileId: string): Promise<void> {
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        },
        { idempotent: false, accept404: true },
      );
      await response.body?.cancel();
    },

    /** Undefined when the file is gone (404). */
    async info(accessToken: string, fileId: string): Promise<DriveFileInfo | undefined> {
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}?fields=size,sha256Checksum`,
        {},
        { accept404: true },
      );
      if (response.status === 404) {
        await response.body?.cancel();
        return undefined;
      }
      const { size, sha256Checksum } = (await response.json()) as {
        size?: unknown;
        sha256Checksum?: unknown;
      };
      const bytes = typeof size === 'string' && /^\d+$/.test(size) ? Number(size) : NaN;
      if (!Number.isSafeInteger(bytes)) throw new DriveError(response.status, 'sizeMissing');
      return {
        bytes,
        ...(typeof sha256Checksum === 'string' && { sha256: sha256Checksum.toLowerCase() }),
      };
    },

    /** Undefined when Google does not show it to us. */
    async entry(accessToken: string, fileId: string): Promise<DriveEntry | undefined> {
      const fields =
        'name,size,sha256Checksum,trashed,ownedByMe,parents,appProperties,createdTime';
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}?fields=${fields}`,
        {},
        { accept404: true },
      );
      if (response.status === 404) {
        await response.body?.cancel();
        return undefined;
      }
      const found = (await response.json()) as Record<string, unknown>;
      const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
      return {
        name: text(found.name),
        bytes: found.size === undefined ? undefined : Number(found.size),
        sha256: text(found.sha256Checksum)?.toLowerCase(),
        trashed: found.trashed === true,
        ownedByMe: found.ownedByMe === true,
        parents: Array.isArray(found.parents) ? found.parents.map(String) : [],
        appProperties: { ...(found.appProperties as Record<string, unknown> | undefined) },
        createdAt: Date.parse(text(found.createdTime) ?? ''),
        answeredAt: Date.parse(response.headers.get('date') ?? ''),
      };
    },

    /**
     * The first `bytes` bytes of a file, without ever holding the whole of it. After a lost
     * connection it goes on where it stopped. It gives up after a few tries without progress.
     */
    async *read(
      withToken: WithToken,
      fileId: string,
      bytes: number,
      stop: AbortSignal,
    ): AsyncGenerator<Uint8Array, void> {
      let at = 0;
      for (let failures = 0; at < bytes; ) {
        try {
          const from = at;
          for await (const piece of await withToken((token) =>
            open(token, fileId, from, bytes, stop),
          )) {
            at += piece.byteLength;
            failures = 0;
            yield piece;
          }
          if (at < bytes) throw new DriveError(0, 'download_incomplete');
        } catch (error) {
          if (stop.aborted || !isPassing(error) || failures >= MAX_RESUMES) throw error;
          await sleep(250 * 2 ** failures);
          failures += 1;
        }
      }
    },

    /** Permanent, and only possible for files we created. Already gone counts as done. */
    async delete(accessToken: string, fileId: string): Promise<void> {
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}`,
        { method: 'DELETE' },
        { accept404: true },
      );
      await response.body?.cancel();
    },
  };
}

export type DriveApi = ReturnType<typeof createDriveApi>;
