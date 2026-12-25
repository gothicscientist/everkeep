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
  BillingRecord,
  ClipRecord,
  DriveConnection,
  PendingLink,
  RingConnection,
  Stores,
  User,
} from './types.js';

/** Ring retries for about an hour, then keeps failed webhooks 72 hours for replay. */
const INBOX_MEMORY_MS = 96 * 60 * 60_000;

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
];

export interface SqliteStores extends Stores {
  /** Throws if the stored tokens were encrypted with a different key. */
  checkKey(cipher: TokenCipher): void;
  /** Clears the write log, so deleted data does not linger on disk. */
  checkpoint(): void;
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
export function openSqliteStores(path: string): SqliteStores {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600); // the -wal and -shm files copy this
  db.exec(`
    PRAGMA busy_timeout = 5000;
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

  /** The tables that are just one JSON record per Ring account. */
  function byAccount<T extends { accountId: string }>(table: 'billing' | 'drive') {
    return {
      async get(accountId: string) {
        return one<T>(`SELECT data FROM ${table} WHERE account_id = ?`, accountId);
      },
      async put(record: T) {
        run(
          `INSERT INTO ${table} (account_id, data) VALUES (?, ?)
           ON CONFLICT (account_id) DO UPDATE SET data = excluded.data`,
          record.accountId,
          JSON.stringify(record),
        );
      },
      async delete(accountId: string) {
        run(`DELETE FROM ${table} WHERE account_id = ?`, accountId);
      },
    };
  }

  function user(where: 'id' | 'email', value: string): User | undefined {
    const row = db.prepare(`SELECT * FROM users WHERE ${where} = ?`).get(value);
    if (!row) return undefined;
    return {
      id: String(row.id),
      email: String(row.email),
      createdAt: Number(row.created_at),
      ...(row.time_zone === null ? {} : { timeZone: String(row.time_zone) }),
    };
  }

  return {
    billing: byAccount<BillingRecord>('billing'),
    drive: byAccount<DriveConnection>('drive'),

    users: {
      async findById(id) {
        return user('id', id);
      },
      async findOrCreateByEmail(email) {
        const normalized = email.trim().toLowerCase();
        run(
          `INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)
           ON CONFLICT (email) DO NOTHING`,
          randomUUID(),
          normalized,
          Date.now(),
        );
        return user('email', normalized)!;
      },
      async setTimeZone(id, timeZone) {
        run('UPDATE users SET time_zone = ? WHERE id = ?', timeZone, id);
      },
      async delete(id) {
        run('DELETE FROM users WHERE id = ?', id);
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
      async put(connection) {
        run(
          `INSERT INTO connections (account_id, user_id, version, data) VALUES (?, ?, ?, ?)
           ON CONFLICT (account_id) DO UPDATE SET
             user_id = excluded.user_id, version = excluded.version, data = excluded.data`,
          connection.accountId,
          connection.userId,
          connection.version,
          JSON.stringify(connection),
        );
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
      async delete(accountId) {
        run('DELETE FROM connections WHERE account_id = ?', accountId);
      },
    },

    clips: {
      async get(id) {
        return one<ClipRecord>('SELECT data FROM clips WHERE id = ?', id);
      },
      async put(record) {
        run(
          `INSERT INTO clips (id, account_id, event_id, event_time, next_attempt_at, data)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             event_id = excluded.event_id, next_attempt_at = excluded.next_attempt_at,
             data = excluded.data`,
          record.id,
          record.accountId,
          record.eventId ?? null,
          record.eventTime,
          record.nextAttemptAt ?? null,
          JSON.stringify(record),
        );
      },
      async delete(id) {
        run('DELETE FROM clips WHERE id = ?', id);
      },
      async listDue(now) {
        return many<ClipRecord>(
          'SELECT data FROM clips WHERE next_attempt_at <= ? ORDER BY event_time',
          now,
        );
      },
      async listByAccount(accountId) {
        return many<ClipRecord>(
          'SELECT data FROM clips WHERE account_id = ? ORDER BY event_time DESC',
          accountId,
        );
      },
      async listByEvent(accountId, eventId) {
        return many<ClipRecord>(
          'SELECT data FROM clips WHERE account_id = ? AND event_id = ?',
          accountId,
          eventId,
        );
      },
      async deleteByAccount(accountId) {
        run('DELETE FROM clips WHERE account_id = ?', accountId);
      },
    },

    inbox: {
      async add(requestId, job, now) {
        run('DELETE FROM inbox WHERE due_at IS NULL AND received_at < ?', now - INBOX_MEMORY_MS);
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
          'UPDATE inbox SET due_at = ?, attempts = attempts + 1 WHERE request_id = ?',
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

    checkpoint() {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    },

    close() {
      db.close();
    },
  };
}
