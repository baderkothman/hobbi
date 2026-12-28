import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { paths } from '@hobbi/types';
import { fetchWithRefresh } from './auth-refresh.js';

export type { components, ErrorCode, paths, ProblemDetails, Schema, Schemas } from '@hobbi/types';
export * from './errors.js';
export * from './auth-refresh.js';
export * from './query.js';
export * from './realtime.js';
export * from './upload.js';
export * from './notifications.js';
export * from './participation.js';

export type HobbiClient = Client<paths>;

export interface HobbiClientOptions {
  /**
   * API origin without a trailing slash or version, e.g. `https://api.example.com` or
   * `http://localhost:3002`. Read it from public client config (`NEXT_PUBLIC_API_URL`,
   * `EXPO_PUBLIC_API_URL`); it is not a secret.
   */
  baseUrl: string;
  /**
   * Web: `'include'` so the browser sends the `__Host-sid` session cookie to the API origin.
   * Native: leave unset and pass `getAccessToken`.
   */
  credentials?: RequestCredentials;
  /** Native: returns the current access token (kept in memory by the app). */
  getAccessToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /**
   * Native: called after a 401 to obtain a new access token (use `createTokenRefresher().refresh`).
   * The failed request is replayed once with the new token.
   */
  refreshAccessToken?: () => Promise<string | null>;
  /** Custom `fetch` (tests, instrumentation). Defaults to the global one. */
  fetch?: typeof globalThis.fetch;
  /** Extra headers on every request, e.g. an app version. Never put secrets here. */
  headers?: Record<string, string>;
}

/**
 * Creates the typed client. Paths, parameters, bodies and responses are checked against the
 * generated OpenAPI contract:
 *
 * ```ts
 * const api = createHobbiClient({ baseUrl, credentials: 'include' });
 * const { data, error } = await api.GET('/health/ready');
 * ```
 */
export function createHobbiClient(options: HobbiClientOptions): HobbiClient {
  const base = options.fetch ?? ((input: Request) => globalThis.fetch(input));
  const doFetch = options.refreshAccessToken ? fetchWithRefresh(base as typeof globalThis.fetch, options.refreshAccessToken) : base;
  const client = createClient<paths>({
    baseUrl: options.baseUrl.replace(/\/+$/, ''),
    fetch: doFetch as typeof globalThis.fetch,
    ...(options.credentials ? { credentials: options.credentials } : {}),
    ...(options.headers ? { headers: options.headers } : {}),
  });
  if (options.getAccessToken) client.use(bearerToken(options.getAccessToken));
  return client;
}

function bearerToken(getAccessToken: NonNullable<HobbiClientOptions['getAccessToken']>): Middleware {
  return {
    async onRequest({ request }) {
      const token = await getAccessToken();
      if (token) request.headers.set('Authorization', `Bearer ${token}`);
      return request;
    },
  };
}
