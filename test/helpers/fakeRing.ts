/** An in-process stand-in for the Ring endpoints used here. Not the Ring Emulator. */
export interface FakeAccount {
  accountId: string;
  email: string;
  /** Ring answers without the email. */
  hidesEmail?: boolean;
}

export interface FakeDevice {
  id: string;
  name: string;
  locationId?: string;
  encrypted?: boolean;
  offline?: boolean;
  /** Ring says "on" or "off", and null for sensors. */
  motion?: 'on' | 'off' | null;
  /** Ring lists sensors next to cameras, with empty video fields. */
  sensor?: boolean;
  /** Details that Ring leaves out of its answers. */
  missing?: ('capabilities' | 'configurations' | 'status')[];
  components?: { id: string; name: string }[];
  /** The camera records sound. A clip then has it when it is asked for. */
  hasSound?: boolean;
}

export interface FakeEvent {
  id: string;
  type: 'motion' | 'ding';
  start: number;
  end: number;
  preroll: number | null;
}

/** Not a viewable picture: a JPEG header followed by what was asked for. */
export function fakeJpeg(label: string): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label)]);
}

/** Not a playable video: an MP4 header followed by the range that was asked for. */
export function fakeMp4(label: string): Buffer {
  return Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftypmp42|${label}`)]);
}

export interface Recorded {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

export function createFakeRing() {
  const codes = new Map<string, FakeAccount>();
  const accessTokens = new Map<string, FakeAccount>();
  const refreshTokens = new Map<string, FakeAccount>();
  const requests: Recorded[] = [];
  /** Operations that should fail next, by "METHOD path". */
  const failures = new Map<string, number[]>();
  /** Set while our client ID or secret is wrong: what a renewal with a real token gets. */
  let wrongKeys: 'invalid_grant' | 'unauthorized_client' | undefined;
  const subscriptions = new Map<string, object[]>();
  const devices = new Map<string, FakeDevice[]>();
  const events = new Map<string, FakeEvent[]>();
  let corruptMedia: 'none' | 'sound' | 'all' = 'none';
  let eventsPerPage = Infinity;
  let serial = 0;
  const silentPlans = new Set<string>();

  const json = (status: number, body: unknown) =>
    Response.json(body, { status, headers: { Date: new Date().toUTCString() } });

  function issue(account: FakeAccount) {
    serial += 1;
    const access = `access-${serial}`;
    const refresh = `refresh-${serial}`;
    accessTokens.set(access, account);
    refreshTokens.set(refresh, account);
    return { access_token: access, refresh_token: refresh, expires_in: 14400 };
  }

  const fakeFetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init.method ?? 'GET';
    const headers = { ...(init.headers as Record<string, string>) };
    const body = typeof init.body === 'string' ? init.body : '';
    requests.push({ method, url: url.toString(), headers, body });

    if (!headers['User-Agent'] || !headers.Hardware_Id) return json(406, {});
    const forced = failures.get(`${method} ${url.pathname}`)?.shift();
    if (forced) return json(forced, {});

    if (url.pathname === '/oauth/token') {
      const form = new URLSearchParams(body);
      const isCode = form.get('grant_type') === 'authorization_code';
      const source = isCode ? codes : refreshTokens;
      const key = form.get(isCode ? 'code' : 'refresh_token') ?? '';
      const account = source.get(key);
      // As seen on the live server on 2026-12-26: 401 to all of these, and a refresh token that
      // does not exist is refused before the keys are looked at.
      if (wrongKeys && isCode) return json(401, { error: 'unauthorized_client' });
      if (!account) return json(401, { error: 'invalid_grant' });
      if (wrongKeys) return json(401, { error: wrongKeys });
      source.delete(key); // codes are single use and refresh tokens rotate
      return json(200, issue(account));
    }

    // The download link carries its own authorization.
    if (url.hostname === 'media.ring.test') {
      if (headers.Authorization) return json(400, {});
      const label = url.searchParams.get('label') ?? '';
      const make = url.pathname === '/image' ? fakeJpeg : fakeMp4;
      const corrupt =
        corruptMedia === 'all' || (corruptMedia === 'sound' && label.endsWith('|sound'));
      return new Response(new Uint8Array(corrupt ? Buffer.from('unreadable') : make(label)));
    }

    const account = accessTokens.get((headers.Authorization ?? '').replace('Bearer ', ''));
    if (!account) return json(401, {});
    if (url.pathname === '/v1/users/me') {
      return json(200, {
        data: {
          type: 'users',
          id: account.accountId,
          attributes: account.hidesEmail ? {} : { email: account.email },
        },
      });
    }
    if (url.pathname === '/v1/accounts/me/subscriptions') {
      if (silentPlans.has(account.accountId)) return json(403, {});
      return json(200, { data: subscriptions.get(account.accountId) ?? [] });
    }
    if (url.pathname === '/v1/accounts/me/app-integrations') {
      return json(200, { status: method === 'PATCH' ? 'completed' : 'awaiting' });
    }
    if (url.pathname === '/v1/devices') {
      const list = devices.get(account.accountId) ?? [];
      const wanted = (url.searchParams.get('include') ?? '').split(',');
      const ref = (kind: string, device: FakeDevice) => ({
        data: { type: `device-${kind}`, id: `${kind}.${device.id}` },
      });
      const details = (device: FakeDevice) => ({
        status: { online: !device.offline },
        configurations: {
          e2e_encryption: { enabled: device.encrypted === true },
          motion_detection: { enabled: device.motion ?? (device.sensor ? null : 'on') },
        },
        capabilities: {
          video: device.sensor
            ? { codecs: null, max_resolution: null }
            : { codecs: ['AVC'], max_resolution: 1080 },
          ...(device.components && {
            components: {
              items: device.components.map(({ id, name }) => ({
                component_id: id,
                component_type: 'lens',
                component_name: name,
              })),
            },
          }),
        },
      });
      return json(200, {
        data: list.map((device) => ({
          type: 'devices',
          id: device.id,
          attributes: { name: device.name },
          relationships: {
            status: ref('status', device),
            capabilities: ref('capabilities', device),
            configurations: ref('configurations', device),
            location: { data: { type: 'locations', id: device.locationId ?? 'location-1' } },
          },
        })),
        included: list.flatMap((device) =>
          Object.entries(details(device))
            .filter(([kind]) => wanted.includes(kind))
            .filter(([kind]) => !(device.missing as string[] | undefined)?.includes(kind))
            .map(([kind, attributes]) => ({ ...ref(kind, device).data, attributes })),
        ),
      });
    }

    const [, deviceId = '', rest] =
      /^\/v1\/(?:history\/)?devices\/([^/]+)\/(.+)$/.exec(url.pathname) ?? [];
    const device = devices.get(account.accountId)?.find((item) => item.id === deviceId);
    if (!device) return json(404, {});

    if (rest === 'configurations') {
      return json(200, {
        data: {
          attributes: device.missing?.includes('configurations')
            ? {}
            : { e2e_encryption: { enabled: device.encrypted === true } },
        },
      });
    }
    if (rest === 'events') {
      const types = (url.searchParams.get('event_types') ?? '').split(',');
      const before = Date.parse(url.searchParams.get('page[key]') ?? '') || Infinity;
      const list = (events.get(deviceId) ?? []).filter(
        (event) => types.includes(event.type) && event.start < before,
      );
      const page = list.slice(0, eventsPerPage);
      // Relative, without the filter, and with the plus sign of the time zone as it is.
      const key = page.length > 0 && new Date(page.at(-1)!.start).toISOString().replace('Z', '+00:00');
      return json(200, {
        ...(page.length < list.length && {
          links: { next: `/v1/history/devices/${deviceId}/events?page[key]=${key}` },
        }),
        data: page.map((event) => ({
            type: 'history-events',
            id: event.id,
            attributes: {
              event_type: event.type,
              start: event.start,
              end: event.end,
              preroll_offset: event.preroll,
            },
          })),
      });
    }
    if (rest === 'media/video/download') {
      const { timestamp, duration, audio_options } = JSON.parse(body) as {
        timestamp: number;
        duration: number;
        audio_options?: { audio_enabled?: boolean };
      };
      const sound = device.hasSound && audio_options?.audio_enabled === true ? '|sound' : '';
      const label = encodeURIComponent(`${deviceId}|${timestamp}|${duration}${sound}`);
      return new Response(null, {
        status: 303,
        headers: { Location: `https://media.ring.test/clip?label=${label}` },
      });
    }
    if (rest === 'media/image/download') {
      const { timestamp } = JSON.parse(body) as { timestamp: number };
      const label = encodeURIComponent(`${deviceId}|${timestamp}`);
      return new Response(null, {
        status: 303,
        headers: { Location: `https://media.ring.test/image?label=${label}` },
      });
    }
    return json(404, {});
  };

  return {
    fetch: fakeFetch as typeof fetch,
    requests,
    /** Shaped like the documented Subscriptions API response. */
    setSubscriptions(
      accountId: string,
      list: { devices?: string[]; locations?: string[]; status?: string; expiresAt?: number }[],
    ) {
      subscriptions.set(
        accountId,
        list.map((item, index) => ({
          type: 'subscriptions',
          id: `subscription-${index}`,
          attributes: {
            status: item.status ?? 'active',
            expires_at: new Date(item.expiresAt ?? Date.now() + 86_400_000).toISOString(),
          },
          relationships: {
            devices: { data: (item.devices ?? []).map((id) => ({ type: 'devices', id })) },
            locations: { data: (item.locations ?? []).map((id) => ({ type: 'location', id })) },
          },
        })),
      );
    },
    /** Ring refuses every question about the plan of this account, and of no other. */
    silencePlan(accountId: string, silent = true) {
      if (silent) silentPlans.add(accountId);
      else silentPlans.delete(accountId);
    },
    setDevices(accountId: string, list: FakeDevice[]) {
      devices.set(accountId, list);
    },
    setEvents(deviceId: string, list: FakeEvent[]) {
      events.set(deviceId, list);
    },
    /** Event History is newest first, so list the events that way. */
    setEventsPerPage(count: number) {
      eventsPerPage = count;
    },
    /** Downloads return bytes that are not an MP4 or a JPEG: all of them, or clips with sound. */
    corruptMedia(which: 'sound' | 'all' = 'all') {
      corruptMedia = which;
    },
    addCode(code: string, account: FakeAccount) {
      codes.set(code, account);
    },
    failNext(operation: string, ...statuses: number[]) {
      failures.set(operation, statuses);
    },
    /** What a real refresh token gets then is not known, so tests try both answers. */
    breakKeys(renewalAnswer: 'invalid_grant' | 'unauthorized_client') {
      wrongKeys = renewalAnswer;
    },
    repairKeys() {
      wrongKeys = undefined;
    },
    revokeAccessTokens() {
      accessTokens.clear();
    },
    revokeRefreshTokens() {
      refreshTokens.clear();
    },
    calls(method: string, path: string) {
      return requests.filter((r) => r.method === method && new URL(r.url).pathname === path);
    },
  };
}
