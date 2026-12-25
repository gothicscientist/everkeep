/**
 * One running program per settings folder, and a way to ask it how it is doing.
 * Uses a local socket and not a file: nothing stays behind after a crash, and an idle
 * NAS can let its disks sleep.
 */
import { createHash } from 'node:crypto';
import { chmod, mkdir, rm } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import type { Status } from './run.js';

/** macOS sockaddr_un.sun_path limit is 104 bytes including NUL. */
const MAX_UNIX_SOCKET_BYTES = 100;

export function instanceAddress(home: string, purpose = ''): string {
  const resolved = resolve(home);
  const name = `everkeep-${createHash('sha256').update(resolved).digest('hex').slice(0, 16)}${purpose}`;
  if (process.platform === 'win32') return `\\\\.\\pipe\\${name}`;
  // The leading zero byte keeps it out of the file system. Only Linux has that.
  if (process.platform === 'linux') return `\0${name}`;
  // On macOS, launchd and Terminal can have different TMPDIR values; keep the socket inside the
  // 0700 config folder whenever the path fits sun_path.
  const local = join(resolved, `everkeep${purpose}.sock`);
  if (Buffer.byteLength(local) <= MAX_UNIX_SOCKET_BYTES) return local;
  return join(tmpdir(), `${name}.sock`);
}

function isFileSocket(sock: string): boolean {
  return process.platform !== 'win32' && !sock.startsWith('\0');
}

function isSocketLive(sock: string): Promise<boolean> {
  return new Promise((done) => {
    const probe = connect(sock);
    probe.setTimeout(2000, () => probe.destroy());
    probe.once('connect', () => {
      probe.destroy();
      done(true);
    });
    probe.once('error', () => done(false));
  });
}

/** The running program's status, or nothing when none is running. */
export function askStatus(home: string): Promise<Status | undefined> {
  return new Promise((done) => {
    let text = '';
    const socket = connect(instanceAddress(home));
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
  server.listen(instanceAddress(home, '-stop'));
  server.unref();
  return () => server.close();
}

/** Ends the running program. True once none is running. */
export async function askStop(home: string, timeoutMs = 20_000): Promise<boolean> {
  if (process.platform === 'win32') {
    await new Promise<void>((done) => {
      const socket = connect(instanceAddress(home, '-stop'), () => socket.write('stop'));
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
export async function claimInstance(
  home: string,
  status: () => Status,
): Promise<(() => void) | undefined> {
  const sock = instanceAddress(home);
  if (isFileSocket(sock)) {
    await mkdir(dirname(sock), { recursive: true, mode: 0o700 });
  }
  const listenOnce = () =>
    new Promise<(() => void) | 'in_use'>((done, fail) => {
      const server = createServer((socket) => {
        socket.on('error', () => {});
        socket.end(JSON.stringify(status()));
      });
      server.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE') done('in_use');
        else fail(error);
      });
      server.listen(sock, () => {
        server.unref();
        if (isFileSocket(sock)) void chmod(sock, 0o600).catch(() => {});
        done(() => server.close());
      });
    });

  const first = await listenOnce();
  if (first !== 'in_use') return first;
  // A filesystem Unix socket (macOS/BSD) stays on disk after SIGKILL or power loss.
  if (!isFileSocket(sock) || (await isSocketLive(sock))) return undefined;
  await rm(sock, { force: true });
  const retry = await listenOnce();
  return retry === 'in_use' ? undefined : retry;
}
