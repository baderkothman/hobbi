import type { components } from '@hobbi/types';

export type TokenPair = components['schemas']['TokenPair'];

/** Where a native app keeps its tokens. The refresh token belongs in secure storage. */
export interface TokenStore {
  getRefreshToken(): Promise<string | null>;
  /** Persist both tokens; called after every successful refresh (refresh tokens rotate). */
  setTokens(pair: TokenPair): Promise<void>;
  clear(): Promise<void>;
}

export interface TokenRefresherOptions {
  /** API origin, e.g. `http://192.168.1.20:3002`. */
  baseUrl: string;
  store: TokenStore;
  fetch?: typeof globalThis.fetch;
  /** Called once when the session can no longer be refreshed (invalid, reused or revoked token). */
  onSessionEnded?: (reason: 'refresh_rejected' | 'no_refresh_token') => void;
}

export interface TokenRefresher {
  /** Returns a fresh access token, or `null` when the session has ended. Concurrent calls share one request. */
  refresh(): Promise<string | null>;
}

/**
 * Single-flight refresh for native sessions (API_STANDARDS §9). Refresh tokens are single-use and
 * reusing one revokes the whole family, so two parallel refreshes would sign the user out: every
 * caller that arrives while a refresh is in flight waits for the same promise.
 */
export function createTokenRefresher(options: TokenRefresherOptions): TokenRefresher {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const url = `${options.baseUrl.replace(/\/+$/, '')}/v1/auth/token/refresh`;
  let inFlight: Promise<string | null> | null = null;

  async function run(): Promise<string | null> {
    const refreshToken = await options.store.getRefreshToken();
    if (!refreshToken) {
      options.onSessionEnded?.('no_refresh_token');
      return null;
    }
    let response: Response;
    try {
      response = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch (error) {
      // Offline: keep the stored token so the next attempt can succeed.
      throw error;
    }
    if (response.status === 401 || response.status === 400) {
      await options.store.clear();
      options.onSessionEnded?.('refresh_rejected');
      return null;
    }
    if (!response.ok) throw new Error(`Token refresh failed with ${response.status}`);
    const pair = (await response.json()) as TokenPair;
    await options.store.setTokens(pair);
    return pair.accessToken;
  }

  return {
    refresh() {
      if (!inFlight) {
        inFlight = run().finally(() => {
          inFlight = null;
        });
        // Callers still receive the rejection; this only stops the shared promise from being
        // reported as unhandled (React Native reports it) when a caller has already moved on.
        inFlight.catch(() => undefined);
      }
      return inFlight;
    },
  };
}

/** Auth endpoints never trigger a refresh-and-retry (they answer 401 for bad credentials). */
const NO_RETRY = /\/v1\/auth\/(login|register|token\/refresh|logout|password\/)/;

/**
 * Wraps `fetch` so a 401 on an authenticated call refreshes the access token once and replays the
 * request with it. The request is cloned before it is sent, because a body can be read only once.
 */
export function fetchWithRefresh(baseFetch: typeof globalThis.fetch, refresh: () => Promise<string | null>): typeof globalThis.fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const replay = request.clone();
    const response = await baseFetch(request);
    if (response.status !== 401 || NO_RETRY.test(request.url)) return response;
    let token: string | null;
    try {
      token = await refresh();
    } catch {
      // Offline or rate limited while refreshing: answer with the original 401, never throw.
      return response;
    }
    if (!token) return response;
    replay.headers.set('Authorization', `Bearer ${token}`);
    return baseFetch(replay);
  };
}
