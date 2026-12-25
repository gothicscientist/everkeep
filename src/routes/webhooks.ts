import express, { Router } from 'express';
import type { StripeBillingAdapter } from '../billing/stripe.js';
import type { Logger } from '../log.js';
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

export function stripeWebhookRouter(billing: StripeBillingAdapter, logger: Logger): Router {
  const router = Router();

  router.post('/webhooks/stripe', raw, async (req, res) => {
    try {
      await billing.handleWebhook(bytes(req.body), req.get('stripe-signature') ?? '');
    } catch (error) {
      if (error instanceof Error && error.name === 'StripeSignatureVerificationError') {
        res.status(400).json({ error: 'bad_signature' });
        return;
      }
      logger.error('stripe webhook failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      res.status(500).json({ error: 'internal_error' }); // Stripe retries
      return;
    }
    res.json({ status: 'ok' });
  });

  return router;
}
