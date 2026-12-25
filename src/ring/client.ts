import { RingApiError, type RingFetch, type RingRequest } from './http.js';

export interface RingTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  accessExpiresAt: number;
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

function relatedIds(relation: unknown): string[] {
  const data = (relation as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((item: { id?: unknown }) => (typeof item?.id === 'string' ? [item.id] : []));
}

export interface RingClientOptions {
  clientId: string;
  clientSecret: string;
  tokenUrl: string;
  apiBaseUrl: string;
  http: RingFetch;
  now?: () => number;
}

export function createRingClient(options: RingClientOptions) {
  const now = options.now ?? Date.now;
  const integrationsUrl = `${options.apiBaseUrl}/v1/accounts/me/app-integrations`;

  async function call(request: RingRequest): Promise<unknown> {
    const response = await options.http(request);
    if (!response.ok) throw new RingApiError(request.operation, response.status);
    return response.json();
  }

  async function requestTokens(
    operation: string,
    hardwareId: string,
    grant: Record<string, string>,
  ): Promise<RingTokens> {
    const body = (await call({
      operation,
      method: 'POST',
      url: options.tokenUrl,
      hardwareId,
      form: { ...grant, client_id: options.clientId, client_secret: options.clientSecret },
    })) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };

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
    };
  }

  return {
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

    async getProfile(auth: RingAuth): Promise<{ accountId: string; email: string }> {
      const body = (await call({
        operation: 'profile read',
        method: 'GET',
        url: `${options.apiBaseUrl}/v1/users/me`,
        ...auth,
      })) as { data?: { id?: unknown; attributes?: { email?: unknown } } };

      const accountId = body.data?.id;
      const email = body.data?.attributes?.email;
      if (typeof accountId !== 'string' || !accountId || typeof email !== 'string' || !email) {
        throw new Error('Ring profile read returned an unexpected body');
      }
      return { accountId, email };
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
