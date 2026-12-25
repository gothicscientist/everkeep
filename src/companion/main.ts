#!/usr/bin/env node
/**
 * Command line for the PC and NAS program.
 *
 *   start --server https://... --folder <where to save> [--name "Home PC"] [--new-folder]
 *   status
 *
 * In a container the same settings come from EVERKEEP_SERVER, EVERKEEP_FOLDER,
 * EVERKEEP_NAME and EVERKEEP_NEW_FOLDER=1.
 */
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMounted } from './folder.js';
import { askStatus, claimInstance } from './instance.js';
import { run, type Status } from './run.js';
import { SettingsStore } from './settings.js';

const { env } = process;
const home = env.EVERKEEP_COMPANION_DIR || join(homedir(), '.everkeep');

async function start(values: {
  server?: string;
  folder?: string;
  name?: string;
  'new-folder'?: boolean;
}): Promise<void> {
  const server = values.server || env.EVERKEEP_SERVER;
  const chosen = values.folder || env.EVERKEEP_FOLDER;
  if (!server || !chosen) throw new Error('start needs --server and --folder');
  const folder = resolve(chosen);

  if (env.EVERKEEP_CONTAINER === '1') {
    // Without these, clips or the pairing would vanish with the container.
    for (const needed of [folder, home]) {
      if (!(await isMounted(needed))) throw new Error(`Connect a folder of your NAS to ${needed}`);
    }
  }

  let status: Status = { phase: 'starting', message: 'Starting', folder, saved: 0 };
  const release = await claimInstance(home, () => status);
  if (!release) throw new Error('Everkeep is already running on this computer.');

  const stop = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(name, () => stop.abort());
  }
  try {
    await run({
      store: new SettingsStore(home),
      server,
      folder,
      name: values.name || env.EVERKEEP_NAME || hostname(),
      newFolder: values['new-folder'] || env.EVERKEEP_NEW_FOLDER === '1',
      signal: stop.signal,
      log: (message) => console.log(`${new Date().toISOString()} ${message}`),
      onStatus: (next) => (status = next),
    });
  } finally {
    release();
  }
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      server: { type: 'string' },
      folder: { type: 'string' },
      name: { type: 'string' },
      'new-folder': { type: 'boolean' },
      json: { type: 'boolean' },
    },
  });
  const [command] = positionals;
  if (command === 'start') return start(values);
  if (command === 'status') {
    const status = await askStatus(home);
    if (values.json) {
      console.log(
        JSON.stringify(status ?? { phase: 'stopped', message: 'Everkeep is not running.' }),
      );
    } else {
      console.log(status?.message ?? 'Everkeep is not running.');
    }
    if (status?.phase !== 'saving') process.exitCode = 1;
    return;
  }
  throw new Error('Use: start --server <address> --folder <folder>, or: status');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Something went wrong');
  process.exitCode = 1;
});
