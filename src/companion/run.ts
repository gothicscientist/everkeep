/**
 * Keeps the PC and NAS program going for months without anyone looking at it: pairs
 * when needed, copies what the server offers, waits out trouble and says what is wrong.
 */
import { setTimeout as wait } from 'node:timers/promises';
import {
  checkFolder,
  checkWritable,
  claimFolder,
  FolderError,
  folderError,
  type FolderIssue,
  placeNow,
  placeOf,
  removeUnfinished,
} from './folder.js';
import type { PairStart, SaverState } from './protocol.js';
import type { Settings, SettingsStore } from './settings.js';
import {
  checkPairing,
  CodeExpiredError,
  NotPairedError,
  pair,
  serverUrl,
  syncOnce,
} from './sync.js';

const POLL_MS = 30_000;
const SLOWEST_MS = 10 * 60_000;
/** An unattended computer must not hold a pairing place on the server for ever. */
const MAX_CODES = 3;

const TOLD = {
  missing: 'folder_missing',
  full: 'disk_full',
  read_only: 'read_only',
  failing: 'drive_failing',
} as const satisfies Record<FolderIssue, SaverState>;

export type Phase =
  | 'starting'
  | 'pairing'
  /** Connected. Only when asked to pair and nothing else. */
  | 'paired'
  /** Nobody typed the codes. */
  | 'not_paired'
  /** The customer removed this computer on the Everkeep page. */
  | 'removed'
  | 'saving'
  | 'offline'
  | 'folder_missing'
  | 'folder_full'
  | 'folder_read_only'
  | 'folder_failing';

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
  /**
   * `only` ends once this computer is connected. `never` is for a program without a
   * window: nobody would see its code.
   */
  pairing?: 'only' | 'never';
  signal: AbortSignal;
  log: (message: string) => void;
  onStatus?: (status: Status) => void;
  onCode?: (start: PairStart) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const SET_UP = 'Open "Set up Everkeep" to connect it.';

