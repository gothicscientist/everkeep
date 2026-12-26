import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteLastUse } from '../src/lastUse.js';

describe('when the staging server was last used', () => {
  let folder: string;
  let file: string;
  let server: Server;
  let url: string;
  let clock = 0;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'everkeep-use-'));
    file = join(folder, 'last-use');
    server = createServer((req, res) => {
      res.statusCode = Number(req.url?.slice(1));
      res.end();
    });
    noteLastUse(server, file, () => clock);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => {
    server.closeAllConnections();
    server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it.each([
    ['a signed-in page', 200, { headers: { cookie: 'session=x' } }],
    ['a webhook', 202, { method: 'POST' }],
  ])('is noted for %s', async (_, status, request) => {
    await fetch(`${url}/${status}`, request);
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
  });

  it.each([
    ['a health check', 200, {}],
    ['a stranger who tries addresses', 404, { method: 'POST' }],
    ['a stranger who is refused', 401, { headers: { cookie: 'session=x' } }],
    ['an open page that asks for news by itself', 200, { headers: { cookie: 'session=x', 'everkeep-version': '1' } }],
  ])('is not noted for %s', async (_, status, request) => {
    await fetch(`${url}/${status}`, request);
    await sleep(50);
    expect(existsSync(file)).toBe(false);
  });

  it('is written at most every 15 seconds', async () => {
    const use = () => fetch(`${url}/200`, { method: 'POST' });
    await use();
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    rmSync(file);
    clock += 14_000;
    await use();
    await sleep(50);
    expect(existsSync(file)).toBe(false);
    clock += 1_000;
    await use();
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
  });
});
