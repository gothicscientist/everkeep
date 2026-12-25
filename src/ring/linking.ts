/** One-way account linking: hold Ring's token, then match it to the nonce. */
import { randomUUID } from 'node:crypto';
import type { TokenCipher } from '../crypto.js';
import type { Logger } from '../log.js';
import type { ErasureWatch, PendingLink, Stores, User } from '../store/types.js';
import type { RingClient } from './client.js';
import { openTokens, sealTokens } from './connections.js';
import { isFreshTimestamp, maskEmail, nonceMatches } from './nonce.js';

const PENDING_TTL_MS = 15 * 60_000;
const LOCK_TTL_MS = 60_000;

export type LinkResult =
  | { status: 'linked'; user: User; accountId: string }
  | { status: 'expired' }
  | { status: 'not_found' }
  | { status: 'busy' };

export interface LinkingOptions {
  stores: Stores;
  cipher: TokenCipher;
  client: RingClient;
  hmacKey: string;
  logger: Logger;
  now?: () => number;
}

export function createRingLinking(options: LinkingOptions) {
  const { stores, cipher, client, hmacKey, logger } = options;
  const now = options.now ?? Date.now;

  async function livePending(): Promise<PendingLink[]> {
    const live: PendingLink[] = [];
    for (const link of await stores.pendingLinks.list()) {
      if (now() - link.createdAt > PENDING_TTL_MS) {
        await stores.pendingLinks.delete(link.accountId);
      } else {
        live.push(link);
      }
    }
    return live;
  }

  return {
    /** Token Exchange URL: Ring's code is valid for 60 seconds. */
    receiveCode(code: string): Promise<void> {
      return stores.watchErasures(async (watch) => {
        const hardwareId = randomUUID();
        const tokens = await client.exchangeCode(code, hardwareId);
        const { accountId } = await client.getProfile({
          accessToken: tokens.accessToken,
          hardwareId,
        });
        await livePending(); // drops expired tokens
        // No waiting between this check and the write.
        if (watch.erased(accountId, tokens.grantedAt)) {
          throw new Error('The account was erased while Ring was answering');
        }
        await stores.pendingLinks.put({
          accountId,
          sealedTokens: sealTokens(cipher, accountId, tokens),
          hardwareId,
          createdAt: now(),
          grantedAt: tokens.grantedAt,
        });
        logger.info('ring token received', { accountId });
      });
    },

    /**
     * Whether this link was already used to link a Ring account this signed-in
     * customer still has. A link Ring made later is a new one, to be finished.
     */
    async alreadyLinked(userId: string, nonce: string, time: string): Promise<boolean> {
      return (await stores.connections.listByUser(userId)).some(
        ({ accountId, status, confirmedAt }) =>
          status === 'active' &&
          Number(time) <= confirmedAt &&
          nonceMatches(nonce, hmacKey, time, accountId),
      );
    },

    /**
     * Passwordless linking. The customer's identity is read from Ring with the
     * matched token; nothing the browser sends is trusted beyond nonce and time.
     */
    complete(nonce: string, time: string): Promise<LinkResult> {
      return stores.watchErasures((watch) => complete(watch, nonce, time));
    },
  };

  async function complete(watch: ErasureWatch, nonce: string, time: string): Promise<LinkResult> {
    if (!isFreshTimestamp(time, now())) return { status: 'expired' };

    const link = (await livePending()).find((candidate) =>
      nonceMatches(nonce, hmacKey, time, candidate.accountId),
    );
    if (!link) return { status: 'not_found' };
    const { accountId, hardwareId } = link;
    if (!(await stores.pendingLinks.lock(accountId, now(), LOCK_TTL_MS))) {
      return { status: 'busy' };
    }

    try {
      const tokens = openTokens(cipher, accountId, link.sealedTokens);
      const auth = { accessToken: tokens.accessToken, hardwareId };
      const { email } = await client.getProfile(auth);
      if (!link.verified) {
        await client.verifyLink(auth, maskEmail(email), nonce);
        await stores.pendingLinks.markVerified(accountId);
      }
      await client.completeLink(auth);

      // They deleted their account while this Ring account was being added to it.
      if (watch.erased(email.trim().toLowerCase())) {
        await stores.pendingLinks.delete(accountId);
        return { status: 'not_found' };
      }
      // Ring made `time` when the customer confirmed; the nonce proves it.
      const user = await stores.link(link, email, now(), Number(time));
      // Deleted, or Ring sent a newer token, while we were talking to Ring. A
      // reload finds out which.
      if (!user) return { status: 'busy' };
      logger.info('ring account linked', { accountId });
      return { status: 'linked', user, accountId };
    } catch (error) {
      await stores.pendingLinks.unlock(accountId);
      throw error;
    }
  }
}

export type RingLinking = ReturnType<typeof createRingLinking>;
