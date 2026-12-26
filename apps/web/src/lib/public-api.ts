import { createHobbiClient, unwrap, type HobbiClient } from '@hobbi/api-client';
import { dehydrate, QueryClient, type DehydratedState, type QueryKey } from '@tanstack/react-query';
import { cache } from 'react';
import { apiBaseUrl } from './env';

/**
 * Server-side, anonymous API access for the public pages (P01–P03). FD-02: server rendering uses
 * public, anonymous data only, so no cookie or token is ever forwarded. Responses are cached for a
 * minute; anything viewer-specific is fetched again in the browser.
 */
export function publicApi(): HobbiClient {
  return createHobbiClient({
    baseUrl: apiBaseUrl(),
    fetch: ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, next: { revalidate: 60 } })) as typeof fetch,
  });
}

/** `null` when the API answers with an error (not found, not public) or cannot be reached. */
async function orNull<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch {
    return null;
  }
}

export const getPublicActivity = cache((activityId: string) => orNull(() => unwrap(publicApi().GET('/v1/activities/{activityId}', { params: { path: { activityId } } }))));
export const getPublicClub = cache((clubId: string) => orNull(() => unwrap(publicApi().GET('/v1/clubs/{clubId}', { params: { path: { clubId } } }))));

/**
 * Seeds one query for the client view under its own key. The entry is marked stale (`updatedAt: 0`),
 * so a signed-in viewer's browser fetches its own version on mount instead of keeping the anonymous one.
 */
export function seed(entries: { key: QueryKey; data: unknown }[]): DehydratedState {
  const client = new QueryClient();
  for (const e of entries) if (e.data != null) client.setQueryData(e.key, e.data, { updatedAt: 0 });
  return dehydrate(client);
}
