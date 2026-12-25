/**
 * The PC and NAS program's work: pair with the customer's Everkeep account, then
 * copy each new recording into their folder as a normal MP4.
 *
 * A file appears under its final name only once it is complete. A file the
 * customer has changed is never overwritten or deleted.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { FolderError, folderError } from './folder.js';
import {
  type ClipDone,
  type ClipJob,
  type JobList,
  type PairStart,
  PARTIAL_HEADER,
} from './protocol.js';

const CALL_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;

export interface SavedFile {
  /** Inside the customer's folder. */
  path: string[];
  sha256: string;
}

/** Which files this program wrote for each recording. */
export interface State {
  clips: Record<string, SavedFile[]>;
}

/** The customer removed this computer on the Everkeep page. */
export class NotPairedError extends Error {
  constructor() {
    super('This computer is no longer connected to Everkeep. Pair it again.');
    this.name = 'NotPairedError';
  }
}

/** Nobody typed the pairing code in time. */
export class CodeExpiredError extends Error {
  constructor() {
    super('The code expired. Start pairing again.');
    this.name = 'CodeExpiredError';
  }
}

export function serverUrl(value: string): string {
  const url = new URL(value);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  // The sign-in token and the video must not cross a network unencrypted.
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('The Everkeep address must start with https://');
  }
  return url.origin;
}

/** Turns a name from the server into one safe file or folder name, on any system. */
export function safeSegment(value: string): string {
  const cleaned = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (!cleaned) return '_';
  if (cleaned.startsWith('.')) return `_${cleaned}`;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** Ends a request after `ms`, or as soon as the program stops. */
const limit = (ms: number, stop?: AbortSignal) =>
  stop ? AbortSignal.any([stop, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

function post(
  url: string,
  body: unknown,
  fetcher: typeof fetch,
  { token, signal }: { token?: string; signal?: AbortSignal },
) {
  return fetcher(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
    signal: limit(CALL_TIMEOUT_MS, signal),
  });
}

export async function pair(options: {
  server: string;
  name: string;
  /** Shows the customer the code to type. */
  show: (start: PairStart) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}): Promise<string> {
  const { signal } = options;
  const fetcher = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => wait(ms, undefined, { signal }));
  const server = serverUrl(options.server);

  const started = await post(`${server}/api/companion/pair/start`, { name: options.name }, fetcher, {
    signal,
  });
  if (!started.ok) {
    await started.body?.cancel();
    throw new Error(`Everkeep refused to start pairing (${started.status})`);
  }
  const start = (await started.json()) as PairStart;
  options.show(start);

  const deadline = Date.now() + start.expiresInSeconds * 1000;
  while (Date.now() < deadline) {
    await sleep(3000);
    let response: Response;
    try {
      response = await post(
        `${server}/api/companion/pair/poll`,
        { secret: start.secret },
        fetcher,
        { signal },
      );
    } catch (error) {
      if (signal?.aborted) throw error;
      continue; // the code is still good when the connection is back
    }
    if (response.status === 200) return ((await response.json()) as { token: string }).token;
    await response.body?.cancel();
    if (response.status === 404) break;
  }
  throw new CodeExpiredError();
}

/** Throws `NotPairedError` when the customer removed this computer. */
export async function checkPairing(options: {
  server: string;
  token: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}): Promise<void> {
  const response = await (options.fetch ?? fetch)(`${serverUrl(options.server)}/api/companion/jobs`, {
    headers: { Authorization: `Bearer ${options.token}` },
    signal: limit(CALL_TIMEOUT_MS, options.signal),
  });
  await response.body?.cancel();
  if (response.status === 401) throw new NotPairedError();
  if (!response.ok) throw new Error(`Everkeep did not answer (${response.status})`);
}

/** Takes this computer off the customer's Everkeep page. False when Everkeep did not answer. */
export async function unpair(
  server: string,
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await post(`${serverUrl(server)}/api/companion/unpair`, {}, fetcher, { token });
    await response.body?.cancel();
    return response.ok || response.status === 401; // 401: it was off already
  } catch {
    return false;
  }
}

async function hashFile(path: string): Promise<string | undefined> {
  const digest = createHash('sha256');
  try {
    for await (const chunk of createReadStream(path)) digest.update(chunk as Buffer);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  return digest.digest('hex');
}

/** Virus scanners and indexers on Windows hold a new file for a moment. */
async function move(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      const held = ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code!);
      if (process.platform !== 'win32' || !held || attempt === 6) throw error;
      await wait(100 * attempt);
    }
  }
}

/** Writes the body to `path`, and reports what arrived. */
async function receive(response: Response, path: string, signal?: AbortSignal) {
  if (!response.body) throw new Error('Empty response body');
  const declared =
    !response.headers.get('content-encoding') && response.headers.get('content-length')
      ? Number(response.headers.get('content-length'))
      : undefined;
  const digest = createHash('sha256');
  let bytes = 0;
  let head = Buffer.alloc(0);
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      digest.update(chunk);
      bytes += chunk.length;
      if (head.length < 8) head = Buffer.concat([head, chunk.subarray(0, 8 - head.length)]);
      done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), measure, createWriteStream(path), { signal });
  if (declared !== undefined && Number.isFinite(declared) && declared >= 0 && bytes !== declared) {
    throw new Error('Incomplete download');
  }
  if (bytes === 0) throw new Error('Empty download');
  const file = await open(path, 'r+');
  try {
    await file.sync(); // on disk before we tell the server it is saved
  } finally {
    await file.close();
  }
  return { bytes, sha256: digest.digest('hex'), isMp4: head.toString('latin1', 4, 8) === 'ftyp' };
}

