/**
 * Storage contracts. sqlite.ts implements them.
 */
export interface User {
  id: string;
  email: string;
  createdAt: number;
  /** IANA name, for file and folder names, such as "America/Chicago". */
  timeZone?: string;
}

/** A token Ring has sent us that no customer has claimed yet. */
export interface PendingLink {
  accountId: string;
  sealedTokens: string;
  hardwareId: string;
  createdAt: number;
  /** Set while one request is claiming it. */
  lockedUntil?: number;
  /** Ring accepted the nonce; only the final PATCH is left. */
  verified?: boolean;
}

export interface RingConnection {
  accountId: string;
  userId: string;
  sealedTokens: string;
  hardwareId: string;
  status: 'active' | 'needs_relink';
  linkedAt: number;
  refreshedAt: number;
  /** Bumped on every token write, so a stale refresh cannot overwrite a newer one. */
  version: number;
}

export interface UserStore {
  findById(id: string): Promise<User | undefined>;
  findOrCreateByEmail(email: string): Promise<User>;
  setTimeZone(id: string, timeZone: string): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface PendingLinkStore {
  put(link: PendingLink): Promise<void>;
  list(): Promise<PendingLink[]>;
  /** Atomically locks the link. False if it is gone or already locked. */
  lock(accountId: string, now: number, ttlMs: number): Promise<boolean>;
  unlock(accountId: string): Promise<void>;
  markVerified(accountId: string): Promise<void>;
  delete(accountId: string): Promise<void>;
}

export interface ConnectionStore {
  get(accountId: string): Promise<RingConnection | undefined>;
  list(): Promise<RingConnection[]>;
  listByUser(userId: string): Promise<RingConnection[]>;
  put(connection: RingConnection): Promise<void>;
  /** Conditional write: false if the stored version is no longer `expectedVersion`. */
  replace(connection: RingConnection, expectedVersion: number): Promise<boolean>;
  delete(accountId: string): Promise<void>;
}

/** What we last learned from Ring about a customer's payment. */
export interface BillingRecord {
  accountId: string;
  /** What each active Ring subscription covers. */
  coverage: { deviceIds: string[]; locationIds: string[]; expiresAt: number }[];
  updatedAt: number;
}

export interface BillingStore {
  get(accountId: string): Promise<BillingRecord | undefined>;
  put(record: BillingRecord): Promise<void>;
  delete(accountId: string): Promise<void>;
}

/** A webhook whose work is not done yet. */
export interface InboxJob {
  requestId: string;
  job: string;
  receivedAt: number;
  /** Failed tries so far. */
  attempts: number;
}

/**
 * Webhooks Ring has delivered. One write both remembers the request id, so a
 * redelivery is ignored, and keeps the work still to do.
 */
export interface InboxStore {
  /** False if this id was already taken. Finished ids are forgotten after a few days. */
  add(requestId: string, job: string, now: number): Promise<boolean>;
  /** Unfinished jobs that are due, oldest first. */
  due(now: number, limit: number): Promise<InboxJob[]>;
  retry(requestId: string, at: number): Promise<void>;
  /** Erases the job and keeps only the id. */
  finish(requestId: string): Promise<void>;
}

/** A customer's Google Drive, as a place to save one Ring account's clips. */
export interface DriveConnection {
  accountId: string;
  sealedTokens: string;
  status: 'active' | 'needs_reconnect';
  connectedAt: number;
}

export interface DriveStore {
  get(accountId: string): Promise<DriveConnection | undefined>;
  put(connection: DriveConnection): Promise<void>;
  delete(accountId: string): Promise<void>;
}

export type NotSavedReason =
  | 'not_subscribed'
  | 'encrypted'
  | 'no_destination'
  | 'waiting_for_pc'
  | 'no_recording'
  | 'storage_full'
  | 'relink_needed'
  | 'not_authorized'
  | 'unreadable'
  | 'failed';

/**
 * One Ring recording: what happened, and whether it was saved. This is both the
 * searchable archive and the gap log. It never holds video.
 */
export interface ClipRecord {
  id: string;
  accountId: string;
  deviceId: string;
  deviceName?: string;
  /** Camera module, on multi-camera devices. */
  componentId?: string;
  kind: 'motion' | 'ding';
  subType?: string;
  /** When Ring says it happened, epoch milliseconds. */
  eventTime: number;
  createdAt: number;
  status: 'waiting' | 'saved' | 'not_saved';
  /** Why it is not saved, or not saved yet. */
  reason?: NotSavedReason;
  /** When the backup worker looks at it next. Unset once nothing is left to do. */
  nextAttemptAt?: number;
  attempts: number;
  /** Ring's event id, once found in Event History. */
  eventId?: string;
  /** First download try. Ring's "not ready yet" answers are retried from here. */
  firstDownloadAt?: number;
  /** Needed to check the plan again when a PC or NAS fetches the clip later. */
  locationId?: string;
  /** The finished recording, as Ring last described it. A PC or NAS copies this. */
  recording?: {
    start: number;
    end: number;
    prerollOffset: number | null;
    /** Changes when Ring revises the recording, so it is copied again. */
    version: string;
  };
  /** The range that was saved to Google Drive. */
  saved?: {
    start: number;
    end: number;
    prerollOffset: number | null;
    fileIds: string[];
  };
  /** Ring returned less than the whole range. */
  partial?: boolean;
}

export interface ClipStore {
  get(id: string): Promise<ClipRecord | undefined>;
  put(record: ClipRecord): Promise<void>;
  delete(id: string): Promise<void>;
  /** Records whose nextAttemptAt has arrived, oldest first. */
  listDue(now: number): Promise<ClipRecord[]>;
  /** Newest first. */
  listByAccount(accountId: string): Promise<ClipRecord[]>;
  /** Records already matched to this Ring event. */
  listByEvent(accountId: string, eventId: string): Promise<ClipRecord[]>;
  deleteByAccount(accountId: string): Promise<void>;
}

/** The Everkeep program on a customer's PC or NAS, paired with one Ring account. */
export interface Companion {
  id: string;
  accountId: string;
  /** What the customer called the computer. */
  name: string;
  /** SHA-256 of the program's sign-in token. The token itself is never stored. */
  tokenHash: string;
  pairedAt: number;
  lastSeenAt?: number;
}

/** A program waiting for its customer to type the code it shows. */
export interface Pairing {
  secretHash: string;
  code: string;
  name: string;
  expiresAt: number;
  /** Set once the signed-in customer has approved it. */
  accountId?: string;
}

/** What one paired computer did with one recording. */
export interface LocalCopy {
  companionId: string;
  clipId: string;
  accountId: string;
  version: string;
  /** "skipped": it can never be copied, so it is not offered again. */
  status: 'saved' | 'skipped';
  files?: { bytes: number; sha256: string }[];
  partial?: boolean;
  at: number;
}

export interface CompanionStore {
  /** False when too many pairings are already waiting. Expired ones are dropped first. */
  addPairing(pairing: Pairing, now: number, limit: number): Promise<boolean>;
  findPairing(by: { code: string } | { secretHash: string }, now: number): Promise<Pairing | undefined>;
  /** False if it is gone or someone already approved it. */
  approvePairing(secretHash: string, accountId: string, now: number): Promise<boolean>;
  deletePairing(secretHash: string): Promise<void>;
  put(companion: Companion): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<Companion | undefined>;
  listByAccount(accountId: string): Promise<Companion[]>;
  delete(id: string): Promise<void>;
  /** Recordings since `since` that this computer has not handled yet, newest first. */
  pending(companion: Companion, since: number, limit: number): Promise<ClipRecord[]>;
  putCopy(copy: LocalCopy): Promise<void>;
  /** Has any computer saved this recording? */
  hasSavedCopy(clipId: string): Promise<boolean>;
  deleteByAccount(accountId: string): Promise<void>;
}

export interface Stores {
  companions: CompanionStore;
  clips: ClipStore;
  drive: DriveStore;
  billing: BillingStore;
  inbox: InboxStore;
  users: UserStore;
  pendingLinks: PendingLinkStore;
  connections: ConnectionStore;
}
