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

export interface UploadInput {
  name: string;
  parentId: string;
  mimeType: string;
  appProperties: Record<string, string>;
  data: Buffer;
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

/** Runs a call with a working access token. */
export type WithToken = <T>(call: (token: string) => Promise<T>) => Promise<T>;

const MAX_ATTEMPTS = 3;
const MAX_RESUMES = 3;
const MAX_WAIT_MS = 10_000;
const DEFAULT_STALL_MS = 60_000;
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
function inPieces(data: Buffer): ReadableStream<Uint8Array> {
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

  return {
    /** Finds one of our own files by the marker we put on it. */
    async find(accessToken: string, key: string, value: string): Promise<string | undefined> {
      const url = new URL(`${apiBaseUrl}/drive/v3/files`);
      url.search = new URLSearchParams({
        q: `appProperties has { key='${key}' and value='${value}' } and trashed = false`,
        fields: 'files(id)',
      }).toString();
      const response = await request(accessToken, url.toString());
      const { files } = (await response.json()) as {
        files?: { id?: string }[];
      };
      return files?.[0]?.id;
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

    /** Resumable upload: after a dropped connection only the missing bytes are sent. */
    async upload(accessToken: string, input: UploadInput): Promise<string> {
      const total = input.data.length;
      const start = await request(
        accessToken,
        `${apiBaseUrl}/upload/drive/v3/files?uploadType=resumable`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': input.mimeType,
            'X-Upload-Content-Length': String(total),
          },
          body: JSON.stringify({
            name: input.name,
            parents: [input.parentId],
            appProperties: input.appProperties,
          }),
        },
        { idempotent: false },
      );
      const session = validateUploadSession(start.headers.get('location'));
      await start.body?.cancel();

      let offset = 0;
      for (let attempt = 0; ; attempt++) {
        let response: Response | undefined;
        try {
          response = await call(
            accessToken,
            session,
            {
              method: 'PUT',
              headers: {
                'Content-Length': String(total - offset),
                ...(offset && { 'Content-Range': `bytes ${offset}-${total - 1}/${total}` }),
              },
              body: inPieces(input.data.subarray(offset)),
              duplex: 'half',
            },
            10 * 60_000,
          );
        } catch (error) {
          if (attempt >= MAX_RESUMES) throw error;
        }
        if (response?.status === 200 || response?.status === 201) return idFrom(response);
        if (
          response &&
          response.status !== 308 &&
          response.status !== 429 &&
          response.status < 500
        ) {
          throw await failure(response, now());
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
          status = await call(accessToken, session, {
            method: 'PUT',
            headers: { 'Content-Range': `bytes */${total}` },
          });
        } catch (error) {
          if (isTimeoutError(error) || attempt >= MAX_RESUMES) throw error;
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
        const received = /bytes=0-(\d+)/.exec(status.headers.get('range') ?? '');
        await status.body?.cancel();
        const nextOffset = received ? Number(received[1]) + 1 : 0;
        if (!Number.isSafeInteger(nextOffset) || (total > 0 && nextOffset >= total)) {
          throw new DriveError(status.status, 'upload_incomplete');
        }
        offset = nextOffset;
      }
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
