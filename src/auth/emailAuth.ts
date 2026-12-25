/**
 * Returning-customer passwordless email sign-in (6-digit one-time code + magic link).
 *
 * Security properties:
 * - Zero email enumeration: callers cannot distinguish registered vs unknown emails.
 * - Raw codes and magic tokens are never stored; only keyed HMAC-SHA256 digests are persisted.
 * - Single-use atomic consumption + 5-attempt lockout + 10-minute expiry.
 * - Per-email cooldown (45s), per-email hourly cap (5/hr), and per-IP rate limit.
 * - Deleted or unlinked accounts cannot request or complete sign-in.
 */
import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { EmailTransport } from '../email/ses.js';
import { renderSignInEmail } from '../email/templates.js';
import type { Logger } from '../log.js';
import type { Stores } from '../store/types.js';

export const CODE_LIFETIME_MS = 10 * 60_000;
export const RESEND_COOLDOWN_MS = 45_000;
export const MAX_EMAIL_PER_HOUR = 5;
export const MAX_VERIFY_ATTEMPTS = 5;
const IP_WINDOW_MS = 15 * 60_000;
const MAX_IP_PER_WINDOW = 20;
const MAX_VERIFY_IP_PER_WINDOW = 30;
const MAX_IP_TRACKED = 5_000;

export interface EmailAuthDeps {
  stores: Stores;
  secret: string;
  publicBaseUrl: string;
  companyName: string;
  postalAddress: string;
  email?: EmailTransport;
  logger: Logger;
  now?: () => number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length < 3 || trimmed.length > 254 || !EMAIL_RE.test(trimmed)) return undefined;
  return trimmed;
}

