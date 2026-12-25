import express, { Router } from 'express';
import type { ReceiptStore } from '../store/types.js';
import type { Queue } from '../webhooks/queue.js';
import { parseRingEvent, type RingEvent, signatureIsValid } from '../webhooks/ringEvent.js';

export interface WebhookRouterDeps {
  hmacKey: string;
  receipts: ReceiptStore;
  queue: Queue<RingEvent>;
}

/** Signatures cover the exact bytes, so the body stays unparsed. */
const raw = express.raw({ type: () => true, limit: '256kb' });
const bytes = (body: unknown): Buffer => (Buffer.isBuffer(body) ? body : Buffer.alloc(0));

export function ringWebhookRouter({ hmacKey, receipts, queue }: WebhookRouterDeps): Router {
  const router = Router();

  router.post('/webhooks/ring', raw, async (req, res) => {
    const body = bytes(req.body);
    if (!signatureIsValid(body, req.get('x-signature') ?? '', hmacKey)) {
      res.status(401).json({ error: 'bad_signature' });
      return;
    }
    const event = parseRingEvent(body);
    if (!event) {
      res.status(400).json({ error: 'bad_payload' });
      return;
    }
    if (await receipts.claim(event.requestId, Date.now())) {
      try {
        await queue.enqueue(event);
      } catch (error) {
        // Let Ring's retry try again.
        await receipts.release(event.requestId);
        throw error;
      }
    }
    res.json({ status: 'ok' });
  });

  return router;
}
