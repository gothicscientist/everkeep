/**
 * How long a request may take to arrive. Node has one limit for the whole server, 5
 * minutes, and a 250 MB video needs longer than that on a connection below 7 Mbps.
 * Everything else keeps the 5 minutes, so slow requests cannot pile up.
 */
import type { IncomingMessage, Server } from 'node:http';

const USUAL_MS = 5 * 60_000;
const LONG_MS = 60 * 60_000;

const long = new WeakSet<IncomingMessage>();

/** For a signed-in customer who sends a video. */
export function allowLongRequest(req: IncomingMessage): void {
  long.add(req);
}

export function limitRequestTime(server: Server, usualMs = USUAL_MS, longMs = LONG_MS): void {
  server.requestTimeout = longMs;
  server.on('request', (req: IncomingMessage) => {
    const timer = setTimeout(() => {
      // Complete means that all of it arrived: the answer, such as a ZIP, may take longer.
      if (!req.complete && !long.has(req)) req.socket.destroy();
    }, usualMs);
    timer.unref();
    req.once('close', () => clearTimeout(timer));
  });
}