/** Runs until `signal` stops it. With `pairing: 'only'`, returns whether it is connected. */
export async function run(options: RunOptions): Promise<boolean> {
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

  /**
   * Tells Everkeep what keeps clips from being saved here, so that the customer finds out
   * without looking at this computer. Throws only when the customer removed it.
   */
  async function tell(health: SaverState, token: string): Promise<void> {
    try {
      await checkPairing({ server, token, health, signal, fetch: options.fetch });
    } catch (error) {
      if (error instanceof NotPairedError) throw error;
      // No connection: it is said again the next time.
    }
  }

  /** Nothing more to do until the customer starts the program again. */
  async function rest(): Promise<void> {
    while (!signal.aborted) await sleep(SLOWEST_MS);
  }

  /**
   * The customer chose this folder in the program's settings. Only this writes down its place,
   * so a folder that is somewhere else later was moved, not chosen.
   */
  async function choose(): Promise<Pick<Settings, 'folder' | 'folderId' | 'place'>> {
    const folderId = await claimFolder(folder);
    return { folder, folderId, place: await placeOf(folder).catch(() => undefined) };
  }

  async function connect(): Promise<Settings | undefined> {
    // Windows can be slow to unseal the token just after sign-in, and setup may be running.
    while (options.pairing === 'never' && !signal.aborted) {
      enter('not_paired', `This computer is not connected to Everkeep. ${SET_UP}`);
      await pause();
      const settings = signal.aborted ? undefined : await resume().catch(trouble);
      if (settings) {
        failures = 0;
        return settings;
      }
    }
    for (let codes = 0; codes < MAX_CODES && !signal.aborted; ) {
      try {
        const chosen = await choose(); // before anyone types a code for nothing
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
        const settings = { server, ...chosen, token };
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
    const moved = { ...settings, ...(await choose()) };
    await store.save(moved);
    return moved;
  }

  /** A saved connection may have been removed on the Everkeep page since. */
  async function pairOnly(saved: Settings | undefined): Promise<boolean> {
    let known = saved;
    while (known && !signal.aborted) {
      try {
        await checkPairing({ server, token: known.token, signal, fetch: options.fetch });
        break;
      } catch (error) {
        if (signal.aborted) return false;
        if (error instanceof NotPairedError) {
          await store.forget();
          known = undefined;
        } else {
          trouble(error);
          await pause();
        }
      }
    }
    known ??= await connect();
    if (!known || signal.aborted) return false;
    enter('paired', 'This computer is connected to Everkeep.');
    return true;
  }

  let settings: Settings | undefined;
  while (!signal.aborted) {
    try {
      settings = await resume();
      break;
    } catch (error) {
      if (!(error instanceof FolderError)) throw error;
      trouble(error);
      const known = await store.load().catch(() => undefined);
      // A removed computer finds that out below, once it has a folder.
      if (known?.server === server) await tell(TOLD[error.issue], known.token).catch(() => {});
      await pause();
    }
  }
  if (options.pairing === 'only') return pairOnly(settings);
  settings ??= await connect();
  if (!settings) {
    await rest();
    return false;
  }

  const state = await store.loadState();
  let swept = false;
  while (!signal.aborted) {
    const { folderId, token } = settings;
    /** What Everkeep heard this time round. */
    let told: SaverState | undefined;
    try {
      let health: SaverState = state.unwritable ?? 'ok';
      await checkFolder(folder, folderId).catch((error: unknown) => {
        // `syncOnce` can make room first, and then says so when there is still none.
        if (!(error instanceof FolderError && error.issue === 'full')) throw error;
        health = 'disk_full';
      });
      if (!swept) {
        await removeUnfinished(folder).catch((error: unknown) => {
          // A drive that cannot tidy up may still save clips. If not, the next clip shows it.
          if (folderError(error)) throw error;
        });
      }
      swept = true;
      if (!settings.place) {
        // Chosen before places were written down.
        const place = await placeNow(folder);
        if (place) {
          settings = { ...settings, place };
          await store.save(settings).catch(() => {}); // no reason to stop saving clips
        }
      }
      told = health;
      let waiting = 0;
      let wrote = false;
      await syncOnce({
        server,
        token,
        folder,
        place: settings.place,
        state,
        health,
        signal,
        fetch: options.fetch,
        saveState: (next) => store.saveState(next),
        checkFolder: () => checkFolder(folder, folderId),
        log,
        onContact: (offered) => {
          waiting = offered;
          status.lastContactAt = Date.now();
          enter('saving', `Saving new clips in ${folder}`);
        },
        onWritten: () => (wrote = true),
        onSaved: () => {
          status.saved += 1;
          status.lastSavedAt = Date.now();
          options.onStatus?.({ ...status });
        },
      });
      // Something that was written shows that it works again. With no clip to save, try it.
      if (state.unwritable && (wrote || waiting === 0)) {
        if (!wrote) await checkWritable(folder);
        delete state.unwritable;
        await store.saveState(state).catch(() => {});
      }
      failures = 0;
      await sleep(POLL_MS);
    } catch (thrown) {
      if (signal.aborted) break;
      let error: unknown = thrown;
      const problem = folderError(thrown);
      if (problem) {
        // The check sees a missing folder or a full disk each time. What it does not see is
        // remembered, or Everkeep would hear that all is well until the next clip fails.
        const seen = await checkFolder(folder, folderId).then(() => false, () => true);
        if (!seen && problem.issue !== 'missing') {
          state.unwritable = TOLD[problem.issue];
          await store.saveState(state).catch(() => {});
        }
        const health = TOLD[problem.issue];
        if (health !== told) {
          await tell(health, token).catch((removed: unknown) => {
            error = removed;
          });
        }
      }
      if (signal.aborted) break;
      if (error instanceof NotPairedError) {
        await store.forget();
        enter(
          'removed',
          `This computer was removed from Everkeep. ${
            options.pairing === 'never' ? SET_UP : 'Start Everkeep again to pair it.'
          }`,
        );
        await rest();
        return false;
      }
      trouble(error);
      await pause();
    }
  }
  return true;
}
