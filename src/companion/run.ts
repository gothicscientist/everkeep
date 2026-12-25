/**
 * Keeps the PC and NAS program going for months without anyone looking at it: pairs
 * when needed, copies what the server offers, waits out trouble and says what is wrong.
 */
import { setTimeout as wait } from 'node:timers/promises';
import { checkFolder, claimFolder, FolderError, folderError, removeUnfinished } from './folder.js';
import type { PairStart } from './protocol.js';
import type { Settings, SettingsStore } from './settings.js';
import { CodeExpiredError, NotPairedError, pair, serverUrl, syncOnce } from './sync.js';

const POLL_MS = 30_000;
const SLOWEST_MS = 10 * 60_000;
/** An unattended computer must not hold a pairing place on the server for ever. */
const MAX_CODES = 3;

export type Phase =
  | 'starting'
  | 'pairing'
  /** Nobody typed the codes. */
  | 'not_paired'
  /** The customer removed this computer on the Everkeep page. */
  | 'removed'
  | 'saving'
  | 'offline'
  | 'folder_missing'
  | 'folder_full'
  | 'folder_read_only';

export interface Status {
  phase: Phase;
  message: string;
  folder: string;
  /** Since this start. */
  saved: number;
  lastContactAt?: number;
  lastSavedAt?: number;
}

export interface RunOptions {
  store: SettingsStore;
  server: string;
  folder: string;
  name: string;
  /** The customer moved to another folder on purpose. */
  newFolder?: boolean;
  signal: AbortSignal;
  log: (message: string) => void;
  onStatus?: (status: Status) => void;
  onCode?: (start: PairStart) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** Runs until `signal` stops it. */
export async function run(options: RunOptions): Promise<void> {
  const { store, folder, signal, log } = options;
  const server = serverUrl(options.server);
  const sleep =
    options.sleep ?? ((ms: number) => wait(ms, undefined, { signal }).catch(() => undefined));
  const status: Status = { phase: 'starting', message: 'Starting', folder, saved: 0 };

  /** Says something once, not every time it is still so. */
  function enter(phase: Phase, message: string): void {
    const changed = status.message !== message;
    Object.assign(status, { phase, message });
    options.onStatus?.({ ...status });
    if (changed) log(message);
  }

  let failures = 0;
  /** Waits longer each time, so that a server coming back is not hit by everyone at once. */
  async function pause(): Promise<void> {
    failures += 1;
    const longest = Math.min(POLL_MS * 2 ** (failures - 1), SLOWEST_MS);
    await sleep(longest * (0.75 + Math.random() / 4));
  }

  function trouble(error: unknown): void {
    const known = folderError(error);
    if (known) return enter(`folder_${known.issue}`, known.message);
    const already = status.phase === 'offline';
    enter('offline', 'Cannot reach Everkeep. Trying again until it works.');
    if (!already && error instanceof Error) log(`Details: ${error.message}`);
  }

  /** Nothing more to do until the customer starts the program again. */
  async function rest(): Promise<void> {
    while (!signal.aborted) await sleep(SLOWEST_MS);
  }

  async function connect(): Promise<Settings | undefined> {
    for (let codes = 0; codes < MAX_CODES && !signal.aborted; ) {
      try {
        const folderId = await claimFolder(folder); // before anyone types a code for nothing
        const token = await pair({
          server,
          name: options.name,
          signal,
          sleep: options.sleep,
          fetch: options.fetch,
          show: (start) => {
            codes += 1;
            options.onCode?.(start);
            enter('pairing', `Open ${start.approveUrl} and type this code: ${start.code}`);
          },
        });
        const settings = { server, folder, folderId, token };
        await store.save(settings);
        failures = 0;
        return settings;
      } catch (error) {
        if (signal.aborted) return undefined;
        if (error instanceof CodeExpiredError) continue;
        trouble(error);
        await pause();
      }
    }
    if (!signal.aborted) {
      enter('not_paired', 'No code was typed. Start Everkeep again for a new code.');
    }
    return undefined;
  }

  /** The saved connection, if it is for this server. */
  async function resume(): Promise<Settings | undefined> {
    const settings = await store.load();
    if (settings?.server !== server) return undefined;
    if (settings.folder === folder && !options.newFolder) return settings;
    const moved = { ...settings, folder, folderId: await claimFolder(folder) };
    await store.save(moved);
    return moved;
  }

  let settings: Settings | undefined;
  while (!signal.aborted) {
    try {
      settings = await resume();
      break;
    } catch (error) {
      if (!(error instanceof FolderError)) throw error;
      trouble(error);
      await pause();
    }
  }
  settings ??= await connect();
  if (!settings) return rest();

  const state = await store.loadState();
  let swept = false;
  while (!signal.aborted) {
    try {
      const { folderId } = settings;
      await checkFolder(folder, folderId);
      if (!swept) await removeUnfinished(folder);
      swept = true;
      await syncOnce({
        server,
        token: settings.token,
        folder,
        state,
        signal,
        fetch: options.fetch,
        saveState: (next) => store.saveState(next),
        checkFolder: () => checkFolder(folder, folderId),
        log,
        onContact: () => {
          status.lastContactAt = Date.now();
          enter('saving', `Saving new clips in ${folder}`);
        },
        onSaved: () => {
          status.saved += 1;
          status.lastSavedAt = Date.now();
          options.onStatus?.({ ...status });
        },
      });
      failures = 0;
      await sleep(POLL_MS);
    } catch (error) {
      if (signal.aborted) break;
      if (error instanceof NotPairedError) {
        await store.forget();
        enter('removed', 'This computer was removed from Everkeep. Start Everkeep again to pair it.');
        return rest();
      }
      trouble(error);
      await pause();
    }
  }
}
