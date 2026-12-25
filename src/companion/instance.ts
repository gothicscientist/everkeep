/**
 * One running program per settings folder, and a way to ask it how it is doing.
 * Uses a local socket and not a file: nothing stays behind after a crash, and an idle
 * NAS can let its disks sleep.
 */
import { createHash } from 'node:crypto';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Status } from './run.js';

function address(home: string, purpose = ''): string {
  const name = `everkeep-${createHash('sha256').update(resolve(home)).digest('hex').slice(0, 16)}${purpose}`;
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

/**
 * Lets setup end the program on Windows, which has no signal for a program without a
 * window. Only this Windows user may write to the pipe. Returns a way to stop listening.
 */
export function listenForStop(home: string, stop: () => void): () => void {
  if (process.platform !== 'win32') return () => {};
  const server = createServer((socket) => {
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('error', () => {});
    socket.once('data', (chunk) => {
      socket.destroy();
      if (chunk.toString() === 'stop') stop();
    });
  });
  server.on('error', () => {}); // setup then ends the process itself
  server.listen(address(home, '-stop'));
  server.unref();
  return () => server.close();
}

/** Ends the running program. True once none is running. */
export async function askStop(home: string, timeoutMs = 20_000): Promise<boolean> {
  if (process.platform === 'win32') {
    await new Promise<void>((done) => {
      const socket = connect(address(home, '-stop'), () => socket.write('stop'));
      socket.setTimeout(5000, () => socket.destroy());
      socket.on('error', () => {});
      socket.on('close', () => done());
      socket.resume();
    });
  }
  const deadline = performance.now() + timeoutMs; // not the clock, which can be set
  while (await askStatus(home)) {
    if (performance.now() >= deadline) return false;
    await wait(200);
  }
  return true;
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
