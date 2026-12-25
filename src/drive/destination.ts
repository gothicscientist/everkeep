/** A customer's Google Drive: keeps the tokens, the folders and the uploads. */
import { createHash } from 'node:crypto';
import { type ClipFile, type Destination, NoDestinationError } from '../backup/destination.js';
import type { TokenCipher } from '../crypto.js';
import type { Logger } from '../log.js';
import type { DriveStore } from '../store/types.js';
import { type DriveApi, DriveError } from './api.js';
import { GoogleAuthError, type GoogleOAuth, type GoogleTokens } from './oauth.js';

const REFRESH_EARLY_MS = 5 * 60_000;
const ROOT = { key: 'root', name: 'Everkeep' };

/** Drive markers are limited to 124 bytes, and Ring ids can be long. */
const marker = (...parts: string[]) =>
  createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 32);

export interface DriveDestinationOptions {
  store: DriveStore;
  cipher: TokenCipher;
  oauth: GoogleOAuth;
  api: DriveApi;
  logger: Logger;
  now?: () => number;
}

export function createDriveDestination(options: DriveDestinationOptions) {
  const { store, cipher, oauth, api, logger } = options;
  const now = options.now ?? Date.now;
  const context = (accountId: string) => `drive:${accountId}`;

  async function put(accountId: string, tokens: GoogleTokens, connectedAt: number) {
    await store.put({
      accountId,
      sealedTokens: cipher.seal(JSON.stringify(tokens), context(accountId)),
      status: 'active',
      connectedAt,
    });
  }

  async function accessToken(accountId: string): Promise<string> {
    const connection = await store.get(accountId);
    if (!connection || connection.status !== 'active') throw new NoDestinationError();
    let tokens = JSON.parse(
      cipher.open(connection.sealedTokens, context(accountId)),
    ) as GoogleTokens;
    if (tokens.accessExpiresAt - now() > REFRESH_EARLY_MS) return tokens.accessToken;

    try {
      tokens = await oauth.refresh(tokens);
    } catch (error) {
      // The customer withdrew access, or the token expired.
      if (error instanceof GoogleAuthError && error.code === 'invalid_grant') {
        await store.put({ ...connection, status: 'needs_reconnect' });
        throw new NoDestinationError();
      }
      throw error;
    }
    await put(accountId, tokens, connection.connectedAt);
    return tokens.accessToken;
  }

  /** Reuses the folder we made before; makes it if the customer removed it. */
  async function folder(
    accountId: string,
    token: string,
    path: ClipFile['folders'],
  ): Promise<string> {
    let parentId: string | undefined;
    for (const { key, name } of path) {
      const value = marker(accountId, key);
      parentId =
        (await api.find(token, 'everkeep_folder', value)) ??
        (await api.createFolder(token, name, parentId, {
          everkeep_folder: value,
        }));
    }
    return parentId!;
  }

  const destination: Destination = {
    async ready(accountId) {
      return (await store.get(accountId))?.status === 'active';
    },

    async save(accountId, file) {
      const token = await accessToken(accountId);
      const value = marker(accountId, file.key);
      const existing = await api.find(token, 'everkeep_clip', value);
      if (existing) return existing;
      const parentId = await folder(accountId, token, [ROOT, ...file.folders]);
      return api.upload(token, {
        name: file.name,
        parentId,
        mimeType: 'video/mp4',
        appProperties: { everkeep_clip: value },
        data: file.data,
      });
    },

    async remove(accountId, fileId) {
      await api.delete(await accessToken(accountId), fileId);
    },
  };

  return {
    ...destination,

    async status(accountId: string): Promise<'none' | 'active' | 'needs_reconnect'> {
      return (await store.get(accountId))?.status ?? 'none';
    },

    /** Called once Google sends the customer back with a code. */
    async connect(accountId: string, code: string): Promise<void> {
      await put(accountId, await oauth.exchangeCode(code), now());
      try {
        // Make the top folder now, so the customer sees something right away.
        await folder(accountId, await accessToken(accountId), [ROOT]);
      } catch (error) {
        if (!(error instanceof DriveError)) throw error;
        logger.error('drive folder not created yet', {
          accountId,
          status: error.httpStatus,
        });
      }
    },

    /** Withdraws our access and forgets the tokens. The customer's files stay theirs. */
    async disconnect(accountId: string): Promise<void> {
      const connection = await store.get(accountId);
      if (!connection) return;
      try {
        const tokens = JSON.parse(
          cipher.open(connection.sealedTokens, context(accountId)),
        ) as GoogleTokens;
        await oauth.revoke(tokens.refreshToken);
      } catch (error) {
        logger.error('google revoke failed', {
          accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
      await store.delete(accountId);
    },
  };
}

export type DriveDestination = ReturnType<typeof createDriveDestination>;
