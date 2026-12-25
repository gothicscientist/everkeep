/**
 * Storage contracts. Only in-memory versions exist so far (see memory.ts);
 * the server refuses to start in production until durable ones are written.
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

/** Remembers webhook request ids so a redelivery is not processed twice. */
export interface ReceiptStore {
  /** False if this id was already claimed. */
  claim(requestId: string, now: number): Promise<boolean>;
  release(requestId: string): Promise<void>;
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
  /** The range that was saved. */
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
  deleteByAccount(accountId: string): Promise<void>;
}

export interface Stores {
  clips: ClipStore;
  drive: DriveStore;
  billing: BillingStore;
  receipts: ReceiptStore;
  users: UserStore;
  pendingLinks: PendingLinkStore;
  connections: ConnectionStore;
}
