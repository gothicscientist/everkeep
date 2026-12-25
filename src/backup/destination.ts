/** Where the backup worker puts files. Google Drive now; the PC/NAS program later. */

export interface ClipFile {
  /** Folder names below the destination's root, such as camera then date. */
  folders: { key: string; name: string }[];
  name: string;
  /** Stable for the same content range, so a repeated save does not duplicate. */
  key: string;
  data: Buffer;
}

export interface Destination {
  /** Has the customer set this destination up, and is it still usable? */
  ready(accountId: string): Promise<boolean>;
  /** Returns an id that `remove` understands. */
  save(accountId: string, file: ClipFile): Promise<string>;
  remove(accountId: string, fileId: string): Promise<void>;
}

/** The customer has not set up a place to save to, or must reconnect it. */
export class NoDestinationError extends Error {
  constructor() {
    super('No usable destination');
    this.name = 'NoDestinationError';
  }
}
