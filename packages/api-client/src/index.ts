import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { ErrorCode, ProblemDetails, paths } from '@hobbi/types';

export type { components, ErrorCode, paths, ProblemDetails, Schema, Schemas } from '@hobbi/types';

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
  /** Native: returns the current access token (kept in secure storage by the app). */
  getAccessToken?: () => string | null | undefined | Promise<string | null | undefined>;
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
  const client = createClient<paths>({
    baseUrl: options.baseUrl.replace(/\/+$/, ''),
    ...(options.credentials ? { credentials: options.credentials } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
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

/** Narrows an `error` returned by the client to RFC 9457 problem details. */
export function isProblem(value: unknown): value is ProblemDetails {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ProblemDetails).status === 'number' &&
    typeof (value as ProblemDetails).code === 'string'
  );
}

/** `true` when `error` is a problem with the given stable code. */
export function hasErrorCode(error: unknown, code: ErrorCode): boolean {
  return isProblem(error) && error.code === code;
}
