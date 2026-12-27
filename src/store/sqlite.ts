/**
 * All server data in one SQLite file, using the database built into Node.
 * It holds no video. OAuth tokens arrive here already encrypted.
 *
 * One server process is assumed. The file needs an encrypted disk and backups.
 */
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { TokenCipher } from '../crypto.js';
import type {
  AlertDelivery,
  AlertPreferences,
  ArchiveItem,
  BillingRecord,
  CameraRecord,
  ClipRecord,
  CloudDeletionReason,
  CloudPlace,
  Companion,
  DriveConnection,
  Erased,
  HistoryPosition,
  IncidentRecord,
  LocalCopy,
  ManualClipRecord,
  OfflineGap,
  Pairing,
  PendingLink,
  RemovedClip,
  RingConnection,
  Stores,
  User,
} from './types.js';
import { KEEP_MONTHS } from './types.js';

/** Ring retries for about an hour, then keeps failed webhooks 72 hours for replay. */
const INBOX_MEMORY_MS = 96 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** A login that was never finished is dead after 15 minutes. This leaves room for one under way. */
const PENDING_LINK_MEMORY_MS = 60 * 60_000;
/** Sign-in codes are counted for up to this long, to limit how many are sent. */
const CHALLENGE_MEMORY_MS = 2 * 60 * 60_000;
/** Which emails went out. Nothing looks back further than a month, except as below. */
const DELIVERY_MEMORY_MS = 400 * DAY_MS;
const BUSY_TIMEOUT_MS = 5_000;
const CHECKPOINT_RETRY_MS = 5_000;

