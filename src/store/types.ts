/**
 * Storage contracts. Only in-memory versions exist so far (see memory.ts);
 * the server refuses to start in production until durable ones are written.
 */
export interface User {
  id: string;
  email: string;
  createdAt: number;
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

/** What we last learned about a customer's payment, from either billing system. */
export interface BillingRecord {
  accountId: string;
  /** Ring billing: what each active Ring subscription covers. */
  coverage: { deviceIds: string[]; locationIds: string[]; expiresAt: number }[];
  /** Stripe billing: the whole account, until this time. */
  accountPaidUntil?: number;
  stripeSubscriptionId?: string;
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

export interface Stores {
  billing: BillingStore;
  receipts: ReceiptStore;
  users: UserStore;
  pendingLinks: PendingLinkStore;
  connections: ConnectionStore;
}
