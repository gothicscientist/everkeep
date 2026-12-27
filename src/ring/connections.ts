/**
 * Owns the Ring tokens of linked customers: refresh, rotation and removal.
 * One server process is assumed. More than one needs a shared refresh lock.
 */
import type { TokenCipher } from '../crypto.js';
import type { Logger } from '../log.js';
import type { Erased, RingConnection, Stores } from '../store/types.js';
import type { RingAuth, RingClient, RingTokens } from './client.js';
import { RingApiError } from './http.js';

const REFRESH_EARLY_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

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

  /**
   * Whose fault a refused refresh is. A mistake with our own client ID or secret must not sign
   * out every customer, and Ring's `invalid_grant` alone does not rule that out: it looks at the
   * token before the secret. So the link only counts as ended when Ring accepts our keys right
   * now and the token was issued to this client ID, not to another app of ours.
   */
  async function whyRefused(
    error: RingApiError,
    tokens: RingTokens,
  ): Promise<'link' | 'keys' | 'unknown'> {
    if (!error.oauthError) return error.httpStatus === 400 ? 'link' : 'unknown';
    if (error.oauthError !== 'invalid_grant') return 'keys';
    if (tokens.clientId !== undefined && tokens.clientId !== client.clientId) return 'keys';
    const accepted = await client.acceptsOurKeys();
    if (accepted === false) return 'keys';
    return accepted && tokens.clientId !== undefined ? 'link' : 'unknown';
  }

  /**
   * For a refusal that can be our mistake or the end of the link. It only ends the link once it
   * lasted while others were still refreshed, or for days.
   */
  async function isLinkOver(refusedSince: number): Promise<boolean> {
    if (now() - refusedSince >= 3 * DAY_MS) return true;
    if (now() - refusedSince < HOUR_MS) return false;
    return (await stores.connections.list()).some(({ refreshedAt }) => refreshedAt > refusedSince);
  }

  /** Not authFor(): it could call refresh() again and wait on this very promise. */
  async function storedAuth(accountId: string): Promise<RingAuth> {
    const latest = await load(accountId);
    const { accessToken } = openTokens(cipher, accountId, latest.sealedTokens);
    return { accessToken, hardwareId: latest.hardwareId };
  }

  async function doRefresh(accountId: string): Promise<RingAuth> {
    const connection = await load(accountId);
    const current = openTokens(cipher, accountId, connection.sealedTokens);
    let next: RingTokens;
    try {
      next = await client.refresh(current.refreshToken, connection.hardwareId);
    } catch (error) {
      // An ended link cannot recover. Anything else is retried later.
      if (error instanceof RingApiError && [400, 401].includes(error.httpStatus)) {
        const why = await whyRefused(error, current);
        if (why === 'keys') logger.error('ring refused our client id or secret');
        const since = connection.refusedSince ?? now();
        const isOver = why === 'link' || (why === 'unknown' && (await isLinkOver(since)));
        // Time in which our own keys were wrong does not count against the customer.
        const refusedSince = why === 'keys' ? undefined : since;
        if (isOver || connection.refusedSince !== refusedSince) {
          const updated: RingConnection = {
            ...connection,
            ...(isOver ? { status: 'needs_relink' } : { refusedSince }),
            version: connection.version + 1,
          };
          const saved = await stores.connections.replace(updated, connection.version);
          // They linked again while we asked Ring.
          if (isOver && !saved) return storedAuth(accountId);
        }
        if (!isOver) throw error;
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
        refusedSince: undefined,
        version: connection.version + 1,
      },
      connection.version,
    );
    // Someone else wrote first (for example a new link). Use what is stored now.
    if (!saved) return storedAuth(accountId);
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

  /**
   * Re-reads after a 401 before rotating: if another caller (or a fresh link) already
   * rotated the token while our request was in flight, reuse it instead of burning a second refresh.
   */
  async function refreshAfter401(accountId: string, failedAccessToken: string): Promise<RingAuth> {
    const running = inFlight.get(accountId);
    if (running) return running;
    const connection = await load(accountId);
    const tokens = openTokens(cipher, accountId, connection.sealedTokens);
    if (tokens.accessToken !== failedAccessToken) {
      return { accessToken: tokens.accessToken, hardwareId: connection.hardwareId };
    }
    return refresh(accountId);
  }

  return {
    authFor,

    /** Resolves once no refresh is half done. Ring has already rotated that token. */
    async idle(): Promise<void> {
      await Promise.allSettled(inFlight.values());
    },

    /** Runs a Ring call, refreshing once if Ring says the token is no longer valid. */
    async withAuth<T>(accountId: string, call: (auth: RingAuth) => Promise<T>): Promise<T> {
      const auth = await authFor(accountId);
      try {
        return await call(auth);
      } catch (error) {
        if (!(error instanceof RingApiError) || error.httpStatus !== 401) throw error;
        return call(await refreshAfter401(accountId, auth.accessToken));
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
     * Ring took our access away at this moment (its clock). Deletes everything
     * from before it: Ring can tell us late, when the customer has already linked
     * again. Without a time, everything goes. Safe to run twice.
     */
    async remove(accountId: string, removedAt?: number): Promise<void> {
      const erased = await stores.erase(accountId, now(), removedAt);
      for (const hook of removalHooks) await hook(accountId, erased);
      // No account id: the log outlives the customer.
      logger.info('ring account removed', { source: 'ring' });
    },

    /**
     * Deletes a customer with every Ring account they linked, in one step. Returns the receipt
     * for their video in Everkeep cloud, if there was any.
     */
    async removeCustomer(userId: string): Promise<string | undefined> {
      let receipt: string | undefined;
      for (const [accountId, erased] of await stores.eraseCustomer(userId, now())) {
        receipt ??= erased.receipt;
        for (const hook of removalHooks) await hook(accountId, erased);
      }
      logger.info('ring account removed', { source: 'customer' });
      return receipt;
    },
  };
}

export type RingConnections = ReturnType<typeof createRingConnections>;
