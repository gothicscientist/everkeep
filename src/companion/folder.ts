/**
 * The customer's folder. It may sit on a drive that is unplugged or a share that is
 * not mounted, and then the same path is an empty folder on the wrong disk. A small
 * marker file tells the two apart, so clips never go where the customer won't find them.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

export const MARKER = '.everkeep';
/** Left free, so that Everkeep never fills the disk a computer runs from. */
export const RESERVE_BYTES = 500 * 1024 * 1024;

export type FolderIssue = 'missing' | 'full' | 'read_only' | 'failing';

const MESSAGES: Record<FolderIssue, string> = {
  missing: 'The Everkeep folder is not there. Is the drive or share connected?',
  full: 'The disk is almost full. Free up some space and saving starts again.',
  read_only: 'Everkeep is not allowed to save in this folder.',
  failing: 'Clips cannot be written to this drive. Check the drive or choose another folder.',
};

export class FolderError extends Error {
  constructor(readonly issue: FolderIssue) {
    super(MESSAGES[issue]);
    this.name = 'FolderError';
  }
}

/** Says what is wrong with the folder, when that is what an error is about. */
export function folderError(error: unknown): FolderError | undefined {
  if (error instanceof FolderError) return error;
  switch ((error as NodeJS.ErrnoException | undefined)?.code) {
    case 'ENOSPC':
    case 'EDQUOT':
      return new FolderError('full');
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return new FolderError('read_only');
    default:
      return undefined;
  }
}

/** The id of the folder that is at this path now. Undefined when there is none. */
export async function readMarker(folder: string): Promise<string | undefined> {
  try {
    return (await readFile(join(folder, MARKER), 'utf8')).split('\n')[0]!.trim() || undefined;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'EACCES' || code === 'EPERM') throw new FolderError('read_only');
    return undefined; // no file, no folder, no drive, or a share that stopped answering
  }
}

/** Makes this the customer's folder. Returns the id to check it by. */
export async function claimFolder(folder: string): Promise<string> {
  try {
    await mkdir(folder, { recursive: true });
    const existing = await readMarker(folder);
    if (existing) return existing;
    const id = randomUUID();
    await writeFile(
      join(folder, MARKER),
      `${id}\nEverkeep saves clips in this folder. Keep this file: it is how Everkeep knows the folder.\n`,
    );
    return id;
  } catch (error) {
    const known = folderError(error);
    if (known) throw known;
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new FolderError('missing');
    throw error;
  }
}

/**
 * Which folder on its disk is mounted where `path` is, from Linux's own list of mounts. For a
 * container this is the only sign that its folder was moved on the NAS: inside, the path stays
 * the same, but Linux shows here where the folder is now.
 */
export function mountedFrom(mounts: string, path: string): string {
  let best = { point: '', root: '' };
  for (const line of mounts.split('\n')) {
    const [, , , root, escaped] = line.split(' ');
    if (!root || !escaped) continue;
    const point = escaped.replace(/\\([0-7]{3})/g, (_, code: string) =>
      String.fromCharCode(parseInt(code, 8)),
    );
    const holds = point === '/' || path === point || path.startsWith(`${point}/`);
    // Of two mounts at the same place, the later one is on top.
    if (holds && point.length >= best.point.length) best = { point, root };
  }
  if (!best.root) throw new Error('No mount found for the folder');
  return best.root;
}

/**
 * Where the folder really is, past every link. Written down when the customer chooses the
 * folder, so that it can be told later whether they moved it and left a link behind.
 */
export async function placeOf(folder: string): Promise<string> {
  const path = await realpath(folder);
  if (process.platform !== 'linux') return path;
  return `${path} from ${mountedFrom(await readFile('/proc/self/mountinfo', 'utf8'), path)}`;
}

/** The same for a folder that was chosen before this was written down. Undefined if unsure. */
export async function placeNow(folder: string): Promise<string | undefined> {
  try {
    return (await realpath(folder)) === folder ? await placeOf(folder) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a file is really inside the folder where we put it, and not behind a link. */
export async function isInside(folder: string, names: string[]): Promise<boolean> {
  // Some disks change the case or the accents of a name that they are asked for.
  const plain = (path: string[]) => path.join('/').normalize('NFC').toLowerCase();
  const found = relative(await realpath(folder), await realpath(join(folder, ...names)));
  return plain(found.split(sep)) === plain(names);
}

/** Throws unless this is still the customer's folder, with room for another clip. */
export async function checkFolder(
  folder: string,
  id: string,
  reserve = RESERVE_BYTES,
): Promise<void> {
  if ((await readMarker(folder)) !== id) throw new FolderError('missing');
  const disk = await statfs(folder).catch(() => {
    throw new FolderError('missing'); // pulled out just now
  });
  // Some network shares do not report a size.
  if (disk.blocks > 0 && disk.bavail * disk.bsize < reserve) throw new FolderError('full');
}

/**
 * Throws unless a file can be written in the folder. Asked only after a write failed: doing it
 * all the time would keep the disk of a NAS awake.
 */
export async function checkWritable(folder: string): Promise<void> {
  // The name of an unfinished download, so that one left behind is cleared like any other.
  const path = join(folder, `.${randomBytes(6).toString('hex')}.part`);
  try {
    // On the drive itself, not only in memory: a failing one can look fine until then.
    await writeFile(path, 'Everkeep', { flush: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new FolderError('missing');
    throw folderError(error) ?? new FolderError('failing');
  } finally {
    await rm(path, { force: true }).catch(() => {});
  }
}

/**
 * Removes downloads that a power cut left unfinished. Returns how many. Skips folders
 * inside that Everkeep may not open, such as "System Volume Information" on a drive.
 */
export async function removeUnfinished(folder: string): Promise<number> {
  let removed = 0;
  const waiting = [folder];
  while (waiting.length > 0) {
    const inside = waiting.pop()!;
    let entries;
    try {
      entries = await readdir(inside, { withFileTypes: true });
    } catch (error) {
      const { code = '' } = error as NodeJS.ErrnoException;
      if (inside !== folder && ['EACCES', 'EPERM', 'ENOENT'].includes(code)) continue;
      throw error;
    }
    for (const entry of entries) {
      const path = join(inside, entry.name);
      if (entry.isDirectory()) waiting.push(path);
      if (!entry.isFile() || !/^\.[0-9a-f]{12}\.part$/.test(entry.name)) continue;
      await rm(path, { force: true });
      removed += 1;
    }
  }
  return removed;
}

/** Whether a container's folder is a folder of the NAS, not one that goes with the container. */
export async function isMounted(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).dev !== (await stat(dirname(folder))).dev;
  } catch {
    return false;
  }
}
