'use client';

import { ApiError, apiKey, createHobbiClient, unwrap, type HobbiClient, type Schema } from '@hobbi/api-client';
import { QueryCache, QueryClient, MutationCache, useQuery } from '@tanstack/react-query';
import { apiBaseUrl } from './env';

let client: HobbiClient | undefined;

/** The browser API client: cookie session, credentialed requests to the API host (FD-02). */
export function api(): HobbiClient {
  client ??= createHobbiClient({ baseUrl: apiBaseUrl(), credentials: 'include' });
  return client;
}

export type Me = Schema<'MeResponse'>;
export const meKey = apiKey('/v1/me');

/** The signed-in account. A 401 means signed out; it is not retried. */
export function useMe() {
  return useQuery({ queryKey: meKey, queryFn: () => unwrap(api().GET('/v1/me')), staleTime: 60_000 });
}

/**
 * Query defaults (FRONTEND_ARCHITECTURE §4.4): retry only network errors and 5xx, at most twice;
 * never retry 4xx. `onUnauthenticated` opens the session-expired dialog.
 */
export function createQueryClient(onUnauthenticated: () => void): QueryClient {
  const handle = (error: unknown) => {
    if (error instanceof ApiError && error.failure.kind === 'unauthenticated') onUnauthenticated();
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError: handle }),
    mutationCache: new MutationCache({ onError: handle }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (count, error) => error instanceof ApiError && error.retryable && count < 2,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000) * (0.75 + Math.random() * 0.5),
      },
      mutations: { retry: false },
    },
  });
}
