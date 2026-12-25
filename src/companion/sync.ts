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
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned) ? `_${cleaned}` : cleaned;
}

function post(url: string, body: unknown, fetcher: typeof fetch, token?: string) {
  return fetcher(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
}

export async function pair(options: {
  server: string;
  name: string;
  /** Shows the customer the code to type. */
  show: (start: PairStart) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Promise<string> {
  const fetcher = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const server = serverUrl(options.server);

  const started = await post(`${server}/api/companion/pair/start`, { name: options.name }, fetcher);
  if (!started.ok) throw new Error(`Everkeep refused to start pairing (${started.status})`);
  const start = (await started.json()) as PairStart;
  options.show(start);

  const deadline = Date.now() + start.expiresInSeconds * 1000;
  while (Date.now() < deadline) {
    await sleep(3000);
    const response = await post(
      `${server}/api/companion/pair/poll`,
      { secret: start.secret },
      fetcher,
    );
    if (response.status === 200) return ((await response.json()) as { token: string }).token;
    if (response.status === 404) break;
  }
  throw new Error('The code expired. Start pairing again.');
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

/** Writes the body to `path`, and reports what arrived. */
async function receive(response: Response, path: string) {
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
  await pipeline(Readable.fromWeb(response.body!), measure, createWriteStream(path));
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
}

/** Copies everything the server is offering now. Returns how many recordings were saved. */
export async function syncOnce(options: SyncOptions): Promise<number> {
  const fetcher = options.fetch ?? fetch;
  const log = options.log ?? (() => {});
  const server = serverUrl(options.server);
  const authorization = { Authorization: `Bearer ${options.token}` };

  const listed = await fetcher(`${server}/api/companion/jobs`, {
    headers: authorization,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (listed.status === 401) throw new NotPairedError();
  if (!listed.ok) throw new Error(`Everkeep did not answer (${listed.status})`);
  const { jobs } = (await listed.json()) as JobList;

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
          { headers: authorization, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) },
        );
        if (response.status === 401) throw new NotPairedError();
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
        const { bytes, sha256, isMp4 } = await receive(response, temporary);
        // Never count something we cannot read as a backup.
        if (!isMp4) {
          await post(`${clip}/unreadable`, { version: job.version }, fetcher, options.token);
          return false;
        }
        Object.assign(entry, { bytes, sha256 });
      }

      const previous = options.state.clips[job.clipId] ?? [];
      const saved: SavedFile[] = [];
      for (const { temporary, names, sha256 } of received) {
        const path = await target(names, sha256, previous);
        await rename(temporary, join(options.folder, ...path));
        saved.push({ path, sha256 });
      }
      // Only now remove what Ring's revision replaced, and only if still as we wrote it.
      for (const old of previous) {
        if (saved.some((file) => file.path.join('/') === old.path.join('/'))) continue;
        const path = join(options.folder, ...old.path);
        if ((await hashFile(path)) === old.sha256) await rm(path);
      }
      options.state.clips[job.clipId] = saved;
      await options.saveState(options.state);

      const done: ClipDone = {
        version: job.version,
        files: received.map(({ bytes, sha256 }) => ({ bytes, sha256 })),
        partial,
      };
      const reported = await post(`${clip}/done`, done, fetcher, options.token);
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
      if (await copy(job)) count += 1;
    } catch (error) {
      // A full or unwritable disk fails every clip: stop and say so.
      const code = (error as NodeJS.ErrnoException).code;
      if (error instanceof NotPairedError || ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(code!)) {
        throw error;
      }
      log('A download was interrupted. It will be tried again.');
    }
  }
  return count;
}
