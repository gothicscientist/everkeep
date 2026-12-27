/**
 * The PC and NAS program's work: pair with the customer's Everkeep account, then
 * copy each new recording into their folder as a normal MP4.
 *
 * A file appears under its final name only once it is complete. A file the
 * customer has changed is never overwritten or deleted. Old recordings go only when the
 * customer chose that, and only when every question about them has a clear answer.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, rename, rm, rmdir } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import {
  checkWritable,
  FolderError,
  folderError,
  isInside,
  placeOf,
  readMarker,
} from './folder.js';
import {
  CAN_REMOVE,
  type ClipDone,
  type ClipJob,
  type ClipRemoval,
  type JobList,
  type PairStart,
  PARTIAL_HEADER,
  type RemovalAnswer,
  type RemovalResult,
  type SaverState,
} from './protocol.js';

const CALL_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** The shortest choice is 3 months. A server that calls anything newer "old" is wrong. */
const YOUNGEST_REMOVED_MS = 85 * DAY_MS;
/** The server's yes counts for this long, so that a change of mind counts at once. */
const YES_LASTS_MS = 60_000;

export interface SavedFile {
  /** Inside the customer's folder. */
  path: string[];
  sha256: string;
}

/** Files of one recording that are going, each written down right before it goes. */
export interface Removal {
  clipId: string;
  /** The folder they are in, which the customer can have changed for another one since. */
  folder: string;
  folderId: string;
  place: string;
  /** Inside that folder. After a crash, one of these that is gone was removed by us. */
  paths: string[];
}

/** Which files this program wrote for each recording. */
export interface State {
  clips: Record<string, SavedFile[]>;
  /** Removals that Everkeep has not heard the end of. */
  removing?: Removal[];
  /**
   * Writing failed although the folder looks fine. Kept here, so that a restart does not tell
   * Everkeep that all is well.
   */
  unwritable?: 'disk_full' | 'read_only' | 'drive_failing';
}

/** The customer removed this computer on the Everkeep page. */
export class NotPairedError extends Error {
  constructor() {
    super('This computer is no longer connected to Everkeep. Pair it again.');
    this.name = 'NotPairedError';
  }
}

/** The computer could not write a clip, for no reason that we know. Not about the download. */
class DiskError extends Error {}

/** Marks what goes wrong on the disk, so that nothing takes it for a broken download. */
const diskError = (cause: unknown): Error =>
  folderError(cause) ?? new DiskError('Writing failed', { cause });

const onDisk = <T>(work: Promise<T>): Promise<T> =>
  work.catch((error: unknown) => {
    throw diskError(error);
  });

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

const jobsUrl = (server: string, health?: SaverState) =>
  `${server}/api/companion/jobs?can=${CAN_REMOVE}${health ? `&state=${health}` : ''}`;

/**
 * Asks for jobs and leaves them. Throws `NotPairedError` when the customer removed this
 * computer.
 */
