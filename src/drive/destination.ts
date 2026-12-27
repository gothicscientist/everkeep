/** A customer's Google Drive: keeps the tokens, the folders and the uploads. */
import { createHash } from 'node:crypto';
import { type ClipFile, type Destination, NoDestinationError } from '../backup/destination.js';
import type { TokenCipher } from '../crypto.js';
import type { Logger } from '../log.js';
import type { DriveConnection, DriveStore, ErasureWatch } from '../store/types.js';
import { type DriveApi, DriveError, type DriveFileInfo, type FilePart } from './api.js';
import { GoogleAuthError, type GoogleOAuth, type GoogleTokens } from './oauth.js';

const REFRESH_EARLY_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const ROOT = { key: 'root', name: 'Everkeep' };

/** Our clock and Google's are a day or more apart, or Google did not say what time it is. */
export class ClockError extends Error {
  constructor() {
    super('The clock of this server cannot be trusted');
    this.name = 'ClockError';
  }
}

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
  const inFlight = new Map<string, Promise<string>>();

  const seal = (
    accountId: string,
    tokens: GoogleTokens,
    connectedAt: number,
  ): DriveConnection => ({
    accountId,
    sealedTokens: cipher.seal(JSON.stringify(tokens), context(accountId)),
    status: 'active',
    connectedAt,
  });

  const open = ({ accountId, sealedTokens }: DriveConnection) =>
    JSON.parse(cipher.open(sealedTokens, context(accountId))) as GoogleTokens;

  /** Best effort: once the tokens are gone from here, nobody can use the access. */
  async function withdraw(connection: DriveConnection): Promise<void> {
    try {
      await oauth.revoke(open(connection).refreshToken);
    } catch (error) {
      logger.error('google revoke failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  async function doRefresh(accountId: string, failedToken?: string): Promise<string> {
    const connection = await store.get(accountId);
    if (!connection || connection.status !== 'active') throw new NoDestinationError();
    let tokens = open(connection);
    if (
      tokens.accessExpiresAt - now() > REFRESH_EARLY_MS &&
      (failedToken === undefined || tokens.accessToken !== failedToken)
    ) {
      return tokens.accessToken;
    }

    try {
      tokens = await oauth.refresh(tokens);
    } catch (error) {
      // The customer withdrew access, or the token expired.
      if (error instanceof GoogleAuthError && error.code === 'invalid_grant') {
        await store.replace({ ...connection, status: 'needs_reconnect' }, connection);
        throw new NoDestinationError();
      }
      throw error;
    }
    const refreshed = seal(accountId, tokens, connection.connectedAt);
    // Disconnected or connected anew meanwhile: use the newer active token if still connected.
    if (!(await store.replace(refreshed, connection))) {
      const latest = await store.get(accountId);
      if (!latest || latest.status !== 'active') throw new NoDestinationError();
      const latestTokens = open(latest);
      if (latestTokens.accessExpiresAt <= now()) throw new NoDestinationError();
      return latestTokens.accessToken;
    }
    return tokens.accessToken;
  }

  /** Only one Google token refresh per account runs at a time, avoiding concurrent store races. */
  function refreshToken(accountId: string, failedToken?: string): Promise<string> {
    let running = inFlight.get(accountId);
    if (!running) {
      running = doRefresh(accountId, failedToken).finally(() => inFlight.delete(accountId));
      inFlight.set(accountId, running);
    }
    return running;
  }

  async function accessToken(accountId: string): Promise<string> {
    const connection = await store.get(accountId);
    if (!connection || connection.status !== 'active') throw new NoDestinationError();
    const tokens = open(connection);
    if (tokens.accessExpiresAt - now() > REFRESH_EARLY_MS) return tokens.accessToken;
    return refreshToken(accountId);
  }

  /** Runs a Drive call, forcing one token refresh if Google answers HTTP 401. */
  async function withAccessToken<T>(
    accountId: string,
    call: (token: string) => Promise<T>,
  ): Promise<T> {
    const token = await accessToken(accountId);
    try {
      return await call(token);
    } catch (error) {
      if (!(error instanceof DriveError) || error.httpStatus !== 401) throw error;
      return call(await refreshToken(accountId, token));
    }
  }

  /** Reuses the folder we made before; makes it if the customer removed it. */
  async function folder(
    accountId: string,
    token: string,
    path: ClipFile['folders'],
  ): Promise<string> {
    const levels = path.map(({ key, name }) => ({ name, value: marker(accountId, key) }));
    // Looked up together, made one after another: a new folder needs the one it goes in.
    const found = await Promise.all(
      levels.map(({ value }) => api.find(token, 'everkeep_folder', value)),
    );
    let parentId: string | undefined;
    for (const [index, { name, value }] of levels.entries()) {
      parentId =
        found[index] ??
        (await api.createFolder(token, name, parentId, {
          everkeep_folder: value,
          // The name we gave it, so that we can tell later whether the customer changed it.
          everkeep_name: marker(accountId, name),
        }));
    }
    return parentId!;
  }

  const destination: Destination = {
    async ready(accountId) {
      return (await store.get(accountId))?.status === 'active';
    },

    async save(accountId, file) {
      return withAccessToken(accountId, async (token) => {
        const value = marker(accountId, file.key);
        const existing = await api.find(token, 'everkeep_clip', value);
        if (existing) return existing;
        const parentId = await folder(accountId, token, [ROOT, ...file.folders]);
        // The customer can delete their account while a large clip is on its way.
        if (!(await store.get(accountId))) throw new NoDestinationError();
        return api.upload(token, {
          name: file.name,
          parentId,
          mimeType: 'video/mp4',
          appProperties: { everkeep_clip: value },
          data: file.data,
        });
      });
    },

    async remove(accountId, fileId) {
      await withAccessToken(accountId, (token) => api.delete(token, fileId));
    },
  };

  return {
    ...destination,

    async status(accountId: string): Promise<'none' | 'active' | 'needs_reconnect'> {
      return (await store.get(accountId))?.status ?? 'none';
    },

    /** Called once Google sends the customer back with a code. */
    async connect(accountId: string, code: string, watch: ErasureWatch): Promise<void> {
      const connection = seal(accountId, await oauth.exchangeCode(code), now());
      if (watch.erased(accountId) || !(await store.put(connection))) {
        await withdraw(connection);
        throw new NoDestinationError();
      }
      try {
        // Make the top folder now, so the customer sees something right away.
        await withAccessToken(accountId, (token) => folder(accountId, token, [ROOT]));
      } catch (error) {
        if (error instanceof NoDestinationError || error instanceof GoogleAuthError) throw error;
        // Drive is connected: the first clip makes the folder.
        logger.error('drive folder not created yet', {
          accountId,
          ...(error instanceof DriveError
            ? { status: error.httpStatus }
            : { error: error instanceof Error ? error.name : 'unknown' }),
        });
      }
    },

    /** The customer's own choice. Their files stay, and connecting again uses the same folder. */
    async disconnect(accountId: string): Promise<void> {
      const connection = await store.remove(accountId);
      if (connection) await withdraw(connection);
    },

    /** Saves a file while it still arrives. Its key must be new: nothing is looked up first. */
    async saveParts(
      accountId: string,
      file: Omit<ClipFile, 'data'>,
      parts: AsyncGenerator<FilePart, void>,
    ): Promise<string> {
      // Before anything is made in Drive: a small or a wrong file fails here.
      const first = await parts.next();
      if (first.done) throw new Error('There is no file to save');
      const parentId = await withAccessToken(accountId, (token) =>
        folder(accountId, token, [ROOT, ...file.folders]),
      );
      if (!(await store.get(accountId))) throw new NoDestinationError();
      return api.uploadParts(
        (call) => withAccessToken(accountId, call),
        {
          name: file.name,
          parentId,
          mimeType: 'video/mp4',
          appProperties: { everkeep_clip: marker(accountId, file.key) },
        },
        (async function* () {
          yield first.value;
          yield* parts;
        })(),
      );
    },

    /** What Google knows about a saved file, or undefined if it is gone. */
    async info(accountId: string, fileId: string): Promise<DriveFileInfo | undefined> {
      return withAccessToken(accountId, (token) => api.info(token, fileId));
    },

    /** Reads a saved file piece by piece, so that its size does not matter for our memory. */
    read(
      accountId: string,
      fileId: string,
      bytes: number,
      stop: AbortSignal,
    ): AsyncGenerator<Uint8Array, void> {
      return api.read((call) => withAccessToken(accountId, call), fileId, bytes, stop);
    },

    /** Moves our folder, with every clip in it, to the customer's trash. */
    async trashFolder(accountId: string): Promise<void> {
      await withAccessToken(accountId, async (token) => {
        const id = await api.find(token, 'everkeep_folder', marker(accountId, ROOT.key));
        if (id) await api.trash(token, id);
      });
    },

    /**
     * Whether a saved clip's file is still exactly what we made, where we put it. "keep" for
     * anything that is different or not certain: moved, renamed, edited, somebody else's,
     * not found, or in a folder of ours that was itself moved or renamed. Throws when our
     * clock does not agree with Google's: then no clip is old.
     */
    async checkClipFile(
      accountId: string,
      file: { id: string; name: string; bytes: number; sha256: string; happenedAt: number },
      /**
       * The folders it can be in, from the top. Each level lists the ones that are right. The
       * names only count for a folder from before we wrote down in Drive what we called it.
       */
      levels: ClipFile['folders'][],
    ): Promise<'ours' | 'trashed' | 'keep'> {
      return withAccessToken(accountId, async (token) => {
        const found = await api.entry(token, file.id);
        if (!found) return 'keep';
        if (!(Math.abs(found.answeredAt - now()) < DAY_MS)) throw new ClockError();
        if (found.trashed) return 'trashed';
        const ours =
          found.createdAt > file.happenedAt - DAY_MS &&
          found.createdAt < found.answeredAt + DAY_MS &&
          found.ownedByMe &&
          typeof found.appProperties.everkeep_clip === 'string' &&
          found.name === file.name &&
          found.bytes === file.bytes &&
          found.sha256 === file.sha256.toLowerCase();
        if (!ours) return 'keep';
        let { parents } = found;
        let topId = '';
        for (const level of [[ROOT], ...levels].reverse()) {
          if (parents.length !== 1) return 'keep';
          topId = parents[0]!;
          const parent = await api.entry(token, topId);
          if (parent?.name === undefined) return 'keep';
          const { everkeep_folder: value, everkeep_name: given } = parent.appProperties;
          const right = level.find(({ key }) => marker(accountId, key) === value);
          // Not the name of the camera now: that changes in Ring, and the folder stays as it is.
          const named =
            given === undefined
              ? parent.name === right?.name
              : given === marker(accountId, parent.name);
          if (!right || !named) return 'keep';
          parents = parent.parents;
        }
        // Asked last, so that a folder that moves meanwhile is noticed.
        const inPlace = await api.isAtTop(
          token,
          topId,
          'everkeep_folder',
          marker(accountId, ROOT.key),
        );
        return inPlace ? 'ours' : 'keep';
      });
    },

    /** The customer can take it back for 30 days. Never deletes it for good. */
    async trashClipFile(accountId: string, fileId: string): Promise<void> {
      await withAccessToken(accountId, (token) => api.trash(token, fileId));
    },

    /** Withdraws our access after the account was erased. The files stay the customer's. */
    withdraw,
  };
}

export type DriveDestination = ReturnType<typeof createDriveDestination>;
