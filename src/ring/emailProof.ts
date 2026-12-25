/**
 * Used only when Ring does not share the customer's email: they type one, and a
 * 6-digit code proves that they can read it. The code is always asked for, so
 * nobody signs in to someone else's account or learns that it exists.
 *
 * The proof is part of the waiting Ring token and goes when that does. Callers
 * hold the token's lock, so tries cannot be counted wrong.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  MAX_EMAIL_PER_HOUR,
  MAX_VERIFY_ATTEMPTS,
  normalizeEmail,
  RESEND_COOLDOWN_MS,
} from '../auth/emailAuth.js';
import type { TokenCipher } from '../crypto.js';
import type { EmailTransport } from '../email/ses.js';
import { renderLinkCodeEmail } from '../email/templates.js';
import type { Logger } from '../log.js';
import { createRateLimit } from '../rateLimit.js';
import type { EmailProof, PendingLink, PendingLinkStore } from '../store/types.js';
import { LINK_VALID_MS } from './nonce.js';

const MAX_SENDS_PER_LINK = 5;
const HOUR_MS = 60 * 60_000;

export interface EmailProofOptions {
  pendingLinks: PendingLinkStore;
  cipher: TokenCipher;
  /** Keys the stored code hashes. */
  secret: string;
  transport?: EmailTransport;
  companyName: string;
  postalAddress: string;
  logger: Logger;
  now: () => number;
}

/** No tries left. `wait` is the number of seconds until a new code can be sent. */
export type CodeSpent = { status: 'code_spent'; email: string; wait: number };

/** Nothing more can be done in the time this link has left. */
export type LinkOver = { status: 'expired' };

export type CodeRequest =
  | CodeSpent
  | LinkOver
  | { status: 'invalid_email' }
  | { status: 'too_many' }
  | { status: 'send_failed'; email: string }
  /** `minutes` is 0 when less than one is left. */
  | { status: 'code_sent'; email: string; minutes: number; again: boolean };

export type CodeCheck =
  | { status: 'proven' }
  | { status: 'none' }
  | CodeSpent
  | LinkOver
  | { status: 'code_wrong'; email: string };

export function createEmailProof(options: EmailProofOptions) {
  const { pendingLinks, cipher, transport, logger, now } = options;
  const allowAddress = createRateLimit(MAX_EMAIL_PER_HOUR, HOUR_MS);

  const context = (accountId: string) => `link-email:${accountId}`;
  const hash = (accountId: string, email: string, code: string) =>
    createHmac('sha256', options.secret)
      .update(`link-code:${accountId}:${email}:${code}`)
      .digest();
  const emailOf = (link: PendingLink) =>
    link.emailProof && cipher.open(link.emailProof.sealedEmail, context(link.accountId));

  function spent(proof: EmailProof, email: string): CodeSpent | LinkOver {
    const ready = proof.sentAt + RESEND_COOLDOWN_MS;
    if (Math.max(ready, now()) >= proof.expiresAt) return { status: 'expired' };
    return { status: 'code_spent', email, wait: Math.max(0, Math.ceil((ready - now()) / 1000)) };
  }

  return {
    /** Without a way to send a code, there is no point in asking for an email. */
    available: transport !== undefined,

    proven(link: PendingLink): string | undefined {
      return link.emailProof?.proven ? emailOf(link) : undefined;
    },

    /** Stores a new code. `send` emails it; call that after the lock is released. */
    async prepare(
      link: PendingLink,
      rawEmail: unknown,
      time: string,
    ): Promise<{ result: CodeRequest; send?: () => Promise<CodeRequest> }> {
      const email = normalizeEmail(rawEmail);
      if (!email) return { result: { status: 'invalid_email' } };
      if (!transport) return { result: { status: 'send_failed', email } };

      const { accountId, sealedTokens } = link;
      const at = now();
      const expiresAt = Number(time) + LINK_VALID_MS;
      const minutes = Math.floor((expiresAt - at) / 60_000);
      const last = link.emailProof;
      if (last && at - last.sentAt < RESEND_COOLDOWN_MS && emailOf(link) === email) {
        // Do not ask for a code that has no tries left.
        return {
          result:
            last.attempts < MAX_VERIFY_ATTEMPTS
              ? { status: 'code_sent', email, minutes, again: true }
              : spent(last, email),
        };
      }
      const sends = (last?.sends ?? 0) + 1;
      if (sends > MAX_SENDS_PER_LINK || !allowAddress(email, at)) {
        return { result: { status: 'too_many' } };
      }

      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const proof = {
        sealedEmail: cipher.seal(email, context(accountId)),
        codeHash: hash(accountId, email, code).toString('hex'),
        expiresAt,
        attempts: 0,
        sends,
        sentAt: at,
      };
      await pendingLinks.setEmailProof(accountId, sealedTokens, proof);

      const result: CodeRequest = { status: 'code_sent', email, minutes, again: false };
      const send = async (): Promise<CodeRequest> => {
        try {
          const { subject, html, text } = renderLinkCodeEmail({
            code,
            expiresMinutes: minutes,
            companyName: options.companyName,
            postalAddress: options.postalAddress,
          });
          await transport.send({ to: email, subject, html, text });
          return result;
        } catch (error) {
          logger.error('link code email failed', {
            accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
          // Nothing arrived, so they can ask again at once.
          await pendingLinks.setEmailProof(accountId, sealedTokens, { ...proof, sentAt: 0 });
          return { status: 'send_failed', email };
        }
      };
      return { result, send };
    },

    async check(link: PendingLink, rawCode: unknown): Promise<CodeCheck> {
      const proof = link.emailProof;
      const email = emailOf(link);
      if (!proof || email === undefined) return { status: 'none' };
      if (proof.proven) return { status: 'proven' };
      if (proof.attempts >= MAX_VERIFY_ATTEMPTS || now() >= proof.expiresAt) {
        return spent(proof, email);
      }
      // A slip that cannot be a code does not use up a try.
      const code = typeof rawCode === 'string' ? rawCode.replace(/[\s-]+/g, '') : '';
      if (!/^\d{6}$/.test(code)) return { status: 'code_wrong', email };

      const right = timingSafeEqual(
        hash(link.accountId, email, code),
        Buffer.from(proof.codeHash, 'hex'),
      );
      const attempts = proof.attempts + 1;
      const saved = await pendingLinks.setEmailProof(link.accountId, link.sealedTokens, {
        ...proof,
        attempts,
        proven: right,
      });
      // Ring sent a newer token meanwhile, which starts without a proof.
      if (!saved) return { status: 'none' };
      if (right) return { status: 'proven' };
      return attempts < MAX_VERIFY_ATTEMPTS ? { status: 'code_wrong', email } : spent(proof, email);
    },
  };
}
