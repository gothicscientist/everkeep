import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

/** Recognises a deleted Ring account without naming it. Only the token key can make a mark. */
export function createDeletionMark(key: Buffer): (accountId: string) => string {
  const markKey = Buffer.from(hkdfSync('sha256', key, '', 'everkeep deletion mark', 32));
  return (accountId) => createHmac('sha256', markKey).update(accountId).digest('hex');
}

/**
 * Encrypts OAuth tokens before they reach a store (AES-256-GCM).
 * `context` binds a ciphertext to its owner, so one customer's encrypted
 * token cannot be swapped into another customer's record.
 */
export interface TokenCipher {
  seal(plaintext: string, context: string): string;
  open(sealed: string, context: string): string;
}

export function createTokenCipher(key: Buffer): TokenCipher {
  if (key.length !== 32) throw new Error('Token encryption key must be 32 bytes');

  return {
    seal(plaintext, context) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(context));
      const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const parts = [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url'));
      return ['v1', ...parts].join('.');
    },

    open(sealed, context) {
      const [version, iv, tag, data] = sealed.split('.');
      if (version !== 'v1' || !iv || !tag || data === undefined) {
        throw new Error('Unreadable encrypted value');
      }
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), {
        authTagLength: 16,
      });
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(data, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    },
  };
}
