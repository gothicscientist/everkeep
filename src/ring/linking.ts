/** One-way account linking: hold Ring's token, then match it to the nonce. */
import { randomUUID } from 'node:crypto';
import {
  IP_WINDOW_MS,
  MAX_IP_PER_WINDOW,
  MAX_VERIFY_IP_PER_WINDOW,
} from '../auth/emailAuth.js';
import type { TokenCipher } from '../crypto.js';
import type { EmailTransport } from '../email/ses.js';
import type { Logger } from '../log.js';
import { createRateLimit } from '../rateLimit.js';
import type { ErasureWatch, PendingLink, Stores, User } from '../store/types.js';
import type { RingAuth, RingClient } from './client.js';
import { openTokens, sealTokens } from './connections.js';
import { type CodeRequest, createEmailProof } from './emailProof.js';
import { RingApiError } from './http.js';
import { isFreshTimestamp, maskEmail, nonceMatches } from './nonce.js';

const PENDING_TTL_MS = 15 * 60_000;
const LOCK_TTL_MS = 60_000;

export type LinkResult =
  | { status: 'linked'; user: User; accountId: string }
  | { status: 'expired' }
  | { status: 'not_found' }
  | { status: 'busy' }
  /** Ring shares no email. Ask the customer, if `canSend` a code to prove it. */
  | { status: 'email_needed'; canSend: boolean }
  | { status: 'code_wrong'; email: string; spent: boolean }
  | CodeRequest;

export interface LinkingOptions {
  stores: Stores;
  cipher: TokenCipher;
  client: RingClient;
  hmacKey: string;
  /** For the code that proves a typed email. */
  email: {
    transport?: EmailTransport;
    secret: string;
    companyName: string;
    postalAddress: string;
  };
  logger: Logger;
  now?: () => number;
}

export function createRingLinking(options: LinkingOptions) {
  const { stores, cipher, client, hmacKey, logger } = options;
  const now = options.now ?? Date.now;
  const emailProof = createEmailProof({
    ...options.email,
    pendingLinks: stores.pendingLinks,
    cipher,
    logger,
    now,
  });
  const allowCodeRequest = createRateLimit(MAX_IP_PER_WINDOW, IP_WINDOW_MS);
  const allowCodeTry = createRateLimit(MAX_VERIFY_IP_PER_WINDOW, IP_WINDOW_MS);
  const emailContext = (accountId: string) => `ring-email:${accountId}`;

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
        const { accountId, email } = await client.getProfile({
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
          ...(email && { sealedEmail: cipher.seal(email, emailContext(accountId)) }),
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
      return withLink(nonce, time, finish);
    },

    /** Emails a code to a typed address. Only when Ring shares no email. */
    async requestEmailCode(
      nonce: string,
      time: string,
      email: unknown,
      ip: string,
    ): Promise<LinkResult> {
      let send: (() => Promise<CodeRequest>) | undefined;
      const result = await withLink(nonce, time, async (watch, link) => {
        if (await emailOnRecord(link)) return finish(watch, link, nonce, time);
        if (!allowCodeRequest(ip, now())) return { status: 'too_many' };
        const prepared = await emailProof.prepare(link, email, time);
        send = prepared.send;
        return prepared.result;
      });
      // The lock is released: an email can take longer than it lasts.
      return send ? send() : result;
    },

    /** Finishes the link once the code proves the typed address. */
    confirmEmail(nonce: string, time: string, code: unknown, ip: string): Promise<LinkResult> {
      return withLink(nonce, time, async (watch, link) => {
        if (await emailOnRecord(link)) return finish(watch, link, nonce, time);
        if (!allowCodeTry(ip, now())) return { status: 'too_many' };
        const checked = await emailProof.check(link, code);
        if (checked.status === 'none') {
          return { status: 'email_needed', canSend: emailProof.available };
        }
        if (checked.status === 'code_wrong') return checked;
        const proven = await reread(link.accountId);
        return proven ? finish(watch, proven, nonce, time) : { status: 'not_found' };
      });
    },
  };

  async function reread(accountId: string): Promise<PendingLink | undefined> {
    return (await stores.pendingLinks.list()).find((link) => link.accountId === accountId);
  }

  /** Runs `work` on the link that belongs to the nonce, one request at a time. */
  function withLink(
    nonce: string,
    time: string,
    work: (watch: ErasureWatch, link: PendingLink, nonce: string, time: string) => Promise<LinkResult>,
  ): Promise<LinkResult> {
    return stores.watchErasures(async (watch) => {
      if (!isFreshTimestamp(time, now())) return { status: 'expired' };

      const match = (await livePending()).find((candidate) =>
        nonceMatches(nonce, hmacKey, time, candidate.accountId),
      );
      if (!match) return { status: 'not_found' };
      const { accountId } = match;
      if (!(await stores.pendingLinks.lock(accountId, now(), LOCK_TTL_MS))) {
        return { status: 'busy' };
      }
      try {
        // A request that just ended may have changed it, such as the tries left.
        const link = await reread(accountId);
        return link ? await work(watch, link, nonce, time) : { status: 'not_found' };
      } finally {
        await stores.pendingLinks.unlock(accountId);
      }
    });
  }

  /** An email we can trust without asking Ring now. */
  async function emailOnRecord(link: PendingLink): Promise<string | undefined> {
    const { accountId, sealedEmail } = link;
    const proven = emailProof.proven(link);
    if (proven) return proven;
    if (sealedEmail) return cipher.open(sealedEmail, emailContext(accountId));
    // Linking again: this Ring account already belongs to a customer.
    const connection = await stores.connections.get(accountId);
    return connection && (await stores.users.findById(connection.userId))?.email;
  }

  async function identify(link: PendingLink, auth: RingAuth): Promise<string | undefined> {
    const proven = emailProof.proven(link);
    if (proven) return proven;
    try {
      const profile = await client.getProfile(auth);
      if (profile.accountId === link.accountId && profile.email) return profile.email;
    } catch (error) {
      // Ring no longer accepts the token, so the next steps cannot work either.
      if (error instanceof RingApiError && error.httpStatus === 401) throw error;
      logger.info('ring profile unavailable while linking', {
        accountId: link.accountId,
        status: error instanceof RingApiError ? error.httpStatus : 0,
      });
    }
    return emailOnRecord(link);
  }

  async function finish(
    watch: ErasureWatch,
    link: PendingLink,
    nonce: string,
    time: string,
  ): Promise<LinkResult> {
    const { accountId, hardwareId } = link;
    const tokens = openTokens(cipher, accountId, link.sealedTokens);
    const auth = { accessToken: tokens.accessToken, hardwareId };
    const email = await identify(link, auth);
    if (!email) return { status: 'email_needed', canSend: emailProof.available };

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
  }
}

export type RingLinking = ReturnType<typeof createRingLinking>;
