/**
 * Signed one-click unsubscribe tokens for Everkeep alert emails. They only turn emails
 * off, so they outlive a new Ring link (which ends browser sessions): the link in an
 * email already sent has to keep working. Deleting the account ends them.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type UnsubscribeCategory = 'saving_stopped' | 'camera_offline' | 'monthly_digest' | 'all';

const LIFETIME_MS = 90 * 24 * 60 * 60_000;
const CATEGORIES = new Set<UnsubscribeCategory>([
  'saving_stopped',
  'camera_offline',
  'monthly_digest',
  'all',
]);

export interface UnsubscribePayload {
  userId: string;
  category: UnsubscribeCategory;
}

export function createUnsubscribeTokens(
  secret: string,
  /** Undefined once the customer is gone. */
  generation: (userId: string) => string | undefined,
  now: () => number = Date.now,
) {
  const sign = (body: string) =>
    createHmac('sha256', secret).update(`unsub:${body}`).digest('base64url');

  return {
    issue(userId: string, category: UnsubscribeCategory): string {
      if (!generation(userId)) throw new Error('User not found');
      const payload = Buffer.from(
        JSON.stringify({ u: userId, c: category, exp: now() + LIFETIME_MS }),
      ).toString('base64url');
      return `v1.${payload}.${sign(payload)}`;
    },

    verify(raw: unknown): UnsubscribePayload | undefined {
      if (typeof raw !== 'string') return undefined;
      const [version, payload, sig, extra] = raw.split('.');
      if (version !== 'v1' || !payload || !sig || extra !== undefined) return undefined;
      const expected = Buffer.from(sign(payload));
      const given = Buffer.from(sig);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
      let parsed: { u?: unknown; c?: unknown; exp?: unknown };
      try {
        parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
          u?: unknown;
          c?: unknown;
          exp?: unknown;
        };
      } catch {
        return undefined;
      }
      if (
        typeof parsed.u !== 'string' ||
        typeof parsed.c !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return undefined;
      }
      if (!CATEGORIES.has(parsed.c as UnsubscribeCategory)) return undefined;
      if (!(parsed.exp > now())) return undefined;
      if (!generation(parsed.u)) return undefined;
      return { userId: parsed.u, category: parsed.c as UnsubscribeCategory };
    },
  };
}

export type UnsubscribeTokens = ReturnType<typeof createUnsubscribeTokens>;
