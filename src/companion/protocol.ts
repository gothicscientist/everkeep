/** What the server and the PC/NAS program say to each other. */

export interface PairStart {
  /** Short code the customer types on the Everkeep page. */
  code: string;
  /** Held by the program only, to collect its token once the code is approved. */
  secret: string;
  expiresInSeconds: number;
  approveUrl: string;
}

export interface ClipJob {
  clipId: string;
  /** Changes when Ring revises the recording. */
  version: string;
  /** One MP4 each. Recordings longer than 15 minutes come in parts. */
  files: { part: number; folders: string[]; name: string }[];
}

/**
 * A recording that is older than the customer keeps clips. The program removes its files only
 * when they are still as it wrote them, and asks the server again right before.
 */
export interface ClipRemoval {
  clipId: string;
  /** When it happened, and the moment before which clips can go, in epoch milliseconds. */
  eventTime: number;
  before: number;
  /** What the server knows about each file, in order. One list for each copy it has on record. */
  copies: string[][];
}

export interface JobList {
  jobs: ClipJob[];
  /** Only for a program that says it can do this. An older one keeps everything. */
  remove?: ClipRemoval[];
}

/** Added to the question for jobs by a program that can remove old clips. */
export const CAN_REMOVE = 'remove';

/**
 * How saving goes on this computer, sent with the question for jobs. One of these words and
 * nothing else: no path, no file name and no text of an error leaves the computer. An older
 * program sends none.
 */
export const SAVER_STATES = [
  'ok',
  'folder_missing',
  'disk_full',
  'read_only',
  'drive_failing',
] as const;
export type SaverState = (typeof SAVER_STATES)[number];

/** The server's yes, for this one recording and only for a moment. */
export interface RemovalAnswer {
  remove: true;
  /** What time it is for the server. */
  now: number;
}

export interface RemovalResult {
  /** "kept": a file was moved, changed or not found, so everything stayed. */
  result: 'removed' | 'kept';
  /** The fingerprints of the files that went. */
  files: string[];
}

export interface CopiedFile {
  bytes: number;
  sha256: string;
}

export interface ClipDone {
  version: string;
  files: CopiedFile[];
  /** Ring returned less than the whole range. */
  partial: boolean;
}

/** Set on a download when Ring returned less than the whole range. */
export const PARTIAL_HEADER = 'x-everkeep-partial';
