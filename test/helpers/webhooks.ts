import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { HMAC_KEY } from './setup.js';

export interface EventInput {
  accountId: string;
  type: string;
  requestId?: string;
  attributes?: Record<string, unknown>;
  deviceIds?: string[];
}

/** A payload in Ring's documented 1.1 envelope. */
export function ringPayload(input: EventInput): string {
  return JSON.stringify({
    meta: {
      version: '1.1',
      time: new Date().toISOString(),
      request_id: input.requestId ?? randomUUID(),
      account_id: input.accountId,
    },
    data: {
      id: randomUUID(),
      type: input.type,
      attributes: input.attributes ?? {},
      relationships: {
        devices: { data: (input.deviceIds ?? []).map((id) => ({ type: 'device', id })) },
      },
    },
  });
}

export function sign(body: string, key = HMAC_KEY): string {
  return `sha256=${createHmac('sha256', key).update(body).digest('hex')}`;
}

export function deliver(app: Express, body: string, signature = sign(body)) {
  return request(app)
    .post('/webhooks/ring')
    .set('Content-Type', 'application/json')
    .set('X-Signature', signature)
    .send(body);
}
