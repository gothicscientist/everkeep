/** What the PC and NAS program remembers between starts. */
import { execFile } from 'node:child_process';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { State } from './sync.js';

export interface Settings {
  server: string;
  folder: string;
  /** The folder's marker. */
  folderId: string;
  /** Where the folder really was when the customer chose it. See `placeOf`. */
  place?: string;
  token: string;
}

/** Keeps the sign-in token unreadable outside this user's account on this computer. */
export interface Protector {
  protect(token: string): Promise<string>;
  unprotect(stored: string): Promise<string>;
}

function powershell(script: string, input: string): Promise<string> {
  const program = join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  );
  return new Promise((resolve, reject) => {
    const child = execFile(
      program,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 30_000, windowsHide: true },
      (error, output) => {
        // The error would repeat the command, never the input. Neither helps a customer.
        if (error || !output.trim()) reject(new Error('Windows could not protect the sign-in'));
        else resolve(output.trim());
      },
    );
    child.stdin?.on('error', () => {}); // reported by the callback above
    child.stdin?.end(input); // not an argument: other programs can read those
  });
}

const dpapi = (method: 'Protect' | 'Unprotect') => `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
$result = [Security.Cryptography.ProtectedData]::${method}($bytes, $null, 'CurrentUser')
[Convert]::ToBase64String($result)`;

/** Windows' own protection for a user's secrets. */
export const windowsProtector: Protector = {
  protect: (token) => powershell(dpapi('Protect'), Buffer.from(token).toString('base64')),
  unprotect: async (stored) =>
    Buffer.from(await powershell(dpapi('Unprotect'), stored), 'base64').toString(),
};

type Stored = Omit<Settings, 'token'> & { token?: string; protectedToken?: string };

export class SettingsStore {
  readonly #settings: string;
  readonly #state: string;

  constructor(
    readonly home: string,
    /** Without one, only the file's permissions protect the token. */
    private readonly protector: Protector | undefined = process.platform === 'win32'
      ? windowsProtector
      : undefined,
  ) {
    this.#settings = join(home, 'companion.json');
    this.#state = join(home, 'companion-state.json');
  }

  /** Nothing when this computer has to be paired (again). */
  async load(): Promise<Settings | undefined> {
    const stored = (await this.#read(this.#settings)) as Partial<Stored> | undefined;
    if (!stored?.server || !stored.folder || !stored.folderId) return undefined;
    const { server, folder, folderId, place } = stored;
    let { token } = stored;
    if (stored.protectedToken) {
      if (!this.protector) return undefined;
      // Copied from another computer or user: only pairing again helps.
      token = await this.protector.unprotect(stored.protectedToken).catch(() => undefined);
    }
    return token ? { server, folder, folderId, ...(place && { place }), token } : undefined;
  }

  async save({ token, ...rest }: Settings): Promise<void> {
    const stored: Stored = this.protector
      ? { ...rest, protectedToken: await this.protector.protect(token) }
      : { ...rest, token };
    await this.#write(this.#settings, stored);
  }

  async forget(): Promise<void> {
    await rm(this.#settings, { force: true });
  }

  /** Lost state only means that a clip Ring revises is saved beside the first copy. */
  async loadState(): Promise<State> {
    const state = (await this.#read(this.#state)) as State | undefined;
    return state && typeof state.clips === 'object' && state.clips ? state : { clips: {} };
  }

  saveState(state: State): Promise<void> {
    return this.#write(this.#state, state);
  }

  async #read(path: string): Promise<unknown> {
    try {
      return JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      // A file that a power cut damaged counts as none.
      if (error instanceof SyntaxError) return undefined;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  /** The settings hold the sign-in token, so only this user may read them. */
  async #write(path: string, value: unknown): Promise<void> {
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    const file = await open(`${path}.tmp`, 'w', 0o600);
    try {
      await file.writeFile(JSON.stringify(value));
      await file.sync(); // or a power cut could leave an empty file under the final name
    } finally {
      await file.close();
    }
    await renameSafely(`${path}.tmp`, path);
  }
}

/** Virus scanners and indexers on Windows can hold a file for a moment during replace. */
async function renameSafely(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      const held = ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code!);
      if (process.platform !== 'win32' || !held || attempt === 6) throw error;
      await wait(100 * attempt);
    }
  }
}