export function createEmailAuth(deps: EmailAuthDeps) {
  const now = deps.now ?? Date.now;
  const ipHits = new Map<string, number[]>();
  const verifyIpHits = new Map<string, number[]>();
  /** Emails being handled now, so parallel requests cannot slip past the cooldown. */
  const issuing = new Set<string>();

  const hashCode = (email: string, code: string) =>
    createHmac('sha256', deps.secret).update(`auth-code:${email}:${code}`).digest('hex');

  const hashMagic = (token: string) =>
    createHmac('sha256', deps.secret).update(`auth-magic:${token}`).digest('hex');

  const equalHex = (a: string, b: string): boolean => {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
  };

  function allowBucket(bucket: Map<string, number[]>, ip: string, at: number, limit: number): boolean {
    if (bucket.size > MAX_IP_TRACKED) {
      for (const [key, times] of bucket) {
        const fresh = times.filter((t) => at - t < IP_WINDOW_MS);
        if (fresh.length === 0) bucket.delete(key);
        else bucket.set(key, fresh);
      }
    }
    const recent = (bucket.get(ip) ?? []).filter((t) => at - t < IP_WINDOW_MS);
    if (recent.length >= limit) {
      bucket.set(ip, recent);
      return false;
    }
    recent.push(at);
    bucket.set(ip, recent);
    return true;
  }

  const allowIp = (ip: string, at: number) => allowBucket(ipHits, ip, at, MAX_IP_PER_WINDOW);
  const allowVerifyIp = (ip: string, at: number) =>
    allowBucket(verifyIpHits, ip, at, MAX_VERIFY_IP_PER_WINDOW);

  async function issue(email: string, at: number): Promise<{ accepted: true; sent: boolean }> {
    const user = await deps.stores.users.findByEmail(email);
    if (!user) return { accepted: true, sent: false };

    const links = await deps.stores.connections.listByUser(user.id);
    if (links.length === 0) return { accepted: true, sent: false };

    const stats = await deps.stores.authChallenges.recentStats(email, at - 60 * 60_000);
    if (stats.latestAt !== undefined && at - stats.latestAt < RESEND_COOLDOWN_MS) {
      return { accepted: true, sent: false };
    }
    if (stats.count >= MAX_EMAIL_PER_HOUR) {
      return { accepted: true, sent: false };
    }

    if (!deps.email) {
      deps.logger.error('sign-in email skipped: outbound email not configured');
      return { accepted: true, sent: false };
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const magicToken = randomBytes(32).toString('base64url');
    const created = await deps.stores.authChallenges.create(
      {
        id: randomUUID(),
        userId: user.id,
        email,
        codeHash: hashCode(email, code),
        magicHash: hashMagic(magicToken),
        createdAt: at,
        expiresAt: at + CODE_LIFETIME_MS,
        attempts: 0,
      },
      at,
    );
    if (!created) return { accepted: true, sent: false };

    const magicUrl = `${deps.publicBaseUrl}/auth/magic?token=${encodeURIComponent(magicToken)}`;
    const rendered = renderSignInEmail({
      code,
      magicUrl,
      expiresMinutes: Math.round(CODE_LIFETIME_MS / 60_000),
      companyName: deps.companyName,
      postalAddress: deps.postalAddress,
    });

    try {
      await deps.email.send({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      return { accepted: true, sent: true };
    } catch (error) {
      deps.logger.error('sign-in email send failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      return { accepted: true, sent: false };
    }
  }

  return {
    /**
     * Issues and emails a one-time sign-in code + magic link if `rawEmail` belongs
     * to an existing linked customer and is within rate limits. Always resolves
     * without revealing whether the email is registered.
     */
    async requestSignIn(
      rawEmail: string,
      clientIp = 'unknown',
    ): Promise<{ accepted: boolean; sent: boolean }> {
      const email = normalizeEmail(rawEmail);
      if (!email) return { accepted: false, sent: false };

      const at = now();
      if (!allowIp(clientIp, at)) {
        return { accepted: true, sent: false };
      }

      if (issuing.has(email)) return { accepted: true, sent: false };
      issuing.add(email);
      try {
        return await issue(email, at);
      } finally {
        issuing.delete(email);
      }
    },

    /** Verifies a 6-digit code submitted with the email address. */
    async verifyCode(
      rawEmail: unknown,
      rawCode: unknown,
      clientIp = 'unknown',
    ): Promise<{ ok: true; userId: string } | { ok: false }> {
      const at = now();
      if (!allowVerifyIp(clientIp, at)) return { ok: false };

      const email = normalizeEmail(rawEmail);
      const code = typeof rawCode === 'string' ? rawCode.replace(/[\s-]+/g, '') : '';
      if (!email || !/^\d{6}$/.test(code)) return { ok: false };

      const challenge = await deps.stores.authChallenges.latestActiveByEmail(email, at);
      if (!challenge || challenge.attempts >= MAX_VERIFY_ATTEMPTS) return { ok: false };

      const expected = hashCode(email, code);
      if (!equalHex(expected, challenge.codeHash)) {
        await deps.stores.authChallenges.recordFailure(challenge.id, at, MAX_VERIFY_ATTEMPTS);
        return { ok: false };
      }

      const consumed = await deps.stores.authChallenges.consume(
        challenge.id,
        at,
        MAX_VERIFY_ATTEMPTS,
      );
      if (!consumed) return { ok: false };

      const user = await deps.stores.users.findById(challenge.userId);
      if (!user) return { ok: false };
      const links = await deps.stores.connections.listByUser(user.id);
      if (links.length === 0) return { ok: false };

      return { ok: true, userId: user.id };
    },

    /** Verifies and atomically consumes a one-time magic link token. */
    async verifyMagicToken(
      rawToken: unknown,
      clientIp = 'unknown',
    ): Promise<{ ok: true; userId: string } | { ok: false }> {
      const at = now();
      if (!allowVerifyIp(clientIp, at)) return { ok: false };

      const token = typeof rawToken === 'string' ? rawToken.trim() : '';
      if (token.length < 20 || token.length > 200 || !/^[A-Za-z0-9_-]+$/.test(token)) {
        return { ok: false };
      }
      const challenge = await deps.stores.authChallenges.findActiveByMagicHash(hashMagic(token), at);
      if (!challenge || challenge.attempts >= MAX_VERIFY_ATTEMPTS) return { ok: false };

      const consumed = await deps.stores.authChallenges.consume(
        challenge.id,
        at,
        MAX_VERIFY_ATTEMPTS,
      );
      if (!consumed) return { ok: false };

      const user = await deps.stores.users.findById(challenge.userId);
      if (!user) return { ok: false };
      const links = await deps.stores.connections.listByUser(user.id);
      if (links.length === 0) return { ok: false };

      return { ok: true, userId: user.id };
    },
  };
}

export type EmailAuth = ReturnType<typeof createEmailAuth>;
