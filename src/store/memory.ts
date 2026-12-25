import { randomUUID } from 'node:crypto';
import type { BillingRecord, PendingLink, RingConnection, Stores, User } from './types.js';

const RECEIPT_TTL_MS = 48 * 60 * 60_000;

/** For tests and local development. Everything is lost on restart. */
export function createMemoryStores(): Stores {
  const users = new Map<string, User>();
  const pending = new Map<string, PendingLink>();
  const connections = new Map<string, RingConnection>();

  const billing = new Map<string, BillingRecord>();
  const receipts = new Map<string, number>();

  return {
    billing: {
      async get(accountId) {
        return structuredClone(billing.get(accountId));
      },
      async put(record) {
        billing.set(record.accountId, structuredClone(record));
      },
      async delete(accountId) {
        billing.delete(accountId);
      },
    },

    receipts: {
      async claim(requestId, now) {
        for (const [id, at] of receipts) if (now - at > RECEIPT_TTL_MS) receipts.delete(id);
        if (receipts.has(requestId)) return false;
        receipts.set(requestId, now);
        return true;
      },
      async release(requestId) {
        receipts.delete(requestId);
      },
    },

    users: {
      async findById(id) {
        return users.get(id);
      },
      async findOrCreateByEmail(email) {
        const normalized = email.trim().toLowerCase();
        for (const user of users.values()) if (user.email === normalized) return user;
        const user = { id: randomUUID(), email: normalized, createdAt: Date.now() };
        users.set(user.id, user);
        return user;
      },
      async delete(id) {
        users.delete(id);
      },
    },

    pendingLinks: {
      async put(link) {
        pending.set(link.accountId, { ...link });
      },
      async list() {
        return [...pending.values()].map((link) => ({ ...link }));
      },
      async lock(accountId, now, ttlMs) {
        const link = pending.get(accountId);
        if (!link || (link.lockedUntil ?? 0) > now) return false;
        link.lockedUntil = now + ttlMs;
        return true;
      },
      async unlock(accountId) {
        const link = pending.get(accountId);
        if (link) delete link.lockedUntil;
      },
      async markVerified(accountId) {
        const link = pending.get(accountId);
        if (link) link.verified = true;
      },
      async delete(accountId) {
        pending.delete(accountId);
      },
    },

    connections: {
      async get(accountId) {
        const found = connections.get(accountId);
        return found && { ...found };
      },
      async list() {
        return [...connections.values()].map((connection) => ({ ...connection }));
      },
      async listByUser(userId) {
        return [...connections.values()].filter((connection) => connection.userId === userId);
      },
      async put(connection) {
        connections.set(connection.accountId, { ...connection });
      },
      async replace(connection, expectedVersion) {
        if (connections.get(connection.accountId)?.version !== expectedVersion) return false;
        connections.set(connection.accountId, { ...connection });
        return true;
      },
      async delete(accountId) {
        connections.delete(accountId);
      },
    },
  };
}
