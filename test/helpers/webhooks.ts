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

/** Ring writes `meta.time` in whole seconds. */
const wholeSeconds = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, 'Z');

/**
 * What Ring documents for each event that the Ring Emulator can send, field by field:
 * device events link to their device instead of listing it, subscription events carry no
 * `timestamp`, and account events have no `relationships`.
 */
export const emulator = {
  account(
    accountId: string,
    type: 'app_integration_added' | 'app_integration_removed',
    at = Date.now(),
  ): string {
    return envelope(accountId, at, type, { source: accountId, source_type: 'users', timestamp: at });
  },
  device(
    accountId: string,
    type:
      | 'device_added'
      | 'device_removed'
      | 'device_online'
      | 'device_offline'
      | 'motion_detected'
      | 'button_press',
    deviceId: string,
    at = Date.now(),
  ): string {
    const attributes = {
      source: deviceId,
      source_type: 'devices',
      timestamp: at,
      ...(type === 'motion_detected' && {
        timestamp_readable: new Date(at).toISOString().slice(0, 19).replace('T', ' '),
        sub_type: 'human',
      }),
    };
    return envelope(accountId, at, type, attributes, {
      devices: { links: { self: `/v1/devices/${deviceId}` } },
    });
  },
  subscription(
    accountId: string,
    type: 'subscription_activated' | 'subscription_deactivated',
    deviceIds: string[],
    { trial = false, at = Date.now(), subscriptionId = randomUUID() }: {
      trial?: boolean;
      at?: number;
      subscriptionId?: string;
    } = {},
  ): string {
    const attributes = {
      source: 'subscriptions',
      source_id: subscriptionId,
      sub_type: trial ? 'trial' : 'paid',
      plan_id: trial ? null : 'plan-1',
      ...(type === 'subscription_activated' && {
        expires_at: wholeSeconds(at + 30 * 24 * 60 * 60_000),
      }),
    };
    return envelope(accountId, at, type, attributes, {
      devices: { data: deviceIds.map((id) => ({ type: 'device', id })) },
      subscriptions: { links: { self: '/v1/accounts/me/subscriptions' } },
    });
  },
};

function envelope(
  accountId: string,
  at: number,
  type: string,
  attributes: object,
  relationships?: object,
): string {
  return JSON.stringify({
    meta: {
      version: '1.1',
      time: wholeSeconds(at),
      request_id: randomUUID(),
      account_id: accountId,
    },
    data: { id: randomUUID(), type, attributes, ...(relationships && { relationships }) },
  });
}
