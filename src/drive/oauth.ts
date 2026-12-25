/** Google's OAuth web flow, limited to files Everkeep creates (drive.file). */
import type { DriveConfig } from '../config.js';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  accessExpiresAt: number;
}

export class GoogleAuthError extends Error {
  constructor(readonly code: string) {
    super(`Google refused the request: ${code}`);
    this.name = 'GoogleAuthError';
  }
}

interface TokenBody {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  error?: unknown;
}

export function createGoogleOAuth(
  config: DriveConfig,
  redirectUri: string,
  doFetch: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  async function requestToken(grant: Record<string, string>): Promise<TokenBody> {
    const response = await doFetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        ...grant,
        client_id: config.clientId,
        client_secret: config.clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => ({}))) as TokenBody;
    if (!response.ok) {
      throw new GoogleAuthError(typeof body.error === 'string' ? body.error : `${response.status}`);
    }
    return body;
  }

  function access(body: TokenBody): {
    accessToken: string;
    accessExpiresAt: number;
  } {
    if (typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
      throw new Error('Google returned an unexpected token body');
    }
    return {
      accessToken: body.access_token,
      accessExpiresAt: now() + body.expires_in * 1000,
    };
  }

  return {
    authorizeUrl(state: string): string {
      const url = new URL(config.authUrl);
      url.search = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: DRIVE_SCOPE,
        access_type: 'offline',
        prompt: 'consent', // otherwise a second connect returns no refresh token
        state,
      }).toString();
      return url.toString();
    },

    async exchangeCode(code: string): Promise<GoogleTokens> {
      const body = await requestToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });
      // The customer can leave the Drive permission unticked.
      if (!String(body.scope).split(' ').includes(DRIVE_SCOPE)) {
        throw new GoogleAuthError('scope_not_granted');
      }
      if (typeof body.refresh_token !== 'string') {
        throw new Error('Google returned no refresh token');
      }
      return { ...access(body), refreshToken: body.refresh_token };
    },

    /** Google usually keeps the same refresh token, though OAuth allows rotating it. */
    async refresh(tokens: GoogleTokens): Promise<GoogleTokens> {
      const body = await requestToken({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
      });
      return {
        ...tokens,
        ...access(body),
        ...(typeof body.refresh_token === 'string' && body.refresh_token
          ? { refreshToken: body.refresh_token }
          : {}),
      };
    },

    async revoke(refreshToken: string): Promise<void> {
      const response = await doFetch(config.revokeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }).toString(),
        signal: AbortSignal.timeout(15_000),
      });
      await response.body?.cancel();
      if (!response.ok) throw new GoogleAuthError(`revoke ${response.status}`);
    },
  };
}

export type GoogleOAuth = ReturnType<typeof createGoogleOAuth>;
