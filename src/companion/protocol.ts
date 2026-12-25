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

export interface JobList {
  jobs: ClipJob[];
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
