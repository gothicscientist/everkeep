/**
 * One running program per settings folder, and a way to ask it how it is doing.
 * Uses a local socket and not a file: nothing stays behind after a crash, and an idle
 * NAS can let its disks sleep.
 */
import { createHash } from 'node:crypto';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Status } from './run.js';

function address(home: string): string {
  const name = `everkeep-${createHash('sha256').update(resolve(home)).digest('hex').slice(0, 16)}`;
  if (process.platform === 'win32') return `\\\\.\\pipe\\${name}`;
  // The leading zero byte keeps it out of the file system. Only Linux has that.
  return process.platform === 'linux' ? `\0${name}` : join(tmpdir(), `${name}.sock`);
}

/** The running program's status, or nothing when none is running. */
export function askStatus(home: string): Promise<Status | undefined> {
  return new Promise((done) => {
    let text = '';
    const socket = connect(address(home));
    socket.setTimeout(5000, () => socket.destroy());
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => (text += chunk));
    socket.on('error', () => {});
    socket.on('close', () => {
      try {
        done(JSON.parse(text) as Status);
      } catch {
        done(undefined);
      }
    });
  });
}

/** Returns a way to stop answering, or nothing when the program already runs. */
export function claimInstance(
  home: string,
  status: () => Status,
): Promise<(() => void) | undefined> {
  return new Promise((done, fail) => {
    const server = createServer((socket) => {
      socket.on('error', () => {});
      socket.end(JSON.stringify(status()));
    });
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') done(undefined);
      else fail(error);
    });
    server.listen(address(home), () => {
      server.unref();
      done(() => server.close());
    });
  });
}
