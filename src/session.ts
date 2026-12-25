/** Signed, expiring session cookie. A new login generation revokes older cookies. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

const LIFETIME_MS = 30 * 24 * 60 * 60_000;

export function createSessions(secret: string, secure: boolean, generation: (id: string) => string | undefined, now: () => number = Date.now) {
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  // The __Host- prefix is only accepted over HTTPS.
  const name = secure ? '__Host-everkeep' : 'everkeep';
  const sign = (value: string) => createHmac('sha256', secret).update(value).digest('base64url');

  return {
    start(res: Response, userId: string): void {
      const current = generation(userId);
      if (!current) throw new Error('Login expired');
      const value = `${userId}.${current}.${now() + LIFETIME_MS}`;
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
    read(req: Request, allowDeleted = false): string | undefined {
      const cookie = req.headers.cookie
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
      if (!cookie) return undefined;

      let raw: string;
      try {
        raw = decodeURIComponent(cookie.slice(name.length + 1));
      } catch {
        return undefined;
      }
      const [userId, login, expires, signature, extra] = raw.split('.');
      if (!userId || !login || !expires || !signature || extra !== undefined) return undefined;
      const expected = Buffer.from(sign(`${userId}.${login}.${expires}`));
      const given = Buffer.from(signature);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
      if (!(Number(expires) > now())) return undefined;
      const current = generation(userId);
      return current === login || (allowDeleted && current === undefined) ? userId : undefined;
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
