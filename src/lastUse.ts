/**
 * Notes when somebody last used the staging server, which turns itself off when nobody does
 * (`everkeep-idle` in deploy/cloudformation.yaml). Health checks and the strangers who try
 * every new address do not count.
 */
import { writeFile } from 'node:fs/promises';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

const PAUSE_MS = 15_000;

/** A signed-in page, or something sent that was accepted, such as a webhook from Ring. */
function isUse({ method, headers }: IncomingMessage, status: number): boolean {
  if (status >= 400) return false;
  // An open page asks for news by itself, see assets/ui/app.js.
  if (headers['everkeep-version'] !== undefined) return false;
  return headers.cookie !== undefined || (method !== 'GET' && method !== 'HEAD');
}

export function noteLastUse(server: Server, file: string, now: () => number = Date.now): void {
  let noted = -Infinity;
  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    res.once('finish', () => {
      if (!isUse(req, res.statusCode) || now() - noted < PAUSE_MS) return;
      noted = now();
      // Only the time of the file matters. Without it the server stops sooner, which is safe.
      writeFile(file, '').catch(() => {});
    });
  });
}