export async function checkPairing(options: {
  server: string;
  token: string;
  health?: SaverState;
  fetch?: typeof fetch;
  signal?: AbortSignal;
}): Promise<void> {
  const response = await (options.fetch ?? fetch)(jobsUrl(serverUrl(options.server), options.health), {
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

/** Waits until a file is on the disk, and not only on its way there. */
async function settle(path: string): Promise<void> {
  const file = await open(path, 'r+');
  try {
    await file.sync();
  } finally {
    await file.close();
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
  const arriving = Readable.fromWeb(response.body);
  const file = createWriteStream(path);
  // When one of the two breaks, both end with an error. Only the first one is the cause.
  let fault: unknown;
  file.once('error', (error) => {
    if (!arriving.errored) fault = error;
  });
  await pipeline(arriving, measure, file, { signal }).catch((error: unknown) => {
    throw fault === undefined ? error : diskError(fault);
  });
  if (declared !== undefined && Number.isFinite(declared) && declared >= 0 && bytes !== declared) {
    throw new Error('Incomplete download');
  }
  if (bytes === 0) throw new Error('Empty download');
  await onDisk(settle(path)); // on disk before we tell the server it is saved
  return { bytes, sha256: digest.digest('hex'), isMp4: head.toString('latin1', 4, 8) === 'ftyp' };
}

/** Unfinished removals in a folder that is no longer in use: looked for once in each start. */
const lookedFor = new WeakSet<Removal>();

export interface SyncOptions {
  server: string;
  token: string;
  /** Where the customer wants their clips. */
  folder: string;
  /**
   * Where that folder really was when they chose it, from `placeOf`. When it is unknown or
   * somewhere else now, nothing in the folder is removed.
   */
  place?: string;
  state: State;
  /** What to tell Everkeep about saving on this computer. */
  health?: SaverState;
  saveState: (state: State) => Promise<void>;
  log?: (message: string) => void;
  fetch?: typeof fetch;
  /** Stops at once, also in the middle of a download. */
  signal?: AbortSignal;
  /** Asked before each recording. Throws when the folder cannot take one. */
  checkFolder?: () => Promise<void>;
  /** The server answered, and the folder can take clips. `waiting`: how many it offers. */
  onContact?: (waiting: number) => void;
  /** A file was written, so the folder works. */
  onWritten?: () => void;
  onSaved?: () => void;
  now?: () => number;
}

/**
 * Removes what the customer no longer keeps, then copies everything the server is offering
 * now. Returns how many recordings were saved.
 */
export async function syncOnce(options: SyncOptions): Promise<number> {
  const { token, signal } = options;
  const fetcher = options.fetch ?? fetch;
  const log = options.log ?? (() => {});
  const server = serverUrl(options.server);
  const now = options.now ?? Date.now;
  const authorization = { Authorization: `Bearer ${token}` };

  const listed = await fetcher(jobsUrl(server, options.health), {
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
  const { jobs, remove = [] } = (await listed.json()) as JobList;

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

  /** Clips that are in the folder now, also when Everkeep has not heard it yet. */
  let written = 0;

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
        await onDisk(mkdir(dirname(temporary), { recursive: true }));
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
        const path = await onDisk(target(names, sha256, previous));
        await onDisk(move(temporary, join(options.folder, ...path)));
        saved.push({ path, sha256 });
      }
      forgetRemoval(job.clipId);
      const hadPrevious = Object.hasOwn(options.state.clips, job.clipId);
      options.state.clips[job.clipId] = saved;
      try {
        await onDisk(options.saveState(options.state));
      } catch (error) {
        // Keep in-memory state aligned with disk if persisting state fails.
        if (hadPrevious) options.state.clips[job.clipId] = previous;
        else delete options.state.clips[job.clipId];
        throw error;
      }
      written += 1;
      options.onWritten?.();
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
      // One that stays goes at the next start. It must not hide what went wrong above.
      for (const { temporary } of received) await rm(temporary, { force: true }).catch(() => {});
    }
  }

  // An earlier version wrote down only the recording. That does not say what we removed where.
  const removals = () => (options.state.removing ?? []).filter((item) => Array.isArray(item?.paths));

  function forgetRemoval(clipId: string): void {
    options.state.removing = removals().filter((item) => item.clipId !== clipId);
  }

  /** Writes down exactly these files as going, or that none is. */
  async function setGoing(removal: Removal, paths: string[]): Promise<void> {
    forgetRemoval(removal.clipId);
    if (paths.length > 0) options.state.removing!.push({ ...removal, paths });
    await options.saveState(options.state);
  }

  /** Whether the folder that a removal started in is there, and is still that one. */
  async function isThere({ folder, folderId, place }: Removal): Promise<boolean> {
    try {
      return (await readMarker(folder)) === folderId && (await placeOf(folder)) === place;
    } catch {
      return false;
    }
  }

  /**
   * Whether we removed this file. Its date folder must still be there: we leave it until
   * Everkeep knows, so without it the customer moved or renamed something.
   */
  async function weRemoved({ folder, paths }: Removal, names: string[]): Promise<boolean> {
    return (
      paths.includes(names.join('/')) &&
      !(await look(join(folder, ...names))) &&
      (await isInside(folder, names.slice(0, -1)).catch(() => false))
    );
  }

  const urlOf = (clipId: string) => `${server}/api/companion/clips/${encodeURIComponent(clipId)}`;

  /** Whether our own record of these files agrees that they are what the server calls old. */
  function isOld({ eventTime, before, copies }: ClipRemoval, files: SavedFile[]): boolean {
    const known = files.map(({ sha256 }) => sha256).join();
    return (
      files.length > 0 &&
      copies.some((copy) => copy.join() === known) &&
      eventTime < before &&
      before < now() - YOUNGEST_REMOVED_MS &&
      // Each file is in a folder with the date it was made. Time zones move that a little.
      files.every(({ path }) => {
        const date = path.at(-2) ?? '';
        return (
          /^\d{4}-\d\d-\d\d$/.test(date) && Math.abs(Date.parse(date) - eventTime) < 2 * DAY_MS
        );
      })
    );
  }

  const look = (path: string) =>
    lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });

  /** Whether the customer left the whole folder where it was when they chose it. */
  const folderStayed = async () =>
    options.place !== undefined && (await placeOf(options.folder)) === options.place;

  /** The files that are there and exactly as we wrote them. Undefined when any is not. */
  async function unchanged(files: SavedFile[], resumed: Removal | undefined) {
    const found = [];
    for (const { path: names, sha256 } of files) {
      const path = join(options.folder, ...names);
      const before = await look(path);
      if (!before && resumed && (await weRemoved(resumed, names))) continue;
      if (!before?.isFile() || !(await isInside(options.folder, names))) return undefined;
      if ((await hashFile(path)) !== sha256) return undefined;
      found.push({ path, names, before });
    }
    return found;
  }

  /** The folder is the customer's own. A full disk is a reason to go on, not to stop. */
  async function folderIsThere(): Promise<void> {
    try {
      await options.checkFolder?.();
    } catch (error) {
      if (!(error instanceof FolderError && error.issue === 'full')) throw error;
    }
  }

  async function answered(url: string, body: unknown): Promise<Response> {
    const response = await post(url, body, fetcher, { token, signal });
    if (response.status === 401) {
      await response.body?.cancel();
      throw new NotPairedError();
    }
    return response;
  }

  async function report(clipId: string, result: RemovalResult, folder?: string): Promise<void> {
    const response = await answered(`${urlOf(clipId)}/removed`, result);
    await response.body?.cancel();
    // 404: the customer erased the clip from Everkeep, so nobody asks about it again.
    if (result.result === 'kept' || !(response.ok || response.status === 404)) return;
    const files = options.state.clips[clipId] ?? [];
    delete options.state.clips[clipId];
    forgetRemoval(clipId);
    await options.saveState(options.state);
    for (const { path } of files) {
      // Only when nothing is left in it.
      if (folder) await rmdir(dirname(join(folder, ...path))).catch(() => {});
      log(`Removed ${path.join('/')}`);
    }
  }

  const reportRemoved = (clipId: string, files: SavedFile[], folder: string) =>
    report(clipId, { result: 'removed', files: files.map(({ sha256 }) => sha256) }, folder);

  /** The server says yes right now, and its clock agrees with ours. */
  async function mayRemove(clipId: string): Promise<boolean> {
    const response = await answered(`${urlOf(clipId)}/remove`, {});
    if (!response.ok) {
      await response.body?.cancel();
      return false;
    }
    const answer = (await response.json()) as Partial<RemovalAnswer>;
    return answer.remove === true && Math.abs(Number(answer.now) - now()) < DAY_MS;
  }

  async function removeOld(old: ClipRemoval): Promise<void> {
    const { clipId } = old;
    const files = Object.hasOwn(options.state.clips, clipId) ? options.state.clips[clipId]! : [];
    let resumed = removals().find((item) => item.clipId === clipId);
    let found;
    let folderId: string | undefined;
    try {
      if (resumed && (resumed.folder !== options.folder || !(await isThere(resumed)))) {
        resumed = undefined; // that was in another folder
      }
      folderId = await readMarker(options.folder);
      if (isOld(old, files) && (await folderStayed())) found = await unchanged(files, resumed);
    } catch {
      // A file that we cannot read is one that we are not sure of.
    }
    await folderIsThere(); // or everything only looked gone because the drive was unplugged
    if (!found || !folderId) return report(clipId, { result: 'kept', files: [] });

    const { folder } = options;
    const removal = { clipId, folder, folderId, place: options.place!, paths: [] };
    let going = resumed?.paths ?? [];
    const asked = performance.now();
    const stillYes = () => !signal?.aborted && performance.now() - asked <= YES_LASTS_MS;
    let gone = 0;
    if (await mayRemove(clipId)) {
      for (const { path, names, before } of found) {
        // Written down first: a crash in the middle must not leave a file that nobody explains.
        const name = names.join('/');
        going = [...going.filter((other) => other !== name), name];
        await setGoing(removal, going);
        let went = false;
        try {
          const latest = await look(path);
          const same =
            latest?.isFile() &&
            latest.size === before.size &&
            latest.mtimeMs === before.mtimeMs;
          // The place last: a folder can be moved at any moment.
          if (same && (await isInside(folder, names)) && (await folderStayed()) && stillYes()) {
            await rm(path);
            went = true;
          }
        } catch {
          // Open in another program, or not ours to remove.
        }
        if (!went) {
          going = going.filter((other) => other !== name);
          await setGoing(removal, going);
          break;
        }
        gone += 1;
      }
      if (gone < found.length) await report(clipId, { result: 'kept', files: [] });
    }
    if (gone === found.length) await reportRemoved(clipId, files, folder);
  }

  /**
   * Tells the server about files that went just before the program or the connection stopped.
   * Looks in the folder they were in, also when the customer chose another one since.
   */
  async function finishRemovals(): Promise<void> {
    for (const removal of removals()) {
      if (lookedFor.has(removal)) continue;
      const { clipId, folder, paths } = removal;
      const files = options.state.clips[clipId] ?? [];
      const left: string[] = [];
      let gone = 0;
      try {
        for (const { path } of files) {
          if (await weRemoved(removal, path)) gone += 1;
          else if (await look(join(folder, ...path))) left.push(path.join('/'));
        }
      } catch {
        continue; // a folder that we cannot read tells us nothing
      }
      // Asked last, or everything only looked gone because the drive was unplugged.
      const there = await isThere(removal);
      if (there && files.length > 0 && gone === files.length) {
        await reportRemoved(clipId, files, folder);
        continue;
      }
      // The program stopped before these went. From here on they are the customer's to move.
      const going = paths.filter((path) => !left.includes(path));
      if (there && going.length < paths.length) await setGoing(removal, going);
      else if (folder !== options.folder) lookedFor.add(removal);
    }
  }

  // Without a way to check the folder, nothing in it is ours to remove.
  if (options.checkFolder) {
    try {
      await folderIsThere();
      await finishRemovals();
      if (remove.length > 0 && !(await folderStayed().catch(() => false))) {
        log(
          'Old clips stay, because the Everkeep folder may have been moved. Choose the folder again when you set up Everkeep if they may go.',
        );
      }
      for (const old of remove) await removeOld(old);
    } catch (error) {
      if (signal?.aborted || error instanceof NotPairedError || error instanceof FolderError) {
        throw error;
      }
      log('Old clips were not removed. It will be tried again.');
    }
    await options.checkFolder(); // says so when the disk is still full
  }
  options.onContact?.(jobs.length);

  let count = 0;
  let unwritten = 0;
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
      if (!(error instanceof DiskError)) {
        log('A download was interrupted. It will be tried again.');
        continue;
      }
      // Is it the drive, or only this clip? These throw when it is the drive.
      await options.checkFolder?.();
      await checkWritable(options.folder);
      options.onWritten?.();
      unwritten += 1;
      log('A clip could not be written. It will be tried again.');
    }
  }
  // A small file fits, but no clip does. One clip alone can be the clip's own fault.
  if (written === 0 && unwritten > 1) throw new FolderError('failing');
  return count;
}
