/** One-way account linking: hold Ring's token, then match it to the nonce. */
import { randomUUID } from 'node:crypto';
import type { TokenCipher } from '../crypto.js';
import type { Logger } from '../log.js';
import type { PendingLink, Stores, User } from '../store/types.js';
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
    async receiveCode(code: string): Promise<void> {
      const hardwareId = randomUUID();
      const tokens = await client.exchangeCode(code, hardwareId);
      const { accountId } = await client.getProfile({
        accessToken: tokens.accessToken,
        hardwareId,
      });
      await livePending(); // drops expired tokens
      await stores.pendingLinks.put({
        accountId,
        sealedTokens: sealTokens(cipher, accountId, tokens),
        hardwareId,
        createdAt: now(),
      });
      logger.info('ring token received', { accountId });
    },

    /**
     * Passwordless linking. The customer's identity is read from Ring with the
     * matched token; nothing the browser sends is trusted beyond nonce and time.
     */
    async complete(nonce: string, time: string): Promise<LinkResult> {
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

        const user = await stores.users.findOrCreateByEmail(email);
        const existing = await stores.connections.get(accountId);
        await stores.connections.put({
          accountId,
          userId: user.id,
          sealedTokens: link.sealedTokens,
          hardwareId,
          status: 'active',
          linkedAt: now(),
          refreshedAt: link.createdAt,
          version: (existing?.version ?? 0) + 1,
        });
        await stores.pendingLinks.delete(accountId);
        logger.info('ring account linked', { accountId });
        return { status: 'linked', user, accountId };
      } catch (error) {
        await stores.pendingLinks.unlock(accountId);
        throw error;
      }
    },
  };
}

export type RingLinking = ReturnType<typeof createRingLinking>;
