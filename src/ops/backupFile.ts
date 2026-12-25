/**
 * An encrypted copy of the database file.
 *
 * Layout: magic, 32-byte salt, AES-256-GCM ciphertext, 16-byte tag. Every file has
 * its own key, derived from the token key and the salt, so opening one needs the
 * same key (or AWS KMS) as the live database.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('EVERKEEP-BACKUP-1\n');
const SALT_BYTES = 32;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + SALT_BYTES;

function derive(key: Buffer, salt: Buffer): { fileKey: Buffer; iv: Buffer } {
  if (key.length !== 32) throw new Error('The encryption key must be 32 bytes');
  const bytes = Buffer.from(hkdfSync('sha256', key, salt, 'everkeep database backup', 44));
  return { fileKey: bytes.subarray(0, 32), iv: bytes.subarray(32) };
}

export async function encryptFile(from: string, to: string, key: Buffer): Promise<void> {
  const salt = randomBytes(SALT_BYTES);
  const header = Buffer.concat([MAGIC, salt]);
  const { fileKey, iv } = derive(key, salt);
  const cipher = createCipheriv('aes-256-gcm', fileKey, iv).setAAD(header);
  await pipeline(
    createReadStream(from),
    async function* (source: AsyncIterable<Buffer>) {
      yield header;
      for await (const chunk of source) yield cipher.update(chunk);
      yield cipher.final();
      yield cipher.getAuthTag();
    },
    createWriteStream(to, { mode: 0o600, flags: 'wx', flush: true }),
  );
}

/** Throws unless every byte is as it was written. Do not use `to` before it returns. */
export async function decryptFile(from: string, to: string, key: Buffer): Promise<void> {
  const file = await open(from);
  let header: Buffer;
  let tag: Buffer;
  let end: number;
  try {
    const { size } = await file.stat();
    end = size - TAG_BYTES;
    header = Buffer.alloc(HEADER_BYTES);
    tag = Buffer.alloc(TAG_BYTES);
    if (end > HEADER_BYTES) {
      await file.read(header, 0, HEADER_BYTES, 0);
      await file.read(tag, 0, TAG_BYTES, end);
    }
  } finally {
    await file.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('This is not an Everkeep database backup');
  }
  const { fileKey, iv } = derive(key, header.subarray(MAGIC.length));
  const decipher = createDecipheriv('aes-256-gcm', fileKey, iv).setAAD(header).setAuthTag(tag);
  try {
    await pipeline(
      createReadStream(from, { start: HEADER_BYTES, end: end - 1 }),
      async function* (source: AsyncIterable<Buffer>) {
        for await (const chunk of source) yield decipher.update(chunk);
        try {
          yield decipher.final();
        } catch {
          throw new Error('The backup is damaged, or was made with another key');
        }
      },
      createWriteStream(to, { mode: 0o600, flags: 'wx', flush: true }),
    );
  } catch (error) {
    // Never leave unauthenticated plaintext on disk if GCM verification or I/O fails.
    await rm(to, { force: true });
    throw error;
  }
}
