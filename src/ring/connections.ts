/**
 * Owns the Ring tokens of linked customers: refresh, rotation and removal.
 * One server process is assumed. More than one needs a shared refresh lock.
 */
import type { TokenCipher } from '../crypto.js';
import type { Logger } from '../log.js';
import type { Erased, EraseSource, RingConnection, Stores } from '../store/types.js';
import type { RingAuth, RingClient, RingTokens } from './client.js';
import { RingApiError } from './http.js';

const REFRESH_EARLY_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Ring's clock and ours can differ a little. */
const CLOCK_MARGIN_MS = 60_000;

/** Runs after a Ring account's data is erased, to withdraw access elsewhere. */
export type RemovalHook = (accountId: string, erased: Erased) => Promise<void>;

export class NeedsRelinkError extends Error {
  constructor() {
    super('The customer has to link Ring again');
    this.name = 'NeedsRelinkError';
  }
}

export interface ConnectionsOptions {
  stores: Stores;
  cipher: TokenCipher;
  client: RingClient;
  logger: Logger;
  now?: () => number;
}

export function sealTokens(cipher: TokenCipher, accountId: string, tokens: RingTokens): string {
  return cipher.seal(JSON.stringify(tokens), `ring:${accountId}`);
}

export function openTokens(cipher: TokenCipher, accountId: string, sealed: string): RingTokens {
  return JSON.parse(cipher.open(sealed, `ring:${accountId}`)) as RingTokens;
}

export function createRingConnections(options: ConnectionsOptions) {
  const { stores, cipher, client, logger } = options;
  const now = options.now ?? Date.now;
  const inFlight = new Map<string, Promise<RingAuth>>();
  const removalHooks: RemovalHook[] = [];

  async function load(accountId: string): Promise<RingConnection> {
    const connection = await stores.connections.get(accountId);
    if (!connection || connection.status === 'needs_relink') throw new NeedsRelinkError();
    return connection;
  }

  async function doRefresh(accountId: string): Promise<RingAuth> {
    const connection = await load(accountId);
    const current = openTokens(cipher, accountId, connection.sealedTokens);
    let next: RingTokens;
    try {
      next = await client.refresh(current.refreshToken, connection.hardwareId);
    } catch (error) {
      // A rejected refresh token cannot recover. Anything else is retried later.
      if (error instanceof RingApiError && [400, 401].includes(error.httpStatus)) {
        const updated = {
          ...connection,
          status: 'needs_relink' as const,
          version: connection.version + 1,
        };
        await stores.connections.replace(updated, connection.version);
        logger.error('ring refresh rejected', { accountId });
        throw new NeedsRelinkError();
      }
      throw error;
    }

    const saved = await stores.connections.replace(
      {
        ...connection,
        sealedTokens: sealTokens(cipher, accountId, next),
        refreshedAt: now(),
        version: connection.version + 1,
      },
      connection.version,
    );
    // Someone else wrote first (for example a new link). Use what is stored now.
    // Not authFor(): it could call refresh() again and wait on this very promise.
    if (!saved) {
      const latest = await load(accountId);
      const tokens = openTokens(cipher, accountId, latest.sealedTokens);
      return { accessToken: tokens.accessToken, hardwareId: latest.hardwareId };
    }
    return { accessToken: next.accessToken, hardwareId: connection.hardwareId };
  }

  /** Refresh tokens rotate, so only one refresh per account runs at a time. */
  function refresh(accountId: string): Promise<RingAuth> {
    let running = inFlight.get(accountId);
    if (!running) {
      running = doRefresh(accountId).finally(() => inFlight.delete(accountId));
      inFlight.set(accountId, running);
    }
    return running;
  }

  async function authFor(accountId: string): Promise<RingAuth> {
    const connection = await load(accountId);
    const tokens = openTokens(cipher, accountId, connection.sealedTokens);
    if (tokens.accessExpiresAt - now() <= REFRESH_EARLY_MS) return refresh(accountId);
    return { accessToken: tokens.accessToken, hardwareId: connection.hardwareId };
  }

  return {
    authFor,

    /** Resolves once no refresh is half done. Ring has already rotated that token. */
    async idle(): Promise<void> {
      await Promise.allSettled(inFlight.values());
    },

    /** Runs a Ring call, refreshing once if Ring says the token is no longer valid. */
    async withAuth<T>(accountId: string, call: (auth: RingAuth) => Promise<T>): Promise<T> {
      try {
        return await call(await authFor(accountId));
      } catch (error) {
        if (!(error instanceof RingApiError) || error.httpStatus !== 401) throw error;
        return call(await refresh(accountId));
      }
    },

    /** Daily job: keeps quiet accounts from hitting the 30-day refresh token expiry. */
    async refreshStale(): Promise<void> {
      for (const connection of await stores.connections.list()) {
        if (connection.status !== 'active' || now() - connection.refreshedAt < DAY_MS) continue;
        try {
          await refresh(connection.accountId);
        } catch (error) {
          logger.error('ring refresh failed', {
            accountId: connection.accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
        }
      }
    },

    onRemoval(hook: RemovalHook): void {
      removalHooks.push(hook);
    },

    /**
     * True if Ring gave us access after this moment, so a removal from back then
     * is about an earlier link. Close calls count as "no": linking again is a
     * smaller harm than keeping data that should be gone.
     */
    async linkedAfter(accountId: string, time: number): Promise<boolean> {
      const linkedAt = (await stores.connections.get(accountId))?.linkedAt;
      const waiting = (await stores.pendingLinks.list()).find(
        (link) => link.accountId === accountId,
      );
      return Math.max(linkedAt ?? 0, waiting?.createdAt ?? 0) > time + CLOCK_MARGIN_MS;
    },

    /** Deletes everything held for a Ring account. Safe to run twice. */
    async remove(accountId: string, source: EraseSource = 'ring'): Promise<void> {
      const erased = await stores.erase(accountId, source, now());
      for (const hook of removalHooks) await hook(accountId, erased);
      // No account id: the log outlives the customer.
      logger.info('ring account removed', { source });
    },
  };
}

export type RingConnections = ReturnType<typeof createRingConnections>;