export interface SyncOptions {
  server: string;
  token: string;
  /** Where the customer wants their clips. */
  folder: string;
  state: State;
  saveState: (state: State) => Promise<void>;
  log?: (message: string) => void;
  fetch?: typeof fetch;
  /** Stops at once, also in the middle of a download. */
  signal?: AbortSignal;
  /** Asked before each recording. Throws when the folder cannot take one. */
  checkFolder?: () => Promise<void>;
  /** The server answered. */
  onContact?: () => void;
  onSaved?: () => void;
}

/** Copies everything the server is offering now. Returns how many recordings were saved. */
export async function syncOnce(options: SyncOptions): Promise<number> {
  const { token, signal } = options;
  const fetcher = options.fetch ?? fetch;
  const log = options.log ?? (() => {});
  const server = serverUrl(options.server);
  const authorization = { Authorization: `Bearer ${token}` };

  const listed = await fetcher(`${server}/api/companion/jobs`, {
    headers: authorization,
    signal: limit(CALL_TIMEOUT_MS, signal),
  });
  if (listed.status === 401) {
    await listed.body?.cancel();
    throw new NotPairedError();
  }
  if (!listed.ok) {
    await listed.body?.cancel();
    throw new Error(`Everkeep did not answer (${listed.status})`);
  }
  const { jobs } = (await listed.json()) as JobList;
  options.onContact?.();

  /** Where to put a new file without overwriting anything that is not ours. */
  async function target(names: string[], sha256: string, previous: SavedFile[]) {
    const name = names.at(-1)!;
    const extension = extname(name);
    const stem = name.slice(0, name.length - extension.length);
    for (let copy = 1; ; copy++) {
      const path = [
        ...names.slice(0, -1),
        copy === 1 ? name : `${stem} (${copy})${extension}`,
      ];
      const existing = await hashFile(join(options.folder, ...path));
      if (existing === undefined || existing === sha256) return path;
      const ours = previous.some(
        (file) => file.path.join('/') === path.join('/') && file.sha256 === existing,
      );
      if (ours) return path;
    }
  }

  async function copy(job: ClipJob): Promise<boolean> {
    const clip = `${server}/api/companion/clips/${encodeURIComponent(job.clipId)}`;
    const received: { temporary: string; names: string[]; bytes: number; sha256: string }[] = [];
    let partial = false;
    try {
      for (const file of job.files) {
        const response = await fetcher(
          `${clip}/parts/${file.part}?version=${encodeURIComponent(job.version)}`,
          { headers: authorization, signal: limit(DOWNLOAD_TIMEOUT_MS, signal) },
        );
        if (response.status === 401) {
          await response.body?.cancel();
          throw new NotPairedError();
        }
        if (!response.ok) {
          await response.body?.cancel();
          return false; // the server offers it again if it is still worth trying
        }
        partial ||= response.headers.get(PARTIAL_HEADER) === '1';

        const names = [...file.folders, file.name].map(safeSegment);
        const temporary = join(
          options.folder,
          ...names.slice(0, -1),
          `.${randomBytes(6).toString('hex')}.part`,
        );
        await mkdir(dirname(temporary), { recursive: true });
        const entry = { temporary, names, bytes: 0, sha256: '' };
        received.push(entry);
        const { bytes, sha256, isMp4 } = await receive(response, temporary, options.signal);
        // Never count something we cannot read as a backup.
        if (!isMp4) {
          const marked = await post(`${clip}/unreadable`, { version: job.version }, fetcher, {
            token,
            signal,
          });
          await marked.body?.cancel();
          return false;
        }
        Object.assign(entry, { bytes, sha256 });
      }

      const previous = options.state.clips[job.clipId] ?? [];
      const saved: SavedFile[] = [];
      for (const { temporary, names, sha256 } of received) {
        const path = await target(names, sha256, previous);
        await move(temporary, join(options.folder, ...path));
        saved.push({ path, sha256 });
      }
      const hadPrevious = Object.hasOwn(options.state.clips, job.clipId);
      options.state.clips[job.clipId] = saved;
      try {
        await options.saveState(options.state);
      } catch (error) {
        // Keep in-memory state aligned with disk if persisting state fails.
        if (hadPrevious) options.state.clips[job.clipId] = previous;
        else delete options.state.clips[job.clipId];
        throw error;
      }
      // Only now remove what Ring's revision replaced, and only if still as we wrote it.
      // Best effort: the new revision is already saved and tracked.
      for (const old of previous) {
        if (saved.some((file) => file.path.join('/') === old.path.join('/'))) continue;
        const path = join(options.folder, ...old.path);
        try {
          if ((await hashFile(path)) === old.sha256) await rm(path, { force: true });
        } catch {
          log(`Could not remove replaced file ${old.path.join('/')}`);
        }
      }

      const done: ClipDone = {
        version: job.version,
        files: received.map(({ bytes, sha256 }) => ({ bytes, sha256 })),
        partial,
      };
      const reported = await post(`${clip}/done`, done, fetcher, { token, signal });
      await reported.body?.cancel();
      if (reported.status === 401) throw new NotPairedError();
      if (!reported.ok) return false;
      for (const file of saved) log(`Saved ${file.path.join('/')}`);
      return true;
    } finally {
      for (const { temporary } of received) await rm(temporary, { force: true });
    }
  }

  let count = 0;
  for (const job of jobs) {
    try {
      await options.checkFolder?.();
      if (!(await copy(job))) continue;
      count += 1;
      options.onSaved?.();
    } catch (error) {
      // A full or unwritable disk fails every clip: stop and say so.
      if (signal?.aborted || error instanceof NotPairedError || error instanceof FolderError) {
        throw error;
      }
      const problem = folderError(error);
      if (problem) throw problem;
      log('A download was interrupted. It will be tried again.');
    }
  }
  return count;
}
