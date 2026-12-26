/** Signature check and parsing for Ring's webhooks (payload version 1.1). */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function signatureIsValid(rawBody: Buffer, header: string, hmacKey: string): boolean {
  const expected = Buffer.from(
    `sha256=${createHmac('sha256', hmacKey).update(rawBody).digest('hex')}`,
  );
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export interface RingEvent {
  requestId: string;
  accountId: string;
  type: string;
  eventId: string;
  /** For device events, the device id. */
  source: string;
  subType?: string;
  /** When it happened, or else when Ring told us. Ring's clock, epoch milliseconds. */
  timestamp?: number;
  componentIds?: string[];
  /** Directed subscription ID, for matching an activation to the current list. */
  subscriptionId?: string;
  /** Devices named by a subscription event. */
  deviceIds: string[];
}

/**
 * `meta.time` as epoch milliseconds. Ring writes it in whole seconds, while a link is
 * confirmed to the millisecond. A subscription event has no other time, so it counts as
 * the end of its second: one that follows the link at once must not look older than it.
 */
function sentAt(time: unknown, type: string): number | undefined {
  const at = Date.parse(String(time)) || undefined;
  const wholeSecond = at !== undefined && !/[.,]\d/.test(String(time));
  return wholeSecond && type.startsWith('subscription_') ? at + 999 : at;
}

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Returns undefined for anything that does not look like a Ring event. */
export function parseRingEvent(rawBody: Buffer): RingEvent | undefined {
  let payload: {
    meta?: { time?: unknown; request_id?: unknown; account_id?: unknown };
    data?: {
      id?: unknown;
      type?: unknown;
      attributes?: {
        source?: unknown;
        source_id?: unknown;
        sub_type?: unknown;
        timestamp?: unknown;
        component_ids?: unknown;
      };
      relationships?: { devices?: { data?: unknown } };
    };
  };
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return undefined;
  }

  const requestId = payload?.meta?.request_id;
  const accountId = payload?.meta?.account_id;
  const { id, type, attributes, relationships } = payload?.data ?? {};
  if (!text(requestId) || !text(accountId) || !text(type) || !text(id)) return undefined;

  const devices = relationships?.devices?.data;
  const components = attributes?.component_ids;
  return {
    requestId,
    accountId,
    type,
    eventId: id,
    source: text(attributes?.source) ? attributes.source : '',
    subscriptionId:
      type === 'subscription_activated' && text(attributes?.source_id)
        ? attributes.source_id
        : undefined,
    subType: text(attributes?.sub_type) ? attributes.sub_type : undefined,
    timestamp:
      typeof attributes?.timestamp === 'number'
        ? attributes.timestamp
        : sentAt(payload.meta?.time, type),
    componentIds: Array.isArray(components) ? components.filter(text) : undefined,
    deviceIds: Array.isArray(devices)
      ? devices.flatMap((device: { id?: unknown }) => (text(device?.id) ? [device.id] : []))
      : [],
  };
}
