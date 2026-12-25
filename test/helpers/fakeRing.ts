/** An in-process stand-in for the Ring endpoints used here. Not the Ring Emulator. */
export interface FakeAccount {
  accountId: string;
  email: string;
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
  const subscriptions = new Map<string, object[]>();
  let serial = 0;

  const json = (status: number, body: unknown) => Response.json(body, { status });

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
      if (!account) return json(400, {});
      source.delete(key); // codes are single use and refresh tokens rotate
      return json(200, issue(account));
    }

    const account = accessTokens.get((headers.Authorization ?? '').replace('Bearer ', ''));
    if (!account) return json(401, {});
    if (url.pathname === '/v1/users/me') {
      return json(200, {
        data: { type: 'users', id: account.accountId, attributes: { email: account.email } },
      });
    }
    if (url.pathname === '/v1/accounts/me/subscriptions') {
      return json(200, { data: subscriptions.get(account.accountId) ?? [] });
    }
    if (url.pathname === '/v1/accounts/me/app-integrations') {
      return json(200, { status: method === 'PATCH' ? 'completed' : 'awaiting' });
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
    addCode(code: string, account: FakeAccount) {
      codes.set(code, account);
    },
    failNext(operation: string, ...statuses: number[]) {
      failures.set(operation, statuses);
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
