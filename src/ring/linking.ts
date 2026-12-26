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
import type { RingAuth, RingClient, RingTokens } from './client.js';
import { openTokens, sealTokens } from './connections.js';
import { type CodeRequest, createEmailProof } from './emailProof.js';
import { RingApiError } from './http.js';
import { isFreshTimestamp, maskEmail, nonceMatches } from './nonce.js';

const PENDING_TTL_MS = 15 * 60_000;
const LOCK_TTL_MS = 60_000;
/**
 * Ring fails the link for good when we answer with an error, so a short outage gets a second
 * round of tries (each round is three tries over about 3 seconds).
 */
const OWNER_RETRY_MS = 3_000;
/** Only Ring's own codes get this far, so more than this means something is wrong. */
const MAX_HELD = 500;

export type LinkResult =
  | { status: 'linked'; user: User; accountId: string }
  | { status: 'expired' }
  | { status: 'not_found' }
  | { status: 'busy' }
  /** Ring shares no email. Ask the customer, if `canSend` a code to prove it. */
  | { status: 'email_needed'; canSend: boolean }
  | { status: 'code_wrong'; email: string }
  | CodeRequest;

/** A token Ring gave us while it could not say whose it is. */
interface HeldToken {
  tokens: RingTokens;
  hardwareId: string;
  receivedAt: number;
  /** Open since before Ring issued the token, so no removal is missed. */
  watch: ErasureWatch;
  /** Forgets the token. */
  drop: () => void;
  /** Set while we ask Ring again, so that clicks at the same time share one answer. */
  reading?: Promise<void>;
}

/** Ring may answer the same question later. Not when it refuses the token. */
function isTemporary(error: unknown): boolean {
  if (!(error instanceof RingApiError)) return true;
  return error.httpStatus === 429 || error.httpStatus >= 500;
}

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
  /** The pause before we ask Ring once more whose token it gave. */
  ownerRetryMs?: number;
}

export function createRingLinking(options: LinkingOptions) {
  const { stores, cipher, client, hmacKey, logger } = options;
  const now = options.now ?? Date.now;
  const ownerRetryMs = options.ownerRetryMs ?? OWNER_RETRY_MS;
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
  /**
   * Ring's code works once, so the token is kept for a customer who still reaches the link
   * page, although Ring was told that this try failed. In memory only: a stored token without
   * an owner would be missed by an account deletion.
   */
  const held = new Set<HeldToken>();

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

  /** Notes removals until `end` is called. */
  function openWatch(): Promise<{ watch: ErasureWatch; end: () => void }> {
    return new Promise((resolve, reject) => {
      stores
        .watchErasures((watch) => new Promise<void>((end) => resolve({ watch, end })))
        .catch(reject);
    });
  }

  function hold(token: Omit<HeldToken, 'drop'>, end: () => void): void {
    const timer = setTimeout(() => entry.drop(), PENDING_TTL_MS);
    timer.unref();
    const entry: HeldToken = {
      ...token,
      drop() {
        clearTimeout(timer);
        held.delete(entry);
        end();
      },
    };
    held.add(entry);
  }

  /** Stores a token for the customer to claim, now that Ring has said whose it is. */
  async function keep(
    { tokens, hardwareId, receivedAt, watch }: Omit<HeldToken, 'drop'>,
    { accountId, email }: { accountId: string; email?: string },
  ): Promise<void> {
    await livePending(); // drops expired tokens
    // No waiting between this check and the write.
    if (watch.erased(accountId, tokens.grantedAt)) {
      throw new Error('The account was erased while Ring was answering');
    }
    await stores.pendingLinks.put({
      accountId,
      sealedTokens: sealTokens(cipher, accountId, tokens),
      hardwareId,
      createdAt: receivedAt,
      grantedAt: tokens.grantedAt,
      ...(email && { sealedEmail: cipher.seal(email, emailContext(accountId)) }),
    });
    logger.info('ring token received', { accountId });
  }

  /** Whose token this is, with one more round of tries when Ring fails for a moment. */
  async function askOwner(auth: RingAuth): Promise<{ accountId: string; email?: string }> {
    try {
      return await client.getProfile(auth);
    } catch (error) {
      if (!isTemporary(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, ownerRetryMs));
      return client.getProfile(auth);
    }
  }

  /** Asks Ring again whose token this is. Throws while Ring still cannot say. */
  async function readOwner(token: HeldToken): Promise<void> {
    let profile: { accountId: string; email?: string };
    try {
      profile = await client.getProfile({
        accessToken: token.tokens.accessToken,
        hardwareId: token.hardwareId,
      });
    } catch (error) {
      if (isTemporary(error)) throw error;
      logger.error('ring token dropped', {
        status: error instanceof RingApiError ? error.httpStatus : 0,
      });
      token.drop();
      return;
    }
    const { accountId } = profile;
    const { grantedAt } = token.tokens;
    // They may have started again from the Ring app meanwhile. The newer token wins.
    const connection = await stores.connections.get(accountId);
    const waiting = await reread(accountId);
    const outdated =
      (connection !== undefined && connection.confirmedAt > grantedAt) ||
      (waiting !== undefined && waiting.grantedAt > grantedAt);
    if (!outdated && !token.watch.erased(accountId, grantedAt)) await keep(token, profile);
    // Not after a failed write: the next click can try again.
    token.drop();
  }

  /** Throws when a token is still without an owner: it may be the one asked for. */
  async function readHeld(): Promise<void> {
    const reads = [...held].flatMap((token) => {
      if (now() - token.receivedAt > PENDING_TTL_MS) {
        token.drop();
        return [];
      }
      token.reading ??= readOwner(token).finally(() => {
        token.reading = undefined;
      });
      return [token.reading];
    });
    const failed = (await Promise.allSettled(reads)).find((read) => read.status === 'rejected');
    if (failed) throw failed.reason;
  }

  async function findPending(nonce: string, time: string): Promise<PendingLink | undefined> {
    return (await livePending()).find(({ accountId }) =>
      nonceMatches(nonce, hmacKey, time, accountId),
    );
  }

  /** The waiting token this nonce belongs to. */
  async function matchPending(nonce: string, time: string): Promise<PendingLink | undefined> {
    const match = await findPending(nonce, time);
    if (match || held.size === 0) return match;
    let failure: { error: unknown } | undefined;
    try {
      await readHeld();
    } catch (error) {
      failure = { error };
    }
    const found = await findPending(nonce, time);
    if (!found && failure) throw failure.error;
    return found;
  }

  return {
    /**
     * Token Exchange URL: Ring's code is valid for 60 seconds, and only once. Returns only once
     * the token is stored. Ring must not hear that all is well while a restart could lose it.
     */
    async receiveCode(code: string): Promise<void> {
      const { watch, end } = await openWatch();
      let holding = false;
      try {
        const hardwareId = randomUUID();
        const tokens = await client.exchangeCode(code, hardwareId);
        const token = { tokens, hardwareId, receivedAt: now(), watch };
        let profile: { accountId: string; email?: string };
        try {
          profile = await askOwner({ accessToken: tokens.accessToken, hardwareId });
        } catch (error) {
          if (!isTemporary(error) || held.size >= MAX_HELD) throw error;
          hold(token, end);
          holding = true;
          logger.info('ring token held, owner not known yet', {
            status: error instanceof RingApiError ? error.httpStatus : 0,
          });
          throw error;
        }
        await keep(token, profile);
      } finally {
        if (!holding) end();
      }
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
        if (checked.status !== 'proven') return checked;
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

      const match = await matchPending(nonce, time);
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
