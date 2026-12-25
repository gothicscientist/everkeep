import { isIP } from 'node:net';
import { parseRetryAfterMs, RingApiError, type RingFetch, type RingRequest } from './http.js';

export interface RingTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  accessExpiresAt: number;
  /** When Ring issued them, on Ring's clock. Epoch milliseconds. */
  grantedAt: number;
}

export interface RingAuth {
  accessToken: string;
  hardwareId: string;
}

export interface RingSubscription {
  status: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  deviceIds: string[];
  locationIds: string[];
}

export interface RingDevice {
  id: string;
  /** The name the customer gave it in Ring. */
  name: string;
  locationId?: string;
  /** False for sensors, which Ring lists next to cameras. Undefined when Ring did not say. */
  camera?: boolean;
  /** Undefined when Ring did not say. */
  online?: boolean;
  encrypted?: boolean;
  /** True only when Ring said motion detection is off for the whole device. */
  motionOff?: boolean;
  /** The camera modules of a multi-camera device. */
  components?: { id: string; name: string }[];
}

export interface RingHistoryEvent {
  id: string;
  /** Epoch milliseconds. `start` moves earlier once the pre-roll video arrives. */
  start: number;
  end: number;
  prerollOffset: number | null;
}

export interface ClipRequest {
  start: number;
  /** Milliseconds, at most 15 minutes. */
  duration: number;
  /** Required on multi-camera devices. */
  componentId?: string;
}

export interface PictureRequest {
  /** Epoch milliseconds, within the past 180 days. */
  at: number;
  /** Required on multi-camera devices. */
  componentId?: string;
}

export interface RingClip {
  data: Buffer;
  /** Ring could only return part of the range. */
  partial: boolean;
}

