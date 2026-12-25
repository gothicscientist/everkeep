/** Signed, expiring session cookie. It holds a user id and nothing else. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

const LIFETIME_MS = 30 * 24 * 60 * 60_000;

export function createSessions(secret: string, secure: boolean, now: () => number = Date.now) {
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  // The __Host- prefix is only accepted over HTTPS.
  const name = secure ? '__Host-everkeep' : 'everkeep';
  const sign = (value: string) => createHmac('sha256', secret).update(value).digest('base64url');

  return {
    start(res: Response, userId: string): void {
      const value = `${userId}.${now() + LIFETIME_MS}`;
      res.cookie(name, `${value}.${sign(value)}`, {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: LIFETIME_MS,
      });
    },

    /** Signs this browser out. */
    end(res: Response): void {
      res.clearCookie(name, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
    },

    /** The signed-in user id, or undefined. */
    read(req: Request): string | undefined {
      const cookie = req.headers.cookie
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
      if (!cookie) return undefined;

      const [userId, expires, signature] = decodeURIComponent(
        cookie.slice(name.length + 1),
      ).split('.');
      if (!userId || !expires || !signature) return undefined;
      const expected = Buffer.from(sign(`${userId}.${expires}`));
      const given = Buffer.from(signature);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
      return Number(expires) > now() ? userId : undefined;
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
