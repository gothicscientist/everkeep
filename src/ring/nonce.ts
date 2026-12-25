import { createHmac, timingSafeEqual } from 'node:crypto';

/** How long after Ring made a link it can be used. */
export const LINK_VALID_MS = 600_000;

export function isFreshTimestamp(time: string, now: number): boolean {
  if (!/^\d{13}$/.test(time)) return false;
  const age = now - Number(time);
  return age >= 0 && age <= LINK_VALID_MS;
}

/** Ring's linking nonce: unpadded base64url HMAC-SHA256 of "<time_ms>:<account_id>". */
export function computeNonce(hmacKey: string, time: string, accountId: string): string {
  return createHmac('sha256', hmacKey).update(`${time}:${accountId}`).digest('base64url');
}

export function nonceMatches(
  nonce: string,
  hmacKey: string,
  time: string,
  accountId: string,
): boolean {
  const given = Buffer.from(nonce);
  const expected = Buffer.from(computeNonce(hmacKey, time, accountId));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  const last = local.length > 1 ? local.slice(-1) : '';
  return `${local[0]}***${last}${email.slice(at)}`;
}