/** Add a new entry to change the schema. Never edit one that has been released. */
const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL, time_zone TEXT);
  CREATE TABLE pending_links (account_id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE connections (
    account_id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    version INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE INDEX connections_user ON connections (user_id);
  CREATE TABLE billing (account_id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE drive (account_id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE clips (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, event_id TEXT,
    event_time INTEGER NOT NULL, next_attempt_at INTEGER, data TEXT NOT NULL);
  CREATE INDEX clips_account ON clips (account_id, event_time);
  CREATE INDEX clips_event ON clips (account_id, event_id);
  CREATE INDEX clips_due ON clips (next_attempt_at) WHERE next_attempt_at IS NOT NULL;
  CREATE TABLE inbox (
    request_id TEXT PRIMARY KEY, received_at INTEGER NOT NULL,
    due_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0, job TEXT);
  CREATE INDEX inbox_due ON inbox (due_at) WHERE due_at IS NOT NULL;
  CREATE INDEX inbox_received ON inbox (received_at);
  `,
  `
  CREATE TABLE pairings (
    secret_hash TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL, account_id TEXT, data TEXT NOT NULL);
  CREATE TABLE companions (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE, data TEXT NOT NULL);
  CREATE INDEX companions_account ON companions (account_id);
  CREATE TABLE local_copies (
    clip_id TEXT NOT NULL, companion_id TEXT NOT NULL, account_id TEXT NOT NULL,
    version TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (clip_id, companion_id));
  CREATE INDEX local_copies_account ON local_copies (account_id);
  `,
  // Proof that deletions happen. It must never say whose data it was.
  `
  ALTER TABLE users ADD COLUMN generation TEXT;
  CREATE TABLE deletions (deleted_at INTEGER NOT NULL, source TEXT NOT NULL);
  UPDATE connections SET data = json_set(data, '$.confirmedAt', json_extract(data, '$.linkedAt'));
  UPDATE pending_links SET data = json_set(data, '$.grantedAt', json_extract(data, '$.createdAt'));
  `,
  // offline_gaps is worked out from the history, so late events need no repair.
  `
  ALTER TABLE clips ADD COLUMN device_id TEXT AS (json_extract(data, '$.deviceId'));
  ALTER TABLE clips ADD COLUMN status TEXT AS (json_extract(data, '$.status'));
  CREATE INDEX clips_device ON clips (account_id, device_id, event_time);
  CREATE INDEX clips_status ON clips (account_id, status, event_time);
  CREATE TABLE cameras (
    account_id TEXT NOT NULL, device_id TEXT NOT NULL, linked_at INTEGER NOT NULL,
    checked_at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (account_id, device_id));
  CREATE TABLE camera_status (
    account_id TEXT NOT NULL, device_id TEXT NOT NULL, at INTEGER NOT NULL,
    linked_at INTEGER NOT NULL, state TEXT NOT NULL, source TEXT NOT NULL,
    PRIMARY KEY (account_id, device_id, at));
  -- Ring's status can lag behind its own events: a check within 5 minutes proves nothing.
  CREATE VIEW camera_history AS
    SELECT * FROM camera_status s
    WHERE s.source = 'event' OR s.state = 'removed' OR NOT EXISTS (
      SELECT 1 FROM camera_status e
      WHERE e.account_id = s.account_id AND e.device_id = s.device_id
        AND e.at BETWEEN s.at - 299999 AND s.at AND e.source = 'event');
  CREATE VIEW offline_gaps AS
    SELECT s.account_id, s.device_id, s.at AS started_at, s.source AS start_source,
      e.at AS ended_at, e.source AS end_source
    FROM camera_history s LEFT JOIN camera_history e
      ON e.account_id = s.account_id AND e.device_id = s.device_id AND e.at = (
        SELECT min(n.at) FROM camera_history n
        WHERE n.account_id = s.account_id AND n.device_id = s.device_id
          AND n.at > s.at AND n.state <> 'offline')
    WHERE s.state = 'offline' AND coalesce((
      SELECT p.state FROM camera_history p
      WHERE p.account_id = s.account_id AND p.device_id = s.device_id AND p.at < s.at
      ORDER BY p.at DESC LIMIT 1), '') <> 'offline';
  `,
  // Incident folders, clip memberships, and owner-added MP4 records.
  `
  CREATE TABLE incidents (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, linked_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE INDEX incidents_account ON incidents (account_id, updated_at DESC);
  CREATE TABLE incident_clips (
    incident_id TEXT NOT NULL, clip_id TEXT NOT NULL, account_id TEXT NOT NULL,
    added_at INTEGER NOT NULL, PRIMARY KEY (incident_id, clip_id));
  CREATE INDEX incident_clips_account ON incident_clips (account_id, clip_id);
  CREATE TABLE manual_clips (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, incident_id TEXT NOT NULL,
    linked_at INTEGER NOT NULL, event_time INTEGER NOT NULL, created_at INTEGER NOT NULL,
    data TEXT NOT NULL);
  CREATE INDEX manual_clips_incident ON manual_clips (incident_id, event_time);
  CREATE INDEX manual_clips_account ON manual_clips (account_id, event_time);
  `,
  // Returning-customer email sign-in challenges, notification preferences, and calm alert log.
  `
  CREATE TABLE auth_challenges (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT NOT NULL,
    code_hash TEXT NOT NULL, magic_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, used_at INTEGER);
  CREATE INDEX auth_challenges_user ON auth_challenges (user_id, created_at DESC);
  CREATE INDEX auth_challenges_email ON auth_challenges (email, created_at DESC);
  CREATE TABLE alert_prefs (
    user_id TEXT PRIMARY KEY,
    saving_stopped INTEGER NOT NULL DEFAULT 1,
    camera_offline INTEGER NOT NULL DEFAULT 1,
    monthly_digest INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL);
  CREATE TABLE alert_deliveries (
    account_id TEXT NOT NULL, kind TEXT NOT NULL, dedupe_key TEXT NOT NULL,
    sent_at INTEGER NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (account_id, kind, dedupe_key));
  CREATE INDEX alert_deliveries_kind ON alert_deliveries (account_id, kind, sent_at DESC);
  `,
  // Deletions whose record has not left for the backups yet. A row goes once it has.
  `
  CREATE TABLE unsent_deletions (
    mark TEXT NOT NULL, at INTEGER NOT NULL, source TEXT NOT NULL, removed_at INTEGER,
    PRIMARY KEY (mark, at));
  `,
  `ALTER TABLE alert_prefs ADD COLUMN offline_every TEXT NOT NULL DEFAULT 'day'`,
  // The first-visit tour opens by itself once per customer, not once per browser.
  `
  ALTER TABLE users ADD COLUMN tour_seen INTEGER NOT NULL DEFAULT 0;
  `,
  // Deleting a clip looks for the incidents it is in. The primary key starts with the incident.
  'CREATE INDEX incident_clips_clip ON incident_clips (clip_id)',
  // How far each camera's event history was checked for clips we never heard about.
  `
  CREATE TABLE history_positions (
    account_id TEXT NOT NULL, device_id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (account_id, device_id));
  `,
  // Off for customers from before, who linked while every clip was silent. New ones start with it on.
  'ALTER TABLE users ADD COLUMN save_sound INTEGER NOT NULL DEFAULT 0',
  // No number means Forever. `removals` holds a clip still while one of its files goes.
  `
  ALTER TABLE users ADD COLUMN keep_months INTEGER;
  CREATE TABLE removals (
    clip_id TEXT NOT NULL, place TEXT NOT NULL, account_id TEXT NOT NULL,
    until INTEGER NOT NULL, PRIMARY KEY (clip_id, place));
  `,
  // Everkeep cloud. The triggers make every way of forgetting a file also ask for its deletion,
  // in the same transaction. `cloud_deletions` names no customer, so it survives them: it is the
  // audit log. A target is a folder or one file in it, and is forgotten once nothing is left there.
  `
  CREATE TABLE cloud (account_id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE cloud_uploads (
    file TEXT PRIMARY KEY, account_id TEXT NOT NULL, month TEXT NOT NULL, bytes INTEGER NOT NULL,
    begun_at INTEGER NOT NULL, in_use INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX cloud_uploads_month ON cloud_uploads (account_id, month);
  CREATE INDEX cloud_pending ON cloud_uploads (begun_at) WHERE in_use = 0;
  -- Monthly intake survives removing a clip or starting again with an empty folder.
  CREATE TABLE cloud_usage (
    account_id TEXT PRIMARY KEY, month TEXT NOT NULL, bytes INTEGER NOT NULL);
  CREATE TRIGGER charge_saved_file AFTER UPDATE OF in_use ON cloud_uploads
  WHEN NEW.in_use = 1 AND OLD.in_use = 0 BEGIN
    INSERT INTO cloud_usage VALUES (NEW.account_id, NEW.month, NEW.bytes)
    ON CONFLICT(account_id) DO UPDATE SET month = NEW.month,
      bytes = NEW.bytes + CASE WHEN month = NEW.month THEN bytes ELSE 0 END
    WHERE month <= NEW.month;
  END;
  CREATE TABLE cloud_deletions (
    id INTEGER PRIMARY KEY, target TEXT, receipt TEXT, reason TEXT,
    requested_at INTEGER NOT NULL, due_at INTEGER NOT NULL DEFAULT 0, emptied_at INTEGER,
    done_at INTEGER, objects INTEGER NOT NULL DEFAULT 0, uploads INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX cloud_deletions_target ON cloud_deletions (target) WHERE target IS NOT NULL;
  CREATE INDEX cloud_deletions_receipt ON cloud_deletions (receipt) WHERE receipt IS NOT NULL;
  CREATE INDEX cloud_deletions_due ON cloud_deletions (due_at) WHERE done_at IS NULL;

  CREATE TRIGGER cloud_folder_gone AFTER DELETE ON cloud BEGIN
    INSERT INTO cloud_deletions (target, requested_at)
    VALUES (json_extract(OLD.data, '$.folder'), CAST(unixepoch('subsec') * 1000 AS INTEGER));
    DELETE FROM cloud_uploads WHERE account_id = OLD.account_id;
  END;
  CREATE TRIGGER cloud_file_gone AFTER INSERT ON cloud_deletions BEGIN
    DELETE FROM cloud_uploads WHERE file = NEW.target;
  END;
  CREATE TRIGGER cloud_clip_saved AFTER UPDATE OF data ON clips
  WHEN json_type(NEW.data, '$.cloud') IS NOT NULL BEGIN
    UPDATE cloud_uploads SET in_use = 1
    WHERE in_use = 0 AND file IN (SELECT value FROM json_each(NEW.data, '$.cloud.fileIds'));
  END;
  CREATE TRIGGER cloud_manual_saved AFTER INSERT ON manual_clips
  WHEN json_type(NEW.data, '$.cloudFileId') IS NOT NULL BEGIN
    UPDATE cloud_uploads SET in_use = 1 WHERE file = json_extract(NEW.data, '$.cloudFileId');
  END;
  CREATE TRIGGER cloud_clip_gone AFTER DELETE ON clips
  WHEN json_type(OLD.data, '$.cloud') IS NOT NULL BEGIN
    INSERT INTO cloud_deletions (target, requested_at)
    SELECT value, CAST(unixepoch('subsec') * 1000 AS INTEGER)
    FROM json_each(OLD.data, '$.cloud.fileIds')
    WHERE NOT EXISTS (SELECT 1 FROM cloud_deletions WHERE target = substr(value, 1, 43));
  END;
  CREATE TRIGGER cloud_clip_changed AFTER UPDATE OF data ON clips
  WHEN json_type(OLD.data, '$.cloud') IS NOT NULL BEGIN
    INSERT INTO cloud_deletions (target, requested_at)
    SELECT value, CAST(unixepoch('subsec') * 1000 AS INTEGER)
    FROM json_each(OLD.data, '$.cloud.fileIds')
    WHERE value NOT IN (SELECT value FROM json_each(NEW.data, '$.cloud.fileIds'))
      AND NOT EXISTS (SELECT 1 FROM cloud_deletions WHERE target = substr(value, 1, 43));
  END;
  CREATE TRIGGER cloud_manual_gone AFTER DELETE ON manual_clips
  WHEN json_type(OLD.data, '$.cloudFileId') IS NOT NULL BEGIN
    INSERT INTO cloud_deletions (target, requested_at)
    SELECT json_extract(OLD.data, '$.cloudFileId'), CAST(unixepoch('subsec') * 1000 AS INTEGER)
    WHERE NOT EXISTS (
      SELECT 1 FROM cloud_deletions
      WHERE target = substr(json_extract(OLD.data, '$.cloudFileId'), 1, 43));
  END;
  `,
];

/** Clips this new are saved before any backlog. */
const RECENT_MS = 60 * 60_000;

/** Condition for writes that must not outlive the Ring account. Takes its id. */
const STILL_LINKED = 'EXISTS (SELECT 1 FROM connections WHERE account_id = ?)';

/** Ring sent an event about this camera after the customer confirmed the current link. */
const HEARD_SINCE = (table: string) => `EXISTS (
  SELECT 1 FROM camera_status e
  WHERE e.account_id = ${table}.account_id AND e.device_id = ${table}.device_id
    AND e.source = 'event' AND e.at >= ?3)`;

/**
 * Which rows belong to the current link and not to an earlier one. ?2 is when we
 * stored that link, for times from our clock. ?3 is when the customer confirmed
 * it, for Ring's. Tables not named here are erased whole: too much is safer than
 * too little.
 */
const OF_THIS_LINK: Record<string, string> = {
  clips: "json_extract(data, '$.createdAt') >= ?2",
  // As old as its clip, however late the computer reported it.
  local_copies: `coalesce(
    (SELECT json_extract(c.data, '$.createdAt') FROM clips c WHERE c.id = clip_id), 0) >= ?2`,
  companions: "json_extract(data, '$.pairedAt') >= ?2",
  drive: "json_extract(data, '$.connectedAt') >= ?2",
  cloud: "json_extract(data, '$.connectedAt') >= ?2",
  cloud_uploads: 'begun_at >= ?2 AND EXISTS (SELECT 1 FROM cloud WHERE account_id = ?1)',
  cloud_usage: 'EXISTS (SELECT 1 FROM cloud WHERE account_id = ?1)',
  cameras: `linked_at >= ?2 OR ${HEARD_SINCE('cameras')}`,
  camera_status: `CASE source WHEN 'event' THEN at >= ?3
    ELSE linked_at >= ?2 OR (state = 'removed' AND at >= ?2 AND ${HEARD_SINCE('camera_status')}) END`,
  incidents: 'linked_at >= ?2',
  incident_clips: `added_at >= ?2
    AND EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id AND i.linked_at >= ?2)
    AND EXISTS (SELECT 1 FROM clips c WHERE c.id = clip_id AND json_extract(c.data, '$.createdAt') >= ?2)`,
  manual_clips: 'linked_at >= ?2',
  alert_deliveries: 'sent_at >= ?2',
};

const marks = (values: unknown[]) => values.map(() => '?').join(', ');

const ON_PC =
  "EXISTS (SELECT 1 FROM local_copies l WHERE l.clip_id = clips.id AND l.status = 'saved')";

const SHOW_CLIPS = {
  kept: "status = 'saved'",
  pc: ON_PC,
  drive: "json_extract(data, '$.saved') IS NOT NULL",
  cloud: "json_extract(data, '$.cloud') IS NOT NULL",
  copying: "status = 'waiting'",
  not_saved: "status = 'not_saved'",
  removed: "status = 'removed'",
};

/**
 * A clip whose files may go when it is older than the customer keeps clips. Never one in an
 * incident, and never one whose date makes no sense: Ring keeps recordings for 180 days, so
 * we cannot have heard of a clip much later than that, or before it happened.
 */
const OLD_CLIP = `c.status = 'saved'
  AND c.event_time BETWEEN json_extract(c.data, '$.createdAt') - ${200 * DAY_MS}
    AND json_extract(c.data, '$.createdAt') + ${DAY_MS}
  AND NOT EXISTS (SELECT 1 FROM incident_clips i WHERE i.clip_id = c.id)`;

/**
 * We know the name and the fingerprint of every file, so we can tell if one was changed. A
 * clip that is still being worked on waits.
 */
const KNOWN_IN_DRIVE = `c.next_attempt_at IS NULL
  AND json_array_length(c.data, '$.saved.fileIds') > 0
  AND json_array_length(c.data, '$.saved.fileIds') = json_array_length(c.data, '$.saved.files')`;

/** The files in Everkeep cloud are ours alone, so nobody can have changed them. */
const IN_CLOUD = `c.next_attempt_at IS NULL AND json_type(c.data, '$.cloud') IS NOT NULL`;

const NO_LONGER_CONNECTED = 'l.companion_id NOT IN (SELECT id FROM companions)';

/** Every email is on until the customer says otherwise. */
function readAlertPrefs(db: DatabaseSync, userId: string): AlertPreferences {
  const row = db.prepare('SELECT * FROM alert_prefs WHERE user_id = ?').get(userId);
  return {
    savingStopped: row?.saving_stopped !== 0,
    cameraOffline: row?.camera_offline !== 0,
    offlineEvery: row?.offline_every === 'week' ? 'week' : 'day',
    monthlyDigest: row?.monthly_digest !== 0,
  };
}

/** An account deletion, for repeating it after a restore. See ops/deletionRecords.ts. */
export interface DeletionRecord {
  /** From `createDeletionMark`: recognises the Ring account without naming it. */
  mark: string;
  /** Our clock. */
  at: number;
  source: 'customer' | 'ring';
  /** Ring's clock, when Ring said when the customer removed Everkeep. */
  removedAt?: number;
}

function unsentDeletions(db: DatabaseSync): DeletionRecord[] {
  return db
    .prepare('SELECT * FROM unsent_deletions ORDER BY at')
    .all()
    .map((row) => ({
      mark: String(row.mark),
      at: Number(row.at),
      source: row.source === 'ring' ? 'ring' : 'customer',
      ...(row.removed_at === null ? {} : { removedAt: Number(row.removed_at) }),
    }));
}

/** From a database that no server uses, whatever its version. Throws if it has none. */
export function readUnsentDeletions(path: string): DeletionRecord[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return unsentDeletions(db);
  } finally {
    db.close();
  }
}

export interface SqliteOptions {
  /** Makes the marks. Without it deletions are not recorded for a restore. */
  deletionMark?: (accountId: string) => string;
}

export interface SqliteStores extends Stores {
  unsentDeletions(): DeletionRecord[];
  /** The record is safe elsewhere. */
  deletionSent(record: DeletionRecord): void;
  /**
   * Erases again what a restored backup brought back. A link made after the deletion
   * stays. `unsent` are the records that still have to be stored elsewhere. Returns
   * how many accounts were erased. Safe to repeat.
   */
  repeatDeletions(records: DeletionRecord[], unsent?: DeletionRecord[]): number;
  /** Throws if the stored tokens were encrypted with a different key. */
  checkKey(cipher: TokenCipher): void;
  /**
   * Clears the write log, so deleted data does not linger on disk. Never waits: while
   * a backup is reading the database, it tries again by itself until the log is clear.
   */
  checkpoint(): void;
  /** Deletes what has served its purpose. The customer's archive is not touched. */
  prune(now: number): void;
  /** Throws if the database cannot be read. */
  ping(): void;
  close(): void;
}

function migrate(db: DatabaseSync): void {
  const current = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (current > MIGRATIONS.length) {
    throw new Error('The database was written by a newer version of Everkeep');
  }
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec(
      `BEGIN IMMEDIATE; ${MIGRATIONS[version]}; PRAGMA user_version = ${version + 1}; COMMIT;`,
    );
  }
}

/** `path` is a file, or ":memory:" for tests and local development. */
export function openSqliteStores(
  path: string,
  { deletionMark }: SqliteOptions = {},
): SqliteStores {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600); // the -wal and -shm files copy this
  db.exec(`
    PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL; -- Ring rotates refresh tokens: a lost write unlinks a customer
    PRAGMA secure_delete = ON; -- overwrite deleted customer data
  `);
  migrate(db);

  const run = (sql: string, ...values: SQLInputValue[]) =>
    Number(db.prepare(sql).run(...values).changes);

  function one<T>(sql: string, ...values: SQLInputValue[]): T | undefined {
    const row = db.prepare(sql).get(...values);
    return row && (JSON.parse(String(row.data)) as T);
  }

  function many<T>(sql: string, ...values: SQLInputValue[]): T[] {
    return db
      .prepare(sql)
      .all(...values)
      .map((row) => JSON.parse(String(row.data)) as T);
  }

  /** All of it happens, or none of it. */
  function atomically<T>(work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Once no copy is left, wherever it was. */
  function noteRemoved(clipId: string, removed: RemovedClip): void {
    run(
      `UPDATE clips SET next_attempt_at = NULL, data = json_remove(
         json_set(data, '$.status', 'removed', '$.removed', json(?)), '$.nextAttemptAt')
       WHERE id = ? AND status = 'saved' AND json_extract(data, '$.saved') IS NULL
         AND json_extract(data, '$.cloud') IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM local_copies l WHERE l.clip_id = clips.id AND l.status = 'saved')`,
      JSON.stringify(removed),
      clipId,
    );
  }

  /** The tables that are just one JSON record per Ring account. */
  function byAccount<T extends { accountId: string }>(table: 'billing' | 'drive') {
    return {
      async get(accountId: string) {
        return one<T>(`SELECT data FROM ${table} WHERE account_id = ?`, accountId);
      },
      async put(record: T) {
        return (
          run(
            `INSERT INTO ${table} (account_id, data) SELECT ?, ? WHERE ${STILL_LINKED}
             ON CONFLICT (account_id) DO UPDATE SET data = excluded.data`,
            record.accountId,
            JSON.stringify(record),
            record.accountId,
          ) === 1
        );
      },
    };
  }

  /** The clips stay on the list as removed, unless there is another copy. */
  function forgetCloudFiles(accountId: string, folder: string, removed: RemovedClip): void {
    run(
      `DELETE FROM manual_clips WHERE account_id = ?
         AND substr(json_extract(data, '$.cloudFileId'), 1, ${folder.length}) = ?`,
      accountId,
      folder,
    );
    const clips = db
      .prepare(
        `UPDATE clips SET data = json_remove(data, '$.cloud') WHERE account_id = ?
           AND substr(json_extract(data, '$.cloud.fileIds[0]'), 1, ${folder.length}) = ?
         RETURNING id`,
      )
      .all(accountId, folder);
    for (const { id } of clips) noteRemoved(String(id), removed);
  }

  const lastCloudDeletion = () =>
    Number(db.prepare('SELECT coalesce(max(id), 0) AS id FROM cloud_deletions').get()!.id);

  /**
   * Names what the triggers noted since `after`, in the same transaction. Undefined if that
   * was nothing.
   */
  function giveReceipt(after: number, reason: CloudDeletionReason): string | undefined {
    const receipt = randomUUID();
    const count = run(
      'UPDATE cloud_deletions SET receipt = ?, reason = ? WHERE id > ?',
      receipt,
      reason,
      after,
    );
    return count > 0 ? receipt : undefined;
  }

  function deletingFromCloud(reason: CloudDeletionReason, work: () => void): string | undefined {
    return atomically(() => {
      const last = lastCloudDeletion();
      work();
      return giveReceipt(last, reason);
    });
  }

  // Read from the schema, so erasing cannot miss a table that is added later.
  const accountTables = db
    .prepare(
      `SELECT t.name FROM sqlite_master t JOIN pragma_table_info(t.name) c
       WHERE t.type = 'table' AND c.name = 'account_id'`,
    )
    .all()
    .map((row) => String(row.name));

  const userTables = db
    .prepare(
      `SELECT t.name FROM sqlite_master t JOIN pragma_table_info(t.name) c
       WHERE t.type = 'table' AND c.name = 'user_id' AND t.name <> 'connections'`,
    )
    .all()
    .map((row) => String(row.name));

  const deleteUnlinkedUser = (id: string) => {
    const stillHasLink =
      db.prepare('SELECT 1 FROM connections WHERE user_id = ? LIMIT 1').get(id) !== undefined;
    if (stillHasLink) return 0;
    for (const table of userTables) {
      run(`DELETE FROM ${table} WHERE user_id = ?`, id);
    }
    return run('DELETE FROM users WHERE id = ?', id);
  };

  /** What was erased while each piece of work ran, up to which moment. */
  const watches = new Set<Map<string, number>>();
  const tellWatches = (key: string, upTo: number) => {
    for (const watch of watches) watch.set(key, Math.max(upTo, watch.get(key) ?? 0));
  };

  const recordDeletion = (at: number, source: 'customer' | 'ring') =>
    run('INSERT INTO deletions (deleted_at, source) VALUES (?, ?)', at, source);

  const keepUnsent = ({ mark, at, source, removedAt }: DeletionRecord) =>
    run(
      'INSERT OR IGNORE INTO unsent_deletions (mark, at, source, removed_at) VALUES (?, ?, ?, ?)',
      mark,
      at,
      source,
      removedAt ?? null,
    );

  /** In the transaction that erases, so a crash cannot lose it. */
  const recordForRestore = (accountId: string, deletion: Omit<DeletionRecord, 'mark'>) => {
    if (deletionMark) keepUnsent({ mark: deletionMark(accountId), ...deletion });
  };

  /** Every Ring account that any row belongs to. */
  const knownAccounts = () =>
    db
      .prepare(
        [
          ...accountTables.map((table) => `SELECT account_id FROM ${table}`),
          "SELECT json_extract(job, '$.accountId') FROM inbox WHERE job IS NOT NULL",
        ].join(' UNION '),
      )
      .all()
      .flatMap((row) => (row.account_id === null ? [] : [String(row.account_id)]));

  /** Only inside a transaction. True if it was still there. */
  function repeatDeletion(accountId: string, { at, source, removedAt }: DeletionRecord): boolean {
    const link = one<RingConnection>('SELECT data FROM connections WHERE account_id = ?', accountId);
    if (link && link.linkedAt > at) return false; // a new link: the backup knows the deletion
    const recorded =
      db.prepare('SELECT 1 FROM deletions WHERE deleted_at = ? AND source = ?').get(at, source) !==
      undefined;
    // Ring's message came after a new link, which stayed. What is there now is that link's.
    if (recorded && link && removedAt !== undefined && link.confirmedAt > removedAt) return false;
    const { rows } = eraseAccount(accountId, removedAt ?? Number.MAX_SAFE_INTEGER);
    if (rows > 0 && !recorded) recordDeletion(at, source);
    return rows > 0;
  }

  const retireInboxBefore = (
    accountId: string,
    confirmedAt: number,
    keepFrom: number,
    keepRemovals = false,
  ) =>
    run(
      `UPDATE inbox SET due_at = NULL, job = NULL
       WHERE job IS NOT NULL AND json_extract(job, '$.accountId') = ?
         ${keepRemovals ? "AND coalesce(json_extract(job, '$.type'), '') != 'app_integration_removed'" : ''}
         AND CASE WHEN json_type(job, '$.timestamp') IN ('integer','real')
           THEN json_extract(job, '$.timestamp') < ? ELSE received_at < ? END`,
      accountId,
      confirmedAt,
      keepFrom,
    );

  /** Only inside a transaction. Returns how much went. */
  function eraseAccount(accountId: string, upTo: number): Erased & { rows: number } {
    const connection = one<RingConnection>(
      'SELECT data FROM connections WHERE account_id = ?',
      accountId,
    );
    const drive = one<DriveConnection>('SELECT data FROM drive WHERE account_id = ?', accountId);
    // The customer has linked again since: only what came before that link goes.
    const kept = connection && connection.confirmedAt > upTo ? connection : undefined;

    run(
      `DELETE FROM pending_links WHERE account_id = ? AND json_extract(data, '$.grantedAt') <= ?`,
      accountId,
      upTo,
    );
    let rows = 0;
    // The folder first: then its files need not be deleted one by one.
    const cloud = one<CloudPlace>('SELECT data FROM cloud WHERE account_id = ?', accountId);
    if (cloud && !(kept && cloud.connectedAt >= kept.linkedAt)) {
      rows += run('DELETE FROM cloud WHERE account_id = ?', accountId);
      if (kept) forgetCloudFiles(accountId, cloud.folder, { at: upTo });
    }
    for (const table of accountTables) {
      if (table === 'pending_links') continue;
      if (!kept) {
        rows += run(`DELETE FROM ${table} WHERE account_id = ?`, accountId);
      } else if (table !== 'connections') {
        rows += run(
          `DELETE FROM ${table}
           WHERE account_id = ?1 AND ?2 + ?3 AND NOT (${OF_THIS_LINK[table] ?? '0'})`,
          accountId,
          kept.linkedAt,
          kept.confirmedAt,
        );
      }
    }
    if (!kept) {
      // The ids stay, so a webhook Ring sends again is still recognised.
      run(
        `UPDATE inbox SET due_at = NULL, job = NULL
         WHERE job IS NOT NULL AND json_extract(job, '$.accountId') = ?`,
        accountId,
      );
      if (connection) {
        deleteUnlinkedUser(connection.userId);
        run('DELETE FROM auth_challenges WHERE user_id = ?', connection.userId);
        run('UPDATE users SET generation = ? WHERE id = ?', randomUUID(), connection.userId);
      }
    } else {
      // Prefer Ring time. Only use receipt time for older, undated jobs.
      retireInboxBefore(accountId, kept.confirmedAt, kept.linkedAt);
    }
    const driveKept = kept && drive && drive.connectedAt >= kept.linkedAt;
    return { rows, drive: driveKept ? undefined : drive };
  }

  let checkpointRetry: NodeJS.Timeout | undefined;

  function checkpoint(): void {
    clearTimeout(checkpointRetry);
    checkpointRetry = undefined;
    // Waiting for a reader blocks this whole process, for longer than Ring waits for a
    // webhook answer.
    db.exec('PRAGMA busy_timeout = 0');
    let busy: boolean;
    try {
      busy = Number(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy) !== 0;
    } finally {
      db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    }
    if (!busy) return;
    checkpointRetry = setTimeout(() => {
      try {
        checkpoint();
      } catch {
        // The next regular one reports it.
      }
    }, CHECKPOINT_RETRY_MS).unref();
  }

  const forgetChallenges = (now: number) =>
    run(
      'DELETE FROM auth_challenges WHERE expires_at <= ? AND created_at < ?',
      now,
      now - CHALLENGE_MEMORY_MS,
    );
  const forgetPairings = (now: number) => run('DELETE FROM pairings WHERE expires_at <= ?', now);
  const forgetWebhooks = (now: number) =>
    run('DELETE FROM inbox WHERE due_at IS NULL AND received_at < ?', now - INBOX_MEMORY_MS);

  function user(where: 'id' | 'email', value: string): User | undefined {
    const row = db.prepare(`SELECT * FROM users WHERE ${where} = ?`).get(value);
    if (!row) return undefined;
    return {
      id: String(row.id),
      email: String(row.email),
      createdAt: Number(row.created_at),
      ...(row.time_zone === null ? {} : { timeZone: String(row.time_zone) }),
      tourSeen: Number(row.tour_seen) === 1,
      saveSound: Number(row.save_sound) === 1,
      keepMonths: KEEP_MONTHS.find((months) => months === row.keep_months),
    };
  }

  return {
    async link(pending, email, at, confirmedAt) {
      const { accountId, hardwareId, sealedTokens } = pending;
      const normalized = email.trim().toLowerCase();
      return atomically(() => {
        const claimed = run(
          `DELETE FROM pending_links
           WHERE account_id = ? AND json_extract(data, '$.sealedTokens') = ?`,
          accountId,
          sealedTokens,
        );
        if (!claimed) return undefined;
        run(
          `INSERT INTO users (id, email, created_at, generation, save_sound) VALUES (?, ?, ?, ?, 1)
           ON CONFLICT (email) DO NOTHING`,
          randomUUID(),
          normalized,
          at,
          randomUUID(),
        );
        const customer = user('email', normalized)!;
        const existing = one<RingConnection>(
          'SELECT data FROM connections WHERE account_id = ?',
          accountId,
        );
        // A replacement login invalidates every browser holding the old grant
        // and retires old queued retries, even when Ring delivers the removal late.
        if (existing) {
          run('DELETE FROM auth_challenges WHERE user_id = ?', customer.id);
          run('UPDATE users SET generation = ? WHERE id = ?', randomUUID(), customer.id);
          if (existing.userId !== customer.id) {
            run('DELETE FROM auth_challenges WHERE user_id = ?', existing.userId);
            run('UPDATE users SET generation = ? WHERE id = ?', randomUUID(), existing.userId);
          }
          retireInboxBefore(accountId, confirmedAt, at, true);
        }
        const connection: RingConnection = {
          accountId,
          userId: customer.id,
          sealedTokens,
          hardwareId,
          status: 'active',
          linkedAt: at,
          confirmedAt,
          refreshedAt: pending.createdAt,
          // Never a number used before, even if the account was deleted in between:
          // a refresh that started back then must not overwrite these tokens.
          version: Math.max((existing?.version ?? 0) + 1, at),
        };
        run(
          `INSERT INTO connections (account_id, user_id, version, data) VALUES (?, ?, ?, ?)
           ON CONFLICT (account_id) DO UPDATE SET
             user_id = excluded.user_id, version = excluded.version, data = excluded.data`,
          accountId,
          connection.userId,
          connection.version,
          JSON.stringify(connection),
        );
        // The email at Ring can change. Do not keep the old one.
        if (existing && existing.userId !== customer.id) deleteUnlinkedUser(existing.userId);
        return customer;
      });
    },

    async erase(accountId, at, removedAt = Number.MAX_SAFE_INTEGER) {
      const { drive } = atomically(() => {
        const last = lastCloudDeletion();
        const erased = eraseAccount(accountId, removedAt);
        giveReceipt(last, 'ring_removed');
        if (erased.rows > 0) {
          recordDeletion(at, 'ring');
          recordForRestore(accountId, {
            at,
            source: 'ring',
            ...(removedAt < Number.MAX_SAFE_INTEGER && { removedAt }),
          });
        }
        return erased;
      });
      tellWatches(accountId, removedAt);
      checkpoint();
      return { drive };
    },

    async eraseCustomer(userId, at) {
      const everything = Number.MAX_SAFE_INTEGER;
      const email = user('id', userId)?.email;
      let receipt: string | undefined;
      const erased = atomically(() => {
        const last = lastCloudDeletion();
        const accounts = many<RingConnection>(
          'SELECT data FROM connections WHERE user_id = ?',
          userId,
        ).map(({ accountId }) => {
          const { drive } = eraseAccount(accountId, everything);
          recordForRestore(accountId, { at, source: 'customer' });
          return [accountId, { drive }] as const;
        });
        deleteUnlinkedUser(userId);
        if (email) recordDeletion(at, 'customer');
        receipt = giveReceipt(last, 'account_deleted');
        return new Map<string, Erased>(accounts);
      });
      if (receipt) for (const account of erased.values()) account.receipt = receipt;
      for (const accountId of erased.keys()) tellWatches(accountId, everything);
      if (email) tellWatches(email, everything);
      checkpoint();
      return erased;
    },

    async watchErasures(work) {
      const seen = new Map<string, number>();
      watches.add(seen);
      try {
        return await work({
          erased(key, grantedAt = 0) {
            const upTo = seen.get(key);
            return upTo !== undefined && grantedAt <= upTo;
          },
        });
      } finally {
        watches.delete(seen);
      }
    },

    billing: byAccount<BillingRecord>('billing'),
    drive: {
      ...byAccount<DriveConnection>('drive'),
      async replace(connection, previous) {
        return (
          run(
            `UPDATE drive SET data = ?
             WHERE account_id = ? AND json_extract(data, '$.sealedTokens') = ?`,
            JSON.stringify(connection),
            connection.accountId,
            previous.sealedTokens,
          ) === 1
        );
      },
      async remove(accountId) {
        return one<DriveConnection>(
          'DELETE FROM drive WHERE account_id = ? RETURNING data',
          accountId,
        );
      },
    },

    users: {
      generation(id) {
        const row = db.prepare('SELECT generation FROM users WHERE id = ?').get(id);
        return row && String(row.generation ?? id);
      },
      async findById(id) {
        return user('id', id);
      },
      async findByEmail(email) {
        return user('email', email.trim().toLowerCase());
      },
      async setTimeZone(id, timeZone) {
        run('UPDATE users SET time_zone = ? WHERE id = ?', timeZone, id);
      },
      async setTourSeen(id) {
        run('UPDATE users SET tour_seen = 1 WHERE id = ?', id);
      },
      async setSaveSound(id, on) {
        run('UPDATE users SET save_sound = ? WHERE id = ?', on ? 1 : 0, id);
      },
      async setKeepMonths(id, months) {
        run('UPDATE users SET keep_months = ? WHERE id = ?', months ?? null, id);
      },
    },

    authChallenges: {
      async create(challenge, now) {
        const normalized = challenge.email.trim().toLowerCase();
        return atomically(() => {
          // Keep recent rate-limit history for 2 hours, purge older expired rows.
          forgetChallenges(now);
          const linked =
            db
              .prepare(
                `SELECT 1 FROM users u
                 WHERE u.id = ? AND EXISTS (SELECT 1 FROM connections c WHERE c.user_id = u.id)`,
              )
              .get(challenge.userId) !== undefined;
          if (!linked) return false;
          // Invalidate earlier unused codes/links for this customer.
          run(
            'UPDATE auth_challenges SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
            now,
            challenge.userId,
          );
          return (
            run(
              `INSERT INTO auth_challenges
               (id, user_id, email, code_hash, magic_hash, created_at, expires_at, attempts, used_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL)`,
              challenge.id,
              challenge.userId,
              normalized,
              challenge.codeHash,
              challenge.magicHash,
              challenge.createdAt,
              challenge.expiresAt,
            ) === 1
          );
        });
      },
      async recentStats(email, since) {
        const normalized = email.trim().toLowerCase();
        const row = db
          .prepare(
            `SELECT count(*) AS total, max(created_at) AS latest
             FROM auth_challenges WHERE email = ? AND created_at >= ?`,
          )
          .get(normalized, since);
        return {
          count: Number(row?.total ?? 0),
          ...(row?.latest === null || row?.latest === undefined
            ? {}
            : { latestAt: Number(row.latest) }),
        };
      },
      async latestActiveByEmail(email, now) {
        const normalized = email.trim().toLowerCase();
        const row = db
          .prepare(
            `SELECT * FROM auth_challenges
             WHERE email = ? AND used_at IS NULL AND expires_at > ?
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(normalized, now);
        if (!row) return undefined;
        return {
          id: String(row.id),
          userId: String(row.user_id),
          email: String(row.email),
          codeHash: String(row.code_hash),
          magicHash: String(row.magic_hash),
          createdAt: Number(row.created_at),
          expiresAt: Number(row.expires_at),
          attempts: Number(row.attempts),
        };
      },
      async findActiveByMagicHash(magicHash, now) {
        const row = db
          .prepare(
            `SELECT * FROM auth_challenges
             WHERE magic_hash = ? AND used_at IS NULL AND expires_at > ?`,
          )
          .get(magicHash, now);
        if (!row) return undefined;
        return {
          id: String(row.id),
          userId: String(row.user_id),
          email: String(row.email),
          codeHash: String(row.code_hash),
          magicHash: String(row.magic_hash),
          createdAt: Number(row.created_at),
          expiresAt: Number(row.expires_at),
          attempts: Number(row.attempts),
        };
      },
      async consume(id, now, maxAttempts) {
        return (
          run(
            `UPDATE auth_challenges SET used_at = ?
             WHERE id = ? AND used_at IS NULL AND expires_at > ? AND attempts < ?`,
            now,
            id,
            now,
            maxAttempts,
          ) === 1
        );
      },
      async recordFailure(id, now, maxAttempts) {
        return atomically(() => {
          run(
            `UPDATE auth_challenges
             SET attempts = attempts + 1,
                 used_at = CASE WHEN attempts + 1 >= ? THEN ? ELSE used_at END
             WHERE id = ? AND used_at IS NULL`,
            maxAttempts,
            now,
            id,
          );
          const row = db.prepare('SELECT attempts FROM auth_challenges WHERE id = ?').get(id);
          return Number(row?.attempts ?? maxAttempts);
        });
      },
    },

    alerts: {
      async getPrefs(userId) {
        return readAlertPrefs(db, userId);
      },
      async setPrefs(userId, patch, at) {
        return atomically(() => {
          const exists = db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId) !== undefined;
          if (!exists) return false;
          const next: AlertPreferences = { ...readAlertPrefs(db, userId), ...patch };
          run(
            `INSERT INTO alert_prefs (user_id, saving_stopped, camera_offline, offline_every, monthly_digest, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (user_id) DO UPDATE SET
               saving_stopped = excluded.saving_stopped,
               camera_offline = excluded.camera_offline,
               offline_every = excluded.offline_every,
               monthly_digest = excluded.monthly_digest,
               updated_at = excluded.updated_at`,
            userId,
            next.savingStopped ? 1 : 0,
            next.cameraOffline ? 1 : 0,
            next.offlineEvery,
            next.monthlyDigest ? 1 : 0,
            at,
          );
          return true;
        });
      },
      async hasDelivered(accountId, kind, dedupeKey) {
        return (
          db
            .prepare(
              'SELECT 1 FROM alert_deliveries WHERE account_id = ? AND kind = ? AND dedupe_key = ?',
            )
            .get(accountId, kind, dedupeKey) !== undefined
        );
      },
      async latestDelivery(accountId, kind) {
        const row = db
          .prepare(
            `SELECT * FROM alert_deliveries
             WHERE account_id = ? AND kind = ?
             ORDER BY sent_at DESC LIMIT 1`,
          )
          .get(accountId, kind);
        if (!row) return undefined;
        return {
          accountId: String(row.account_id),
          kind: String(row.kind) as AlertDelivery['kind'],
          dedupeKey: String(row.dedupe_key),
          sentAt: Number(row.sent_at),
          data: JSON.parse(String(row.data)) as Record<string, unknown>,
        };
      },
      async listDeliveries(accountId, kind) {
        return db
          .prepare(
            `SELECT * FROM alert_deliveries
             WHERE account_id = ? AND kind = ?
             ORDER BY sent_at DESC`,
          )
          .all(accountId, kind)
          .map((row) => ({
            accountId: String(row.account_id),
            kind: String(row.kind) as AlertDelivery['kind'],
            dedupeKey: String(row.dedupe_key),
            sentAt: Number(row.sent_at),
            data: JSON.parse(String(row.data)) as Record<string, unknown>,
          }));
      },
      async recordDelivery(delivery) {
        return (
          run(
            `INSERT INTO alert_deliveries (account_id, kind, dedupe_key, sent_at, data)
             SELECT ?, ?, ?, ?, ? WHERE ${STILL_LINKED}
             ON CONFLICT (account_id, kind, dedupe_key) DO NOTHING`,
            delivery.accountId,
            delivery.kind,
            delivery.dedupeKey,
            delivery.sentAt,
            JSON.stringify(delivery.data ?? {}),
            delivery.accountId,
          ) === 1
        );
      },
    },

    pendingLinks: {
      async put(link) {
        run(
          `INSERT INTO pending_links (account_id, data) VALUES (?, ?)
           ON CONFLICT (account_id) DO UPDATE SET data = excluded.data`,
          link.accountId,
          JSON.stringify(link),
        );
      },
      async list() {
        return many<PendingLink>('SELECT data FROM pending_links');
      },
      async lock(accountId, now, ttlMs) {
        return (
          run(
            `UPDATE pending_links SET data = json_set(data, '$.lockedUntil', ?)
             WHERE account_id = ? AND coalesce(json_extract(data, '$.lockedUntil'), 0) <= ?`,
            now + ttlMs,
            accountId,
            now,
          ) === 1
        );
      },
      async unlock(accountId) {
        run(
          `UPDATE pending_links SET data = json_remove(data, '$.lockedUntil') WHERE account_id = ?`,
          accountId,
        );
      },
      async markVerified(accountId) {
        run(
          `UPDATE pending_links SET data = json_set(data, '$.verified', json('true'))
           WHERE account_id = ?`,
          accountId,
        );
      },
      async setEmailProof(accountId, sealedTokens, proof) {
        return (
          run(
            `UPDATE pending_links SET data = json_set(data, '$.emailProof', json(?))
             WHERE account_id = ? AND json_extract(data, '$.sealedTokens') = ?`,
            JSON.stringify(proof),
            accountId,
            sealedTokens,
          ) === 1
        );
      },
      async delete(accountId) {
        run('DELETE FROM pending_links WHERE account_id = ?', accountId);
      },
    },

    connections: {
      async get(accountId) {
        return one<RingConnection>('SELECT data FROM connections WHERE account_id = ?', accountId);
      },
      async list() {
        return many<RingConnection>('SELECT data FROM connections');
      },
      async listByUser(userId) {
        return many<RingConnection>('SELECT data FROM connections WHERE user_id = ?', userId);
      },
      async replace(connection, expectedVersion) {
        return (
          run(
            `UPDATE connections SET user_id = ?, version = ?, data = ?
             WHERE account_id = ? AND version = ?`,
            connection.userId,
            connection.version,
            JSON.stringify(connection),
            connection.accountId,
            expectedVersion,
          ) === 1
        );
      },
    },

    cloud: {
      async get(accountId) {
        return one<CloudPlace>('SELECT data FROM cloud WHERE account_id = ?', accountId);
      },
      async list() {
        return many<CloudPlace>('SELECT data FROM cloud');
      },
      async connect(accountId, now) {
        const place: CloudPlace = {
          accountId,
          folder: `clips/${randomUUID()}/`,
          connectedAt: now,
          saving: true,
        };
        return (
          run(
            `INSERT INTO cloud (account_id, data) SELECT ?, ? WHERE ${STILL_LINKED}
             ON CONFLICT (account_id) DO UPDATE SET data = CASE
               WHEN json_extract(cloud.data, '$.saving') THEN cloud.data
               ELSE json_set(cloud.data, '$.saving', json('true'),
                 '$.connectedAt', json_extract(excluded.data, '$.connectedAt')) END`,
            accountId,
            JSON.stringify(place),
            accountId,
          ) === 1
        );
      },
      async stop(accountId) {
        run(
          "UPDATE cloud SET data = json_set(data, '$.saving', json('false')) WHERE account_id = ?",
          accountId,
        );
      },
      async note(accountId, facts) {
        // Null takes a fact away.
        run(
          'UPDATE cloud SET data = json_patch(data, ?) WHERE account_id = ?',
          JSON.stringify(facts),
          accountId,
        );
      },
      async remove(accountId, reason, removed) {
        return deletingFromCloud(reason, () => {
          const place = one<CloudPlace>(
            'DELETE FROM cloud WHERE account_id = ? RETURNING data',
            accountId,
          );
          if (place) forgetCloudFiles(accountId, place.folder, removed);
        });
      },
      async removeClip(clipId, removed) {
        return deletingFromCloud('clip_deleted', () => {
          run("UPDATE clips SET data = json_remove(data, '$.cloud') WHERE id = ?", clipId);
          noteRemoved(clipId, removed);
        });
      },
      async removeOld(accountId, { before, months, deviceIds, limit, now }) {
        let count = 0;
        deletingFromCloud('kept_long_enough', () => {
          const old = db
            .prepare(
              `SELECT c.id FROM clips c
               JOIN connections k ON k.account_id = c.account_id
               JOIN users u ON u.id = k.user_id
               WHERE c.account_id = ? AND c.event_time < ? AND u.keep_months = ?
                 AND json_extract(k.data, '$.status') = 'active' AND ${OLD_CLIP} AND ${IN_CLOUD}
                 AND c.device_id IN (SELECT value FROM json_each(?))
               ORDER BY c.event_time LIMIT ?`,
            )
            .all(accountId, before, months, JSON.stringify(deviceIds), limit);
          for (const id of old.map((row) => String(row.id))) {
            run("UPDATE clips SET data = json_remove(data, '$.cloud') WHERE id = ?", id);
            noteRemoved(id, { at: now, months });
          }
          count = old.length;
        });
        return count;
      },
      async beginUpload({ accountId, file, month, bytes, now }) {
        return (
          run(
            `INSERT INTO cloud_uploads (file, account_id, month, bytes, begun_at)
             SELECT ?1, ?2, ?3, ?4, ?5
             WHERE EXISTS (SELECT 1 FROM cloud WHERE account_id = ?2
                 AND json_extract(data, '$.folder') = substr(?1, 1, 43))
               AND NOT EXISTS (SELECT 1 FROM cloud_deletions WHERE target = ?1)
             ON CONFLICT (file) DO UPDATE SET bytes = excluded.bytes, begun_at = excluded.begun_at`,
            file,
            accountId,
            month,
            bytes,
            now,
          ) === 1
        );
      },
      async isStored(accountId, file) {
        return (
          one(
            `SELECT json(1) AS data FROM cloud_uploads WHERE file = ? AND account_id = ?`,
            file,
            accountId,
          ) !== undefined
        );
      },
      async usedBytes(accountId, month) {
        const row = db
          .prepare(
            `SELECT coalesce(sum(bytes), 0) AS bytes FROM cloud_usage
             WHERE account_id = ? AND month = ?`,
          )
          .get(accountId, month);
        return Number(row!.bytes);
      },

      async downloads(accountIds, after, limit) {
        const rows = db.prepare(`
          SELECT * FROM (
            SELECT id, event_time AS time, data, 0 AS manual FROM clips
              WHERE account_id IN (SELECT value FROM json_each(?1))
              AND json_type(data, '$.cloud') IS NOT NULL
            UNION ALL
            SELECT id, json_extract(data, '$.eventTime'), data, 1 FROM manual_clips
              WHERE account_id IN (SELECT value FROM json_each(?1))
              AND json_type(data, '$.cloudFileId') IS NOT NULL
          ) WHERE (time, id) < (?2, ?3) ORDER BY time DESC, id DESC LIMIT ?4`)
          .all(JSON.stringify(accountIds), after?.time ?? Number.MAX_SAFE_INTEGER, after?.id ?? '', limit);
        return rows.map((row) => ({
          id: String(row.id), time: Number(row.time),
          [row.manual ? 'manual' : 'clip']: JSON.parse(String(row.data)),
        }));
      },
      async holdsFiles(accountId) {
        return (
          one('SELECT json(1) AS data FROM cloud_uploads WHERE account_id = ? LIMIT 1', accountId) !==
          undefined
        );
      },

      async discard(file, now) {
        run('INSERT INTO cloud_deletions (target, requested_at) VALUES (?, ?)', file, now);
      },
      async dueDeletions(now, limit) {
        // If the process died between PUT and saving its record, reclaim the orphan.
        run(
          'INSERT INTO cloud_deletions (target, requested_at) SELECT file, ? FROM cloud_uploads WHERE in_use = 0 AND begun_at < ? LIMIT ?',
          now, now - 24 * 60 * 60_000, limit,
        );
        return db
          .prepare(
            `SELECT id, target, attempts, emptied_at FROM cloud_deletions
             WHERE done_at IS NULL AND due_at <= ? ORDER BY due_at, id LIMIT ?`,
          )
          .all(now, limit)
          .map((row) => ({
            id: Number(row.id),
            target: String(row.target),
            attempts: Number(row.attempts),
            ...(row.emptied_at === null ? {} : { emptiedAt: Number(row.emptied_at) }),
          }));
      },
      async deletionEmptied(id, { objects, uploads }, now, dueAt) {
        run(
          `UPDATE cloud_deletions SET objects = objects + ?, uploads = uploads + ?,
             emptied_at = ?, due_at = ?, attempts = 0 WHERE id = ?`,
          objects,
          uploads,
          now,
          dueAt,
          id,
        );
      },
      async deletionDone(id, now) {
        run('UPDATE cloud_deletions SET done_at = ?, target = NULL WHERE id = ?', now, id);
      },
      async deletionFailed(id, dueAt) {
        run(
          'UPDATE cloud_deletions SET due_at = ?, attempts = attempts + 1 WHERE id = ?',
          dueAt,
          id,
        );
      },
      async receipt(receipt) {
        const row = db
          .prepare(
            `SELECT min(reason) AS reason, min(requested_at) AS requested_at,
               iif(count(*) = count(done_at), max(done_at), NULL) AS done_at,
               sum(objects) AS objects
             FROM cloud_deletions WHERE receipt = ? HAVING count(*) > 0`,
          )
          .get(receipt);
        return (
          row && {
            reason: String(row.reason) as CloudDeletionReason,
            requestedAt: Number(row.requested_at),
            ...(row.done_at === null ? {} : { doneAt: Number(row.done_at) }),
            objects: Number(row.objects),
          }
        );
      },
      async unknownFolders(folders) {
        return db
          .prepare(
            `SELECT value FROM json_each(?) WHERE NOT EXISTS (
               SELECT 1 FROM cloud WHERE json_extract(data, '$.folder') = value)
             AND NOT EXISTS (SELECT 1 FROM cloud_deletions WHERE target = value)`,
          )
          .all(JSON.stringify(folders))
          .map((row) => String(row.value));
      },
    },
    clips: {
      async get(id) {
        return one<ClipRecord>('SELECT data FROM clips WHERE id = ?', id);
      },
      async add(record) {
        run(
          `INSERT INTO clips (id, account_id, event_id, event_time, next_attempt_at, data)
           SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
             SELECT 1 FROM connections
             WHERE account_id = ? AND json_extract(data, '$.confirmedAt') <= ?)
           ON CONFLICT (id) DO NOTHING`,
          record.id,
          record.accountId,
          record.eventId ?? null,
          record.eventTime,
          record.nextAttemptAt ?? null,
          JSON.stringify(record),
          record.accountId,
          record.eventTime,
        );
      },
      async update(record) {
        run(
          'UPDATE clips SET event_id = ?, next_attempt_at = ?, data = ? WHERE id = ?',
          record.eventId ?? null,
          record.nextAttemptAt ?? null,
          JSON.stringify(record),
          record.id,
        );
      },
      async delete(id) {
        atomically(() => {
          run('DELETE FROM incident_clips WHERE clip_id = ?', id);
          run('DELETE FROM clips WHERE id = ?', id);
          run('DELETE FROM local_copies WHERE clip_id = ?', id);
          run('DELETE FROM removals WHERE clip_id = ?', id);
        });
      },
      async countOld(accountId, { before, drive, cloud = false }) {
        return db
          .prepare(
            `SELECT c.device_id, max(json_extract(c.data, '$.locationId')) AS location_id,
               count(*) AS clips
             FROM clips c
             WHERE c.account_id = ?1 AND c.event_time < ?2 AND ${OLD_CLIP}
               AND ((?3 AND ${KNOWN_IN_DRIVE}) OR (?4 AND ${IN_CLOUD}) OR EXISTS (
                 SELECT 1 FROM local_copies l JOIN companions p ON p.account_id = c.account_id
                 WHERE l.clip_id = c.id AND l.status = 'saved'
                   AND json_extract(p.data, '$.canRemove')
                   AND (l.companion_id = p.id OR ${NO_LONGER_CONNECTED})))
             GROUP BY c.device_id`,
          )
          .all(accountId, before, drive ? 1 : 0, cloud ? 1 : 0)
          .map((row) => ({
            deviceId: String(row.device_id),
            ...(row.location_id === null ? {} : { locationId: String(row.location_id) }),
            clips: Number(row.clips),
          }));
      },
      async listOldInDrive(accountId, { before, keptBefore, limit, deviceIds }) {
        return many<ClipRecord>(
          `SELECT c.data FROM clips c
           WHERE c.account_id = ? AND c.event_time < ? AND ${OLD_CLIP} AND ${KNOWN_IN_DRIVE}
             AND coalesce(json_extract(c.data, '$.driveKeptAt'), 0) < ?
             AND c.device_id IN (SELECT value FROM json_each(?))
           ORDER BY c.event_time LIMIT ?`,
          accountId,
          before,
          keptBefore,
          JSON.stringify(deviceIds),
          limit,
        );
      },
      async claimRemoval({ clipId, accountId, place, months, before, now, until }) {
        // One step with the check of the customer's choice and of the incidents.
        return (
          run(
            `INSERT INTO removals (clip_id, place, account_id, until)
             SELECT c.id, ?1, c.account_id, ?2 FROM clips c
             JOIN connections k ON k.account_id = c.account_id
             JOIN users u ON u.id = k.user_id
             WHERE c.id = ?3 AND c.account_id = ?4 AND c.event_time < ?5 AND u.keep_months = ?6
               AND json_extract(k.data, '$.status') = 'active' AND ?2 > ?7 AND ${OLD_CLIP}
               AND (?1 <> 'drive' OR (${KNOWN_IN_DRIVE}))
             ON CONFLICT (clip_id, place) DO UPDATE SET until = excluded.until`,
            place,
            until,
            clipId,
            accountId,
            before,
            months,
            now,
          ) === 1
        );
      },
      async releaseRemoval(clipId, place) {
        run('DELETE FROM removals WHERE clip_id = ? AND place = ?', clipId, place);
      },
      async brokenRemovals(accountId, now) {
        return many<ClipRecord>(
          `SELECT c.data FROM removals r JOIN clips c ON c.id = r.clip_id
           WHERE r.account_id = ? AND r.place = 'drive' AND r.until <= ?`,
          accountId,
          now,
        );
      },
      async removedFromDrive(clipId, fileId, removed) {
        atomically(() => {
          const clip = one<ClipRecord>('SELECT data FROM clips WHERE id = ?', clipId);
          if (!clip?.saved) return;
          const { fileIds, files, ...rest } = clip.saved;
          const left = fileIds.filter((id) => id !== fileId);
          clip.saved = { ...rest, fileIds: left, files: files?.filter(({ id }) => id !== fileId) };
          if (left.length === 0) delete clip.saved;
          run('UPDATE clips SET data = ? WHERE id = ?', JSON.stringify(clip), clipId);
          noteRemoved(clipId, removed);
        });
      },
      async keptInDrive(clipId, at) {
        run("UPDATE clips SET data = json_set(data, '$.driveKeptAt', ?) WHERE id = ?", at, clipId);
      },
      async cancel(id, reason) {
        // In one step: the worker can save the clip between a read and a write here.
        return (
          run(
            `UPDATE clips SET next_attempt_at = NULL, data = json_remove(
               iif(status IN ('saved', 'removed'), data,
                 json_set(data, '$.status', 'not_saved', '$.reason', ?2)),
               '$.nextAttemptAt')
             WHERE id = ?1 AND next_attempt_at IS NOT NULL`,
            id,
            reason,
          ) === 1
        );
      },
      async retryAfterPayment(accountId, deviceIds, since, now) {
        // A single conditional update leaves duplicates, saved copies and other failures alone.
        run(
          `UPDATE clips SET next_attempt_at = ?1, data = json_remove(
             json_set(data, '$.status', 'waiting', '$.nextAttemptAt', ?1, '$.attempts', 0),
             '$.reason')
           WHERE account_id = ?2 AND event_time BETWEEN ?3 AND ?1
             AND device_id IN (SELECT value FROM json_each(?4))
             AND status = 'not_saved' AND next_attempt_at IS NULL AND event_id IS NULL
             AND json_extract(data, '$.reason') = 'not_subscribed'`,
          now,
          accountId,
          since,
          JSON.stringify(deviceIds),
        );
      },
      async saveByHand(id, since, now) {
        return (
          run(
            `UPDATE clips SET next_attempt_at = ?1, data = json_remove(
               json_set(data, '$.status', 'waiting', '$.nextAttemptAt', ?1, '$.attempts', 0,
                 '$.lookedAgainAt', ?1, '$.byHand', json('true')),
               '$.reason')
             WHERE id = ?2 AND event_time >= ?3 AND status = 'not_saved'
               AND next_attempt_at IS NULL
               AND json_extract(data, '$.reason') = 'month_used'`,
            now,
            id,
            since,
          ) === 1
        );
      },
      // Both name the small index of scheduled clips. Left to choose, SQLite can go through
      // the whole archive for the account order, which takes seconds.
      async listDue(now, limit = 100) {
        return many<ClipRecord>(
          `SELECT c.data FROM (
             SELECT id, event_time,
               row_number() OVER (
                 PARTITION BY account_id ORDER BY event_time < ?, event_time) AS turn
             FROM clips INDEXED BY clips_due WHERE next_attempt_at <= ?
             ORDER BY turn, event_time LIMIT ?) due
           JOIN clips c ON c.id = due.id ORDER BY due.turn, due.event_time`,
          now - RECENT_MS,
          now,
          limit,
        );
      },
      async listScheduled(accountId) {
        return many<ClipRecord>(
          `SELECT data FROM clips INDEXED BY clips_due
           WHERE account_id = ? AND next_attempt_at IS NOT NULL`,
          accountId,
        );
      },
      async listByAccount(accountId, { from, before, limit = -1 } = {}) {
        return many<ClipRecord>(
          `SELECT data FROM clips WHERE account_id = ? AND event_time >= ? AND event_time < ?
           ORDER BY event_time DESC LIMIT ?`,
          accountId,
          from ?? 0,
          before ?? Number.MAX_SAFE_INTEGER,
          limit,
        );
      },
      async firstSaved(accountId) {
        return one<ClipRecord>(
          `SELECT data FROM clips WHERE account_id = ? AND status = 'saved'
           ORDER BY event_time LIMIT 1`,
          accountId,
        );
      },
      async waitingForSpace(accountId, since) {
        return (
          db
            .prepare(
              `SELECT 1 FROM clips WHERE account_id = ? AND event_time >= ?
                 AND json_extract(data, '$.status') = 'waiting'
                 AND json_extract(data, '$.reason') = 'storage_full' LIMIT 1`,
            )
            .get(accountId, since) !== undefined
        );
      },
      async firstInDrive(accountId) {
        return one<ClipRecord>(
          `SELECT data FROM clips WHERE account_id = ? AND status = 'saved'
             AND json_extract(data, '$.saved') IS NOT NULL
           ORDER BY event_time LIMIT 1`,
          accountId,
        );
      },
      async lastInDrive(accountId) {
        return one<ClipRecord>(
          `SELECT data FROM clips WHERE account_id = ? AND status = 'saved'
             AND json_extract(data, '$.saved') IS NOT NULL
           ORDER BY event_time DESC LIMIT 1`,
          accountId,
        );
      },
      async firstGap(
        accountId,
        deviceId,
        { from, lookedBefore, fullBefore, discoverFrom = from, notReadyFor = 0 },
      ) {
        const row = db
          .prepare(
            `SELECT event_time FROM clips
             WHERE account_id = ?1 AND status = 'not_saved' AND event_time >= ?3
               AND device_id = ?2 AND next_attempt_at IS NULL
               AND (event_time >= ?8 OR json_extract(data, '$.reason') = 'no_destination')
               AND coalesce(json_extract(data, '$.lookedAgainAt'), 0) < CASE
                 WHEN json_extract(data, '$.unlisted') THEN ?4
                 WHEN json_extract(data, '$.reason') = 'no_destination' THEN ?6
                 WHEN json_extract(data, '$.reason') = 'storage_full' THEN ?7
                 ELSE ?4 END
               AND (json_extract(data, '$.reason') = 'no_destination'
                 OR (json_extract(data, '$.reason') = 'failed'
                   AND json_extract(data, '$.lookedAgainAt') IS NULL)
                 OR (json_extract(data, '$.reason') = 'no_recording' AND event_id IS NOT NULL
                   AND ?9 > 0
                   AND coalesce(json_extract(data, '$.lookedAgainAt'), 0) < event_time + ?9)
                 OR (json_extract(data, '$.reason') = 'storage_full' AND event_time < ?5))
             ORDER BY event_time LIMIT 1`,
          )
          .get(
            accountId,
            deviceId,
            from,
            lookedBefore.any,
            fullBefore,
            lookedBefore.no_destination,
            lookedBefore.storage_full,
            discoverFrom,
            notReadyFor,
          );
        return row && Number(row.event_time);
      },
      async listByEvent(accountId, eventId) {
        return many<ClipRecord>(
          'SELECT data FROM clips WHERE account_id = ? AND event_id = ?',
          accountId,
          eventId,
        );
      },
    },

    historyPositions: {
      async get(accountId, deviceId) {
        return one<HistoryPosition>(
          'SELECT data FROM history_positions WHERE account_id = ? AND device_id = ?',
          accountId,
          deviceId,
        );
      },
      async put(position) {
        run(
          `INSERT INTO history_positions (account_id, device_id, data)
           SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM connections WHERE account_id = ?1)
           ON CONFLICT (account_id, device_id) DO UPDATE SET data = excluded.data`,
          position.accountId,
          position.deviceId,
          JSON.stringify(position),
        );
      },
    },

    cameras: {
      async list(accountIds) {
        return db
          .prepare(
            `SELECT c.data, (
               SELECT s.state FROM camera_history s
               WHERE s.account_id = c.account_id AND s.device_id = c.device_id
               ORDER BY s.at DESC LIMIT 1) AS state
             FROM cameras c WHERE c.account_id IN (${marks(accountIds)})
             ORDER BY json_extract(c.data, '$.name') COLLATE NOCASE, c.device_id`,
          )
          .all(...accountIds)
          .map((row) => ({
            ...(JSON.parse(String(row.data)) as CameraRecord),
            online: row.state === 'online' ? true : row.state === 'offline' ? false : undefined,
          }));
      },
      async put(record) {
        run(
          `INSERT INTO cameras (account_id, device_id, linked_at, checked_at, data)
           SELECT ?1, ?2, json_extract(data, '$.linkedAt'), ?3, ?4 FROM connections
           WHERE account_id = ?1 AND json_extract(data, '$.linkedAt') <= ?3
           ON CONFLICT (account_id, device_id) DO UPDATE SET
             linked_at = iif(?5, cameras.linked_at, excluded.linked_at),
             checked_at = excluded.checked_at, data = excluded.data
           WHERE excluded.checked_at >= cameras.checked_at`,
          record.accountId,
          record.deviceId,
          record.checkedAt,
          JSON.stringify(record),
          record.removedAt === undefined ? 0 : 1,
        );
      },
      async observe({ accountId, deviceId, at, state, source }) {
        run(
          `INSERT INTO camera_status (account_id, device_id, at, linked_at, state, source)
           SELECT ?1, ?2, ?3, coalesce(
             (SELECT linked_at FROM cameras WHERE account_id = ?1 AND device_id = ?2),
             json_extract(data, '$.linkedAt')), ?4, ?5
           FROM connections WHERE account_id = ?1 AND ?3 >= json_extract(
             data, CASE ?5 WHEN 'event' THEN '$.confirmedAt' ELSE '$.linkedAt' END)
           ON CONFLICT (account_id, device_id, at) DO UPDATE SET
             linked_at = excluded.linked_at, state = excluded.state, source = excluded.source
           WHERE excluded.source = 'event' OR camera_status.source = 'check'`,
          accountId,
          deviceId,
          at,
          state,
          source,
        );
        if (source === 'event') return;
        // No event can still arrive from back then, so a check that repeats the
        // one before it has nothing left to say.
        run(
          `DELETE FROM camera_status
           WHERE account_id = ?1 AND device_id = ?2 AND at < ?3 AND source = 'check'
             AND state = (
               SELECT p.state FROM camera_history p
               WHERE p.account_id = ?1 AND p.device_id = ?2 AND p.at < camera_status.at
               ORDER BY p.at DESC LIMIT 1)`,
          accountId,
          deviceId,
          at - INBOX_MEMORY_MS,
        );
      },
    },

    archive: {
      async search({ accountIds, deviceId, ranges, type, show, keptOnly, after, limit }) {
        const accounts = `account_id IN (${marks(accountIds)})`;
        const inRanges = (condition: string) =>
          `(${ranges?.map(() => condition).join(' OR ') || '0'})`;
        const found: ArchiveItem[] = [];

        if (show !== 'offline') {
          const where = [accounts];
          const values: SQLInputValue[] = [...accountIds];
          const only = (condition: string, ...given: SQLInputValue[]) => {
            where.push(condition);
            values.push(...given);
          };
          if (deviceId !== undefined) only('device_id = ?', deviceId);
          if (ranges) {
            const moments = ranges.flatMap(({ from, before }) => [from, before]);
            only(inRanges('event_time >= ? AND event_time < ?'), ...moments);
          }
          if (type === 'motion' || type === 'ding') only("json_extract(data, '$.kind') = ?", type);
          else if (type) only("json_extract(data, '$.subType') = ?", type);
          if (show) only(SHOW_CLIPS[show]);
          else only("coalesce(json_extract(data, '$.reason'), '') <> 'not_subscribed'");
          if (keptOnly) only(SHOW_CLIPS.kept);
          if (after) only('(event_time, id) < (?, ?)', after.time, after.id);
          const rows = db
            .prepare(
              `SELECT id, event_time, data, ${ON_PC} AS on_pc FROM clips
               WHERE ${where.join(' AND ')} ORDER BY event_time DESC, id DESC LIMIT ?`,
            )
            .all(...values, limit);
          for (const row of rows) {
            found.push({
              time: Number(row.event_time),
              id: String(row.id),
              clip: JSON.parse(String(row.data)) as ClipRecord,
              onPc: row.on_pc === 1,
            });
          }
        }

        if (!keptOnly && (show === 'offline' || (!show && !type))) {
          const where = [accounts];
          const values: SQLInputValue[] = [...accountIds];
          const only = (condition: string, ...given: SQLInputValue[]) => {
            where.push(condition);
            values.push(...given);
          };
          if (deviceId !== undefined) only('device_id = ?', deviceId);
          // Anything that overlaps the time asked for.
          if (ranges) {
            const moments = ranges.flatMap(({ from, before }) => [from, before]);
            only(inRanges('(ended_at IS NULL OR ended_at > ?) AND started_at < ?'), ...moments);
          }
          if (after) only('(started_at, device_id) < (?, ?)', after.time, after.id);
          const rows = db
            .prepare(
              `SELECT * FROM offline_gaps
               WHERE ${where.join(' AND ')} ORDER BY started_at DESC, device_id DESC LIMIT ?`,
            )
            .all(...values, limit);
          for (const row of rows) {
            found.push({
              time: Number(row.started_at),
              id: String(row.device_id),
              gap: {
                accountId: String(row.account_id),
                deviceId: String(row.device_id),
                startedAt: Number(row.started_at),
                startExact: row.start_source === 'event',
                endedAt: row.ended_at === null ? undefined : Number(row.ended_at),
                endExact: row.end_source === 'event',
              },
            });
          }
        }

        return found
          .sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
          .slice(0, limit);
      },

      async counts(accountIds, cutoff) {
        const row = db
          .prepare(
            `SELECT count(*) FILTER (WHERE status = 'saved') AS kept,
               count(*) FILTER (WHERE status = 'saved' AND event_time < ?) AS older,
               count(*) FILTER (WHERE status = 'waiting') AS copying
             FROM clips WHERE account_id IN (${marks(accountIds)})`,
          )
          .get(cutoff, ...accountIds)!;
        return {
          kept: Number(row.kept),
          older: Number(row.older),
          copying: Number(row.copying),
        };
      },

      async tally(accountIds, ranges) {
        const times = ranges.map(() => '(event_time >= ? AND event_time < ?)').join(' OR ') || '0';
        const row = db
          .prepare(
            `SELECT count(*) FILTER (WHERE status = 'saved') AS saved,
               count(*) FILTER (WHERE status = 'not_saved') AS missed
             FROM clips
             WHERE account_id IN (${marks(accountIds)}) AND (${times})
               AND coalesce(json_extract(data, '$.reason'), '') <> 'not_subscribed'`,
          )
          .get(...accountIds, ...ranges.flatMap(({ from, before }) => [from, before]))!;
        return { saved: Number(row.saved), missed: Number(row.missed) };
      },

      async missed(accountId, since) {
        const rows = db
          .prepare(
            // A camera with two lenses makes two clips of one event.
            `SELECT device_id, count(DISTINCT event_time || json_extract(data, '$.kind')) AS total
             FROM clips
             WHERE account_id = ? AND status = 'not_saved' AND event_time >= ?
               AND json_extract(data, '$.reason') = 'not_subscribed'
             GROUP BY device_id`,
          )
          .all(accountId, since);
        return new Map(rows.map((row) => [String(row.device_id), Number(row.total)]));
      },

      async gaps(accountId, from, before) {
        const rows = db
          .prepare(
            `SELECT account_id, device_id, started_at, start_source, ended_at, end_source
             FROM offline_gaps
             WHERE account_id = ? AND (ended_at IS NULL OR ended_at > ?) AND started_at < ?
             ORDER BY started_at ASC, device_id ASC`,
          )
          .all(accountId, from, before);
        return rows.map(
          (row): OfflineGap => ({
            accountId: String(row.account_id),
            deviceId: String(row.device_id),
            startedAt: Number(row.started_at),
            startExact: row.start_source === 'event',
            endedAt: row.ended_at === null ? undefined : Number(row.ended_at),
            endExact: row.end_source === 'event',
          }),
        );
      },
    },

    incidents: {
      async list(accountIds) {
        if (accountIds.length === 0) return [];
        return many<IncidentRecord>(
          `SELECT data FROM incidents WHERE account_id IN (${marks(accountIds)})
           ORDER BY updated_at DESC, id ASC`,
          ...accountIds,
        );
      },
      async get(id) {
        return one<IncidentRecord>('SELECT data FROM incidents WHERE id = ?', id);
      },
      async create(record) {
        return (
          run(
            `INSERT INTO incidents (id, account_id, linked_at, created_at, updated_at, data)
             SELECT ?1, ?2, json_extract(c.data, '$.linkedAt'), ?3, ?4, ?5
             FROM connections c WHERE c.account_id = ?2`,
            record.id,
            record.accountId,
            record.createdAt,
            record.updatedAt,
            JSON.stringify(record),
          ) === 1
        );
      },
      async update(id, { title, note, updatedAt }) {
        const existing = one<IncidentRecord>('SELECT data FROM incidents WHERE id = ?', id);
        if (!existing) return false;
        const next: IncidentRecord = { ...existing, title, note, updatedAt };
        return (
          run(
            'UPDATE incidents SET updated_at = ?, data = ? WHERE id = ?',
            updatedAt,
            JSON.stringify(next),
            id,
          ) === 1
        );
      },
      async delete(id) {
        deletingFromCloud('incident_deleted', () => {
          run('DELETE FROM incident_clips WHERE incident_id = ?', id);
          run('DELETE FROM manual_clips WHERE incident_id = ?', id);
          run('DELETE FROM incidents WHERE id = ?', id);
        });
      },
      async addClip(incidentId, clipId, accountId, addedAt) {
        return (
          run(
            `INSERT INTO incident_clips (incident_id, clip_id, account_id, added_at)
             SELECT ?1, ?2, ?3, ?4
             WHERE EXISTS (SELECT 1 FROM incidents WHERE id = ?1 AND account_id = ?3)
               AND EXISTS (
                 SELECT 1 FROM clips WHERE id = ?2 AND account_id = ?3 AND status <> 'removed')
               AND NOT EXISTS (SELECT 1 FROM removals WHERE clip_id = ?2 AND until > ?4)
             ON CONFLICT (incident_id, clip_id) DO NOTHING`,
            incidentId,
            clipId,
            accountId,
            addedAt,
          ) === 1 ||
          db
            .prepare(
              'SELECT 1 FROM incident_clips WHERE incident_id = ? AND clip_id = ? AND account_id = ?',
            )
            .get(incidentId, clipId, accountId) !== undefined
        );
      },
      async removeClip(incidentId, clipId) {
        run('DELETE FROM incident_clips WHERE incident_id = ? AND clip_id = ?', incidentId, clipId);
      },
      async listClips(incidentId) {
        return many<ClipRecord>(
          `SELECT c.data FROM incident_clips ic
           JOIN clips c ON c.id = ic.clip_id
           WHERE ic.incident_id = ?
           ORDER BY c.event_time ASC, c.id ASC`,
          incidentId,
        );
      },
      async addManualClip(record) {
        return (
          run(
            `INSERT INTO manual_clips (id, account_id, incident_id, linked_at, event_time, created_at, data)
             SELECT ?1, ?2, ?3, json_extract(c.data, '$.linkedAt'), ?4, ?5, ?6
             FROM connections c
             WHERE c.account_id = ?2
               AND EXISTS (SELECT 1 FROM incidents WHERE id = ?3 AND account_id = ?2)`,
            record.id,
            record.accountId,
            record.incidentId,
            record.eventTime,
            record.createdAt,
            JSON.stringify(record),
          ) === 1
        );
      },
      async removeManualClip(incidentId, manualId) {
        deletingFromCloud('clip_deleted', () => {
          run('DELETE FROM manual_clips WHERE incident_id = ? AND id = ?', incidentId, manualId);
        });
      },
      async listManualClips(incidentId) {
        return many<ManualClipRecord>(
          `SELECT data FROM manual_clips WHERE incident_id = ? ORDER BY event_time ASC, id ASC`,
          incidentId,
        );
      },
    },

    companions: {
      async addPairing(pairing, now, limit) {
        forgetPairings(now);
        const waiting = Number(db.prepare('SELECT count(*) AS total FROM pairings').get()?.total);
        if (waiting >= limit) return false;
        return (
          run(
            `INSERT INTO pairings (secret_hash, code, expires_at, data) VALUES (?, ?, ?, ?)
             ON CONFLICT DO NOTHING`,
            pairing.secretHash,
            pairing.code,
            pairing.expiresAt,
            JSON.stringify(pairing),
          ) === 1
        );
      },
      async findPairing(by, now) {
        const [column, value] = 'code' in by ? ['code', by.code] : ['secret_hash', by.secretHash];
        const row = db
          .prepare(`SELECT * FROM pairings WHERE ${column} = ? AND expires_at > ?`)
          .get(value!, now);
        if (!row) return undefined;
        return {
          ...(JSON.parse(String(row.data)) as Pairing),
          ...(row.account_id === null ? {} : { accountId: String(row.account_id) }),
        };
      },
      async approvePairing(secretHash, accountId, now) {
        return (
          run(
            `UPDATE pairings SET account_id = ?
             WHERE secret_hash = ? AND account_id IS NULL AND expires_at > ? AND ${STILL_LINKED}`,
            accountId,
            secretHash,
            now,
            accountId,
          ) === 1
        );
      },
      async deletePairing(secretHash) {
        run('DELETE FROM pairings WHERE secret_hash = ?', secretHash);
      },
      async add(companion) {
        return (
          run(
            `INSERT INTO companions (id, account_id, token_hash, data)
             SELECT ?, ?, ?, ? WHERE ${STILL_LINKED}`,
            companion.id,
            companion.accountId,
            companion.tokenHash,
            JSON.stringify(companion),
            companion.accountId,
          ) === 1
        );
      },
      async setLastSeen(id, at, canRemove = false, state = 'ok') {
        run(
          `UPDATE companions SET data = json_set(
             data, '$.lastSeenAt', ?1, '$.canRemove', json(?2), '$.state', ?3,
             '$.workingAt', CASE WHEN ?3 = 'ok' THEN ?1 ELSE coalesce(
               json_extract(data, '$.workingAt'), json_extract(data, '$.lastSeenAt'),
               json_extract(data, '$.pairedAt')) END)
           WHERE id = ?4`,
          at,
          String(canRemove),
          state,
          id,
        );
      },
      async setBusy(id, at, saved) {
        run(
          `UPDATE companions SET data = json_set(data, '$.lastSeenAt', ?1${
            saved ? `, '$.state', 'ok', '$.workingAt', ?1` : ''
          }) WHERE id = ?2`,
          at,
          id,
        );
      },
      async findByTokenHash(tokenHash) {
        return one<Companion>('SELECT data FROM companions WHERE token_hash = ?', tokenHash);
      },
      async listByAccount(accountId) {
        return many<Companion>(
          'SELECT data FROM companions WHERE account_id = ? ORDER BY rowid',
          accountId,
        );
      },
      async delete(id) {
        // Its copy records stay: they say the recording was saved.
        run('DELETE FROM companions WHERE id = ?', id);
      },
      async pending(companion, since, limit) {
        return many<ClipRecord>(
          `SELECT data FROM clips c
           WHERE c.account_id = ? AND c.event_time > ?
             AND json_extract(c.data, '$.recording.version') IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM local_copies l
               WHERE l.clip_id = c.id AND l.companion_id = ?
                 AND l.version = json_extract(c.data, '$.recording.version'))
           ORDER BY c.event_time DESC LIMIT ?`,
          companion.accountId,
          since,
          companion.id,
          limit,
        );
      },
      async unsaved(accountId, since, until) {
        // A full Google Drive gives a clip up after a day. A computer can still have it.
        return many<ClipRecord>(
          `SELECT data FROM clips c
           WHERE c.account_id = ? AND c.event_time > ? AND c.event_time <= ?
             AND json_extract(c.data, '$.recording.version') IS NOT NULL
             AND json_extract(c.data, '$.saved') IS NULL
             AND json_extract(c.data, '$.cloud') IS NULL
             AND (json_extract(c.data, '$.status') = 'waiting'
               OR (json_extract(c.data, '$.status') = 'not_saved'
                 AND json_extract(c.data, '$.reason') = 'storage_full'))
             AND NOT EXISTS (
               SELECT 1 FROM local_copies l
               WHERE l.clip_id = c.id
                 AND l.version = json_extract(c.data, '$.recording.version'))
           GROUP BY json_extract(c.data, '$.deviceId')`,
          accountId,
          since,
          until,
        );
      },
      async putCopy(copy) {
        run(
          `INSERT INTO local_copies (clip_id, companion_id, account_id, version, status, data)
           SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM clips WHERE id = ?)
           ON CONFLICT (clip_id, companion_id) DO UPDATE SET
             version = excluded.version, status = excluded.status, data = excluded.data`,
          copy.clipId,
          copy.companionId,
          copy.accountId,
          copy.version,
          copy.status,
          JSON.stringify(copy),
          copy.clipId,
        );
      },
      async listOld(companion, { before, keptBefore, limit }) {
        const copies = `l.status = 'saved' AND json_array_length(l.data, '$.files') > 0
          AND coalesce(json_extract(l.data, '$.keptAt'), 0) < ?2
          AND (l.companion_id = ?1 OR ${NO_LONGER_CONNECTED})`;
        const clips = many<ClipRecord>(
          `SELECT c.data FROM clips c
           WHERE c.account_id = ?3 AND c.event_time < ?4 AND ${OLD_CLIP}
             AND EXISTS (SELECT 1 FROM local_copies l WHERE l.clip_id = c.id AND ${copies})
           ORDER BY c.event_time LIMIT ?5`,
          companion.id,
          keptBefore,
          companion.accountId,
          before,
          limit,
        );
        return clips.map((clip) => ({
          clip,
          copies: many<LocalCopy>(
            `SELECT l.data FROM local_copies l WHERE l.clip_id = ?3 AND ${copies}`,
            companion.id,
            keptBefore,
            clip.id,
          ),
        }));
      },
      async removedCopies(clipId, companionIds, removed) {
        atomically(() => {
          run(
            `UPDATE local_copies SET status = 'removed', data = json_set(data, '$.status', 'removed')
             WHERE clip_id = ? AND companion_id IN (SELECT value FROM json_each(?))`,
            clipId,
            JSON.stringify(companionIds),
          );
          noteRemoved(clipId, removed);
        });
      },
      async keptCopies(clipId, companionIds, at) {
        run(
          `UPDATE local_copies SET data = json_set(data, '$.keptAt', ?)
           WHERE clip_id = ? AND companion_id IN (SELECT value FROM json_each(?))`,
          at,
          clipId,
          JSON.stringify(companionIds),
        );
      },
      async hasSavedCopy(clipId) {
        return (
          db
            .prepare("SELECT 1 FROM local_copies WHERE clip_id = ? AND status = 'saved' LIMIT 1")
            .get(clipId) !== undefined
        );
      },
      async listCopies(clipIds) {
        const grouped = new Map<string, LocalCopy[]>();
        if (clipIds.length === 0) return grouped;
        const rows = db
          .prepare(`SELECT clip_id, data FROM local_copies WHERE clip_id IN (${marks(clipIds)})`)
          .all(...clipIds);
        for (const row of rows) {
          const id = String(row.clip_id);
          const list = grouped.get(id) ?? [];
          list.push(JSON.parse(String(row.data)) as LocalCopy);
          grouped.set(id, list);
        }
        return grouped;
      },
    },

    inbox: {
      async add(requestId, job, now) {
        forgetWebhooks(now);
        return (
          run(
            `INSERT INTO inbox (request_id, received_at, due_at, job) VALUES (?, ?, ?, ?)
             ON CONFLICT (request_id) DO NOTHING`,
            requestId,
            now,
            now,
            job,
          ) === 1
        );
      },
      async due(now, limit) {
        return db
          .prepare('SELECT * FROM inbox WHERE due_at <= ? ORDER BY received_at LIMIT ?')
          .all(now, limit)
          .map((row) => ({
            requestId: String(row.request_id),
            job: String(row.job),
            receivedAt: Number(row.received_at),
            attempts: Number(row.attempts),
          }));
      },
      async retry(requestId, at) {
        run(
          `UPDATE inbox SET due_at = ?, attempts = attempts + 1
           WHERE request_id = ? AND job IS NOT NULL`,
          at,
          requestId,
        );
      },
      async finish(requestId) {
        run('UPDATE inbox SET due_at = NULL, job = NULL WHERE request_id = ?', requestId);
      },
    },

    checkKey(cipher) {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'key_check'").get();
      if (!row) {
        run(
          "INSERT INTO meta (key, value) VALUES ('key_check', ?)",
          cipher.seal('everkeep', 'key-check'),
        );
        return;
      }
      try {
        cipher.open(String(row.value), 'key-check');
      } catch {
        throw new Error('TOKEN_ENCRYPTION_KEY is not the key this database was written with');
      }
    },

    checkpoint,

    prune(now) {
      atomically(() => {
        forgetChallenges(now);
        forgetPairings(now);
        forgetWebhooks(now);
        // One in Google Drive stays until the job has looked what became of the file.
        run("DELETE FROM removals WHERE until < ? AND place <> 'drive'", now);
        // An upload that no clip took within two days: its try was given up, or cut off by a restart.
        run(
          `INSERT INTO cloud_deletions (target, requested_at)
           SELECT file, ? FROM cloud_uploads WHERE in_use = 0 AND begun_at < ?`,
          now,
          now - 2 * DAY_MS,
        );
        run(
          "DELETE FROM pending_links WHERE json_extract(data, '$.createdAt') < ?",
          now - PENDING_LINK_MEMORY_MS,
        );
        // Kept for good: emails sent once for each link, and once ever.
        run(
          `DELETE FROM alert_deliveries AS d WHERE sent_at < ?1 AND (
             kind IN ('offline_alert', 'back_online', 'monthly_digest', 'month_without_plan')
             OR (kind = 'saving_stopped' AND dedupe_key GLOB 'storage_full:*')
             -- A camera can be offline for longer than this, and must not be reported twice.
             OR (kind = 'offline_gap' AND NOT EXISTS (
               SELECT 1 FROM offline_gaps g
               WHERE g.account_id = d.account_id
                 AND g.device_id = json_extract(d.data, '$.deviceId')
                 AND g.started_at = json_extract(d.data, '$.startedAt')
                 AND (g.ended_at IS NULL OR g.ended_at >= ?1))))`,
          now - DELIVERY_MEMORY_MS,
        );
      });
    },

    unsentDeletions: () => unsentDeletions(db),

    deletionSent({ mark, at }) {
      run('DELETE FROM unsent_deletions WHERE mark = ? AND at = ?', mark, at);
    },

    repeatDeletions(records, unsent = []) {
      if (!deletionMark) throw new Error('Deletions cannot be repeated without the key');
      const byMark = new Map<string, DeletionRecord[]>();
      for (const record of records.toSorted((a, b) => a.at - b.at)) {
        byMark.set(record.mark, [...(byMark.get(record.mark) ?? []), record]);
      }
      const repeated = atomically(() => {
        unsent.forEach(keepUnsent);
        const last = lastCloudDeletion();
        const count = knownAccounts().filter((accountId) => {
          const deletions = byMark.get(deletionMark(accountId)) ?? [];
          return deletions.map((record) => repeatDeletion(accountId, record)).includes(true);
        }).length;
        giveReceipt(last, 'restore');
        return count;
      });
      checkpoint();
      return repeated;
    },

    ping() {
      db.prepare('SELECT 1 FROM meta LIMIT 1').get();
    },

    close() {
      clearTimeout(checkpointRetry);
      db.close();
    },
  };
}
