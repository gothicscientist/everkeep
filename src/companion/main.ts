#!/usr/bin/env node
/**
 * Command line for the PC and NAS program.
 *
 *   pair --server https://... --folder <where to save> [--name "Home PC"]
 *   run [--once]
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { NotPairedError, pair, serverUrl, type State, syncOnce } from './sync.js';

const POLL_MS = 30_000;

interface Settings {
  server: string;
  folder: string;
  token: string;
}

const home = process.env.EVERKEEP_COMPANION_DIR ?? join(homedir(), '.everkeep');
const settingsFile = join(home, 'companion.json');
const stateFile = join(home, 'companion-state.json');

async function read<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** The settings hold the sign-in token, so only this user may read them. */
async function write(path: string, value: unknown): Promise<void> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  await writeFile(`${path}.tmp`, JSON.stringify(value), { mode: 0o600 });
  await rename(`${path}.tmp`, path);
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      server: { type: 'string' },
      folder: { type: 'string' },
      name: { type: 'string' },
      once: { type: 'boolean' },
    },
  });
  const [command] = positionals;

  if (command === 'pair') {
    if (!values.server || !values.folder) throw new Error('pair needs --server and --folder');
    const server = serverUrl(values.server);
    const folder = resolve(values.folder);
    await mkdir(folder, { recursive: true });
    const token = await pair({
      server,
      name: values.name ?? hostname(),
      show: ({ code, approveUrl }) =>
        console.log(`Open Everkeep (${approveUrl}) and type this code: ${code}`),
    });
    await write(settingsFile, { server, folder, token } satisfies Settings);
    console.log(`Connected. Clips will be saved in ${folder}`);
    return;
  }

  if (command === 'run') {
    const settings = await read<Settings>(settingsFile);
    if (!settings) throw new Error('This computer is not paired yet. Run "pair" first.');
    const state = (await read<State>(stateFile)) ?? { clips: {} };
    for (;;) {
      try {
        await syncOnce({
          ...settings,
          state,
          saveState: (next) => write(stateFile, next),
          log: (message) => console.log(message),
        });
      } catch (error) {
        if (error instanceof NotPairedError || values.once) throw error;
        console.error(error instanceof Error ? error.message : 'Something went wrong');
      }
      if (values.once) return;
      await new Promise((done) => setTimeout(done, POLL_MS));
    }
  }

  throw new Error('Use: pair --server <address> --folder <folder>, or: run [--once]');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Something went wrong');
  process.exitCode = 1;
});
