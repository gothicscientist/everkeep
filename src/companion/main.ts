#!/usr/bin/env node
/**
 * Command line for the PC and NAS program.
 *
 *   start --server https://... --folder <where to save> [--name "Home PC"] [--new-folder]
 *         [--background]   no window: writes to companion.log and never shows a code
 *   pair  (as start) [--open]   connects this computer, then ends
 *   status [--json]
 *   stop     Windows only; elsewhere, end the program itself
 *   unpair   takes this computer off the Everkeep page and forgets the connection
 *
 * `--config <folder>` keeps settings somewhere other than `.everkeep` in the home folder.
 * In a container the same settings come from EVERKEEP_SERVER, EVERKEEP_FOLDER,
 * EVERKEEP_NAME and EVERKEEP_NEW_FOLDER=1.
 */
import { spawn } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMounted } from './folder.js';
import { askStatus, askStop, claimInstance, listenForStop } from './instance.js';
import { fileLog } from './logFile.js';
import { actAsOwner } from './owner.js';
import { run, type Status } from './run.js';
import { SettingsStore } from './settings.js';
import { serverUrl, unpair } from './sync.js';

const { env } = process;

interface Values {
  server?: string;
  folder?: string;
  name?: string;
  'new-folder'?: boolean;
  background?: boolean;
  open?: boolean;
}

/** Opens the page to type the code on, if it really is Everkeep's. */
function openPage(url: string, server: string): void {
  try {
    if (serverUrl(url) !== serverUrl(server)) return;
    const href = new URL(url).href;
    const launch =
      process.platform === 'win32'
        ? [
            join(env.SystemRoot ?? 'C:\\Windows', 'System32\\rundll32.exe'),
            ['url.dll,FileProtocolHandler', href],
          ]
        : process.platform === 'darwin'
          ? ['/usr/bin/open', [href]]
          : undefined;
    if (!launch) return;
    const [program, args] = launch as [string, string[]];
    const child = spawn(program, args, {
      stdio: 'ignore',
      detached: true,
    });
    child.on('error', () => {}); // the address is on the screen too
    child.unref();
  } catch {
    // Not an address: the customer still sees what to do.
  }
}

async function start(home: string, values: Values, pairOnly: boolean): Promise<void> {
  const server = values.server || env.EVERKEEP_SERVER;
  const chosen = values.folder || env.EVERKEEP_FOLDER;
  if (!server || !chosen) {
    throw new Error(`${pairOnly ? 'pair' : 'start'} needs --server and --folder`);
  }
  const folder = resolve(chosen);

  if (env.EVERKEEP_CONTAINER === '1') {
    // Without these, clips or the pairing would vanish with the container.
    for (const needed of [folder, home]) {
      if (!(await isMounted(needed))) throw new Error(`Connect a folder of your NAS to ${needed}`);
    }
    // Or the customer would type a code that cannot be kept.
    await access(home, constants.W_OK).catch(() => {
      throw new Error(`Everkeep cannot write in ${home}. Give it the same owner as ${folder}.`);
    });
  }

  let status: Status = { phase: 'starting', message: 'Starting', folder, saved: 0 };
  const release = await claimInstance(home, () => status);
  if (!release) throw new Error('Everkeep is already running on this computer.');

  const stop = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(name, () => stop.abort());
  }
  const deafen = listenForStop(home, () => stop.abort());
  const write = values.background
    ? fileLog(join(home, 'companion.log'))
    : (line: string) => console.log(line);
  try {
    const connected = await run({
      store: new SettingsStore(home),
      server,
      folder,
      name: values.name || env.EVERKEEP_NAME || hostname(),
      newFolder: values['new-folder'] || env.EVERKEEP_NEW_FOLDER === '1',
      pairing: pairOnly ? 'only' : values.background ? 'never' : undefined,
      signal: stop.signal,
      // A person reads the lines while pairing.
      log: (message) => write(pairOnly ? message : `${new Date().toISOString()} ${message}`),
      onStatus: (next) => (status = next),
      onCode: (code) => values.open && openPage(code.approveUrl, server),
    });
    if (pairOnly && !connected) process.exitCode = 1;
  } catch (error) {
    if (values.background) write(`${new Date().toISOString()} Stopped: ${String(error)}`);
    throw error;
  } finally {
    deafen();
    release();
  }
}

async function showStatus(home: string, json?: boolean): Promise<void> {
  const status = await askStatus(home);
  if (json) {
    console.log(JSON.stringify(status ?? { phase: 'stopped', message: 'Everkeep is not running.' }));
  } else {
    console.log(status?.message ?? 'Everkeep is not running.');
    if (status?.lastSavedAt) {
      console.log(`Last clip saved: ${new Date(status.lastSavedAt).toLocaleString()}`);
    }
  }
  if (status?.phase !== 'saving') process.exitCode = 1;
}

async function forget(home: string): Promise<void> {
  const store = new SettingsStore(home);
  const settings = await store.load();
  const told = settings ? await unpair(settings.server, settings.token) : false;
  await store.forget();
  console.log(
    told
      ? 'This computer is off your Everkeep page.'
      : 'If this computer is still on your Everkeep page, remove it there.',
  );
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      server: { type: 'string' },
      folder: { type: 'string' },
      name: { type: 'string' },
      'new-folder': { type: 'boolean' },
      background: { type: 'boolean' },
      open: { type: 'boolean' },
      config: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  const home = resolve(values.config || env.EVERKEEP_COMPANION_DIR || join(homedir(), '.everkeep'));
  if (env.EVERKEEP_CONTAINER === '1') {
    await actAsOwner([env.EVERKEEP_FOLDER, home].filter((folder) => folder !== undefined));
  }
  switch (positionals[0]) {
    case 'start':
      return start(home, values, false);
    case 'pair':
      return start(home, values, true);
    case 'status':
      return showStatus(home, values.json);
    case 'stop':
      if (!(await askStop(home))) throw new Error('Everkeep is still running.');
      return;
    case 'unpair':
      return forget(home);
    default:
      throw new Error(
        'Use: start or pair --server <address> --folder <folder>, or: status, stop, unpair',
      );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Something went wrong');
  process.exitCode = 1;
});