function relatedIds(relation: unknown): string[] {
  const data = (relation as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((item: { id?: unknown }) => (typeof item?.id === 'string' ? [item.id] : []));
}

interface DeviceResource {
  id?: unknown;
  attributes?: { name?: unknown };
  relationships?: Record<string, { data?: { type?: unknown; id?: unknown } } | undefined>;
}

/** Fields of the related resources we read. Any of them can be null or missing. */
interface DeviceDetails {
  online?: unknown;
  e2e_encryption?: { enabled?: unknown } | null;
  /** Unlike the one above, this is the text "on" or "off", and null on sensors. */
  motion_detection?: { enabled?: unknown } | null;
  video?: { codecs?: unknown } | null;
  components?: { items?: unknown } | null;
}

function toDevice(item: DeviceResource, included: Map<string, DeviceDetails>): RingDevice[] {
  if (typeof item.id !== 'string') return [];
  const related = (name: string) => {
    const ref = item.relationships?.[name]?.data;
    return included.get(`${String(ref?.type)}|${String(ref?.id)}`);
  };
  const name = item.attributes?.name;
  const locationId = item.relationships?.location?.data?.id;
  const online = related('status')?.online;
  const encrypted = related('configurations')?.e2e_encryption?.enabled;
  const capabilities = related('capabilities');
  const codecs = capabilities?.video?.codecs;
  const modules = capabilities?.components?.items;
  const components = Array.isArray(modules)
    ? modules.flatMap((module: Record<string, unknown> | null) =>
        module?.component_type === 'lens' &&
        typeof module.component_id === 'string' &&
        typeof module.component_name === 'string'
          ? [{ id: module.component_id, name: module.component_name }]
          : [],
      )
    : [];
  return [
    {
      id: item.id,
      name: typeof name === 'string' && name ? name : 'Ring camera',
      locationId: typeof locationId === 'string' ? locationId : undefined,
      // Only video proves a camera: sensors share the other capabilities.
      camera:
        capabilities && (components.length > 0 || (Array.isArray(codecs) && codecs.length > 0)),
      online: typeof online === 'boolean' ? online : undefined,
      encrypted: typeof encrypted === 'boolean' ? encrypted : undefined,
      // With several camera modules, the setting describes only one of them.
      motionOff:
        components.length === 0 &&
        related('configurations')?.motion_detection?.enabled === 'off',
      components: components.length > 0 ? components : undefined,
    },
  ];
}

export interface RingClientOptions {
  clientId: string;
  clientSecret: string;
  tokenUrl: string;
  apiBaseUrl: string;
  http: RingFetch;
  now?: () => number;
  maxClipBytes?: number;
  maxPictureBytes?: number;
}

const DEFAULT_MAX_CLIP_BYTES = 512 * 1024 * 1024;
/** Every page counts towards Ring's request limit. */
const MAX_HISTORY_PAGES = 10;
const DEFAULT_MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/** Blocks loopback, link-local (including AWS IMDS), private, and single-label internal redirect targets. */
function isBlockedRedirectHost(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const [a = 0, b = 0] = host.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (ipVersion === 6) {
    return (
      host.startsWith('::') ||
      host.startsWith('64:ff9b:') ||
      host.startsWith('100::') ||
      host.startsWith('2001:db8:') ||
      /^f[cd]/i.test(host) ||
      /^fe[89ab]/i.test(host) ||
      /^ff/i.test(host) ||
      /^0+:0+:0+:0+:0+:0+:0+:[01]$/i.test(host)
    );
  }
  return !host.includes('.');
}

/** Reads a media body into memory up to `maxBytes`, aborting if larger so one file cannot OOM the server. */
async function readBoundedMedia(
  response: Response,
  maxBytes: number,
  operation: string,
): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new Error(`Ring ${operation} exceeded ${maxBytes} bytes`);
  }
  if (!response.body) {
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw new Error(`Ring ${operation} exceeded ${maxBytes} bytes`);
    return data;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Ring ${operation} exceeded ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function createRingClient(options: RingClientOptions) {
  const now = options.now ?? Date.now;
  const maxClipBytes = options.maxClipBytes ?? DEFAULT_MAX_CLIP_BYTES;
  const maxPictureBytes = options.maxPictureBytes ?? DEFAULT_MAX_PICTURE_BYTES;
  const integrationsUrl = `${options.apiBaseUrl}/v1/accounts/me/app-integrations`;

  function apiError(operation: string, response: Response): RingApiError {
    const retryAfterMs =
      response.status === 429 || response.status === 503
        ? parseRetryAfterMs(response.headers.get('retry-after'), now())
        : undefined;
    return new RingApiError(operation, response.status, retryAfterMs);
  }

  async function request(details: RingRequest): Promise<Response> {
    const response = await options.http(details);
    if (!response.ok) {
      await response.body?.cancel();
      throw apiError(details.operation, response);
    }
    return response;
  }

  const call = async (details: RingRequest): Promise<unknown> => (await request(details)).json();

  async function requestTokens(
    operation: string,
    hardwareId: string,
    grant: Record<string, string>,
  ): Promise<RingTokens> {
    const response = await request({
      operation,
      method: 'POST',
      url: options.tokenUrl,
      hardwareId,
      form: {
        ...grant,
        client_id: options.clientId,
        client_secret: options.clientSecret,
      },
    });
    const body = (await response.json()) as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
    };

    const { access_token, refresh_token, expires_in } = body;
    if (
      typeof access_token !== 'string' ||
      typeof refresh_token !== 'string' ||
      typeof expires_in !== 'number'
    ) {
      throw new Error(`Ring ${operation} returned an unexpected body`);
    }
    return {
      accessToken: access_token,
      refreshToken: refresh_token,
      accessExpiresAt: now() + expires_in * 1000,
      grantedAt: Date.parse(response.headers.get('date') ?? '') || now(),
    };
  }

  /** Ring answers media requests with a redirect to a short-lived download link. */
  async function openMedia(
    operation: string,
    auth: RingAuth,
    path: string,
    json: object,
    timeoutMs: number,
  ): Promise<Response> {
    const redirect = await options.http({
      operation,
      method: 'POST',
      url: `${options.apiBaseUrl}/v1/devices/${path}`,
      ...auth,
      json,
    });
    if (redirect.status !== 303) {
      await redirect.body?.cancel();
      throw apiError(operation, redirect);
    }
    const location = redirect.headers.get('location');
    await redirect.body?.cancel();
    let target: URL;
    try {
      target = new URL(location ?? '');
    } catch {
      throw new Error(`Ring ${operation} returned an unexpected redirect`);
    }
    if (
      target.protocol !== 'https:' ||
      target.username ||
      target.password ||
      target.hash ||
      isBlockedRedirectHost(target.hostname)
    ) {
      throw new Error(`Ring ${operation} returned an unexpected redirect`);
    }

    // The link carries its own authorization: never send it our token.
    const response = await options.http({
      operation,
      method: 'GET',
      url: target.toString(),
      hardwareId: auth.hardwareId,
      timeoutMs,
    });
    if (response.status !== 200 && response.status !== 206) {
      await response.body?.cancel();
      throw apiError(operation, response);
    }
    return response;
  }

  async function eventPage(
    auth: RingAuth,
    deviceId: string,
    eventType: 'motion' | 'ding',
    key?: string,
  ): Promise<{ events: RingHistoryEvent[]; next?: string }> {
    // Ring's link to the next page holds only its key, so the filter is sent again.
    const query = new URLSearchParams({ event_types: eventType, ...(key && { 'page[key]': key }) });
    const body = (await call({
      operation: 'event history read',
      method: 'GET',
      url: `${options.apiBaseUrl}/v1/history/devices/${encodeURIComponent(deviceId)}/events?${query}`,
      ...auth,
    })) as {
      data?: {
        id?: unknown;
        attributes?: { start?: unknown; end?: unknown; preroll_offset?: unknown };
      }[];
      links?: { next?: unknown } | null;
    };

    if (!Array.isArray(body.data)) {
      throw new Error('Ring event history read returned an unexpected body');
    }
    const events = body.data.flatMap(({ id, attributes }) => {
      const { start, end, preroll_offset } = attributes ?? {};
      if (typeof id !== 'string' || typeof start !== 'number' || typeof end !== 'number') {
        return [];
      }
      const prerollOffset = typeof preroll_offset === 'number' ? preroll_offset : null;
      return [{ id, start, end, prerollOffset }];
    });
    // Only the key is used, so the link cannot send our token anywhere else.
    const link = typeof body.links?.next === 'string' ? body.links.next : '';
    // The key is a time, so a bare + in it is a time zone and not a space.
    const nextQuery = link.slice(link.indexOf('?') + 1).replaceAll('+', '%2B');
    const next = new URLSearchParams(nextQuery).get('page[key]');
    return { events, next: next ?? undefined };
  }

  const module = (componentId?: string) =>
    componentId && { components: [{ component_id: componentId }] };

  /** No audio is requested. */
  async function openClip(
    auth: RingAuth,
    deviceId: string,
    clip: ClipRequest,
    timeoutMs = 5 * 60_000,
  ): Promise<{ response: Response; partial: boolean }> {
    const response = await openMedia(
      'media download',
      auth,
      `${encodeURIComponent(deviceId)}/media/video/download`,
      { timestamp: clip.start, duration: clip.duration, ...module(clip.componentId) },
      timeoutMs,
    );
    return { response, partial: response.status === 206 };
  }

  return {
    openClip,

    exchangeCode(code: string, hardwareId: string): Promise<RingTokens> {
      return requestTokens('code exchange', hardwareId, {
        grant_type: 'authorization_code',
        code,
      });
    },

    refresh(refreshToken: string, hardwareId: string): Promise<RingTokens> {
      return requestTokens('token refresh', hardwareId, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });
    },

    /** Ring can leave the email out. The account id is always there. */
    async getProfile(auth: RingAuth): Promise<{ accountId: string; email?: string }> {
      const body = (await call({
        operation: 'profile read',
        method: 'GET',
        url: `${options.apiBaseUrl}/v1/users/me`,
        ...auth,
      })) as { data?: { id?: unknown; attributes?: { email?: unknown } } };

      const accountId = body.data?.id;
      const email = body.data?.attributes?.email;
      if (typeof accountId !== 'string' || !accountId) {
        throw new Error('Ring profile read returned an unexpected body');
      }
      return typeof email === 'string' && email.includes('@')
        ? { accountId, email }
        : { accountId };
    },

    async getSubscriptions(auth: RingAuth): Promise<RingSubscription[]> {
      const body = (await call({
        operation: 'subscription read',
        method: 'GET',
        url: `${options.apiBaseUrl}/v1/accounts/me/subscriptions`,
        ...auth,
      })) as {
        data?: {
          attributes?: { status?: unknown; expires_at?: unknown };
          relationships?: { devices?: unknown; locations?: unknown };
        }[];
      };

      if (!Array.isArray(body.data)) {
        throw new Error('Ring subscription read returned an unexpected body');
      }
      return body.data.map((item) => ({
        status: String(item.attributes?.status),
        expiresAt: Date.parse(String(item.attributes?.expires_at)) || 0,
        deviceIds: relatedIds(item.relationships?.devices),
        locationIds: relatedIds(item.relationships?.locations),
      }));
    },

    async listDevices(auth: RingAuth): Promise<RingDevice[]> {
      const body = (await call({
        operation: 'device list',
        method: 'GET',
        url: `${options.apiBaseUrl}/v1/devices?include=status,capabilities,location,configurations`,
        ...auth,
      })) as {
        data?: DeviceResource[];
        included?: { type?: unknown; id?: unknown; attributes?: DeviceDetails }[];
      };

      if (!Array.isArray(body.data))
        throw new Error('Ring device list returned an unexpected body');
      const included = new Map(
        (body.included ?? []).map(({ type, id, attributes }) => [
          `${String(type)}|${String(id)}`,
          attributes ?? {},
        ]),
      );
      return body.data.flatMap((item) => toDevice(item, included));
    },

    /**
     * True when Ring would answer video requests with content we cannot read.
     * Undefined when Ring did not say.
     */
    async isVideoEncrypted(auth: RingAuth, deviceId: string): Promise<boolean | undefined> {
      const body = (await call({
        operation: 'configuration read',
        method: 'GET',
        url: `${options.apiBaseUrl}/v1/devices/${encodeURIComponent(deviceId)}/configurations`,
        ...auth,
      })) as {
        data?: { attributes?: DeviceDetails };
      };
      const enabled = body.data?.attributes?.e2e_encryption?.enabled;
      return typeof enabled === 'boolean' ? enabled : undefined;
    },

    /**
     * Newest first. Reads further pages for as long as `more` says so about the last one.
     * Without it, only the first page: enough for events that just happened.
     */
    async listEvents(
      auth: RingAuth,
      deviceId: string,
      eventType: 'motion' | 'ding',
      more: (page: RingHistoryEvent[]) => boolean = () => false,
    ): Promise<RingHistoryEvent[]> {
      const events: RingHistoryEvent[] = [];
      let key: string | undefined;
      for (let pages = 1; ; pages++) {
        const page = await eventPage(auth, deviceId, eventType, key);
        events.push(...page.events);
        // Ring can name a next page after an empty one, forever.
        if (page.events.length === 0 || !page.next || page.next === key) return events;
        if (pages === MAX_HISTORY_PAGES || !more(page.events)) return events;
        key = page.next;
      }
    },

    async downloadClip(auth: RingAuth, deviceId: string, clip: ClipRequest): Promise<RingClip> {
      const { response, partial } = await openClip(auth, deviceId, clip);
      return { data: await readBoundedMedia(response, maxClipBytes, 'media download'), partial };
    },

    /** One small JPEG from Ring's own recording. Undefined when we cannot read what Ring sent. */
    async downloadPicture(
      auth: RingAuth,
      deviceId: string,
      { at, componentId }: PictureRequest,
    ): Promise<Buffer | undefined> {
      const response = await openMedia(
        'picture download',
        auth,
        `${encodeURIComponent(deviceId)}/media/image/download`,
        {
          type: 'at_timestamp',
          timestamp: at,
          image_options: { format: 'jpeg', resolution: { width: 320, height: 180 } },
          ...module(componentId),
        },
        10_000,
      );
      let data: Buffer;
      try {
        data = await readBoundedMedia(response, maxPictureBytes, 'picture download');
      } catch {
        return undefined;
      }
      return data.toString('hex', 0, 3) === 'ffd8ff' ? data : undefined;
    },

    /** First linking step: proves the nonce and names the Everkeep account. */
    async verifyLink(auth: RingAuth, accountIdentifier: string, nonce: string): Promise<void> {
      await call({
        operation: 'link verification',
        method: 'POST',
        url: integrationsUrl,
        ...auth,
        json: { account_identifier: accountIdentifier, nonce },
      });
    },

    /** Mandatory second step: without it Ring sends no webhooks. */
    async completeLink(auth: RingAuth): Promise<void> {
      await call({
        operation: 'link completion',
        method: 'PATCH',
        url: integrationsUrl,
        ...auth,
        json: { status: 'completed' },
      });
    },
  };
}

export type RingClient = ReturnType<typeof createRingClient>;
