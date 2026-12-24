import type { components, paths } from '@hobbi/types';

/**
 * Query keys derived from the typed API path: `['hobbi', '/v1/me/bookings', { query: { when: 'upcoming' } }]`.
 * Invalidating `['hobbi', '/v1/me/bookings']` refreshes every variant. No TanStack import, so the
 * package stays framework-free.
 */
export function apiKey<P extends keyof paths>(path: P, params?: object): readonly ['hobbi', P, object] | readonly ['hobbi', P] {
  return params === undefined ? (['hobbi', path] as const) : (['hobbi', path, params] as const);
}

type PageInfo = components['schemas']['PageInfo'];

/** `getNextPageParam` for cursor-paginated lists (API_STANDARDS §6). */
export function nextCursor(page: { page: PageInfo }): string | undefined {
  return page.page.hasMore && page.page.nextCursor ? page.page.nextCursor : undefined;
}

/** Flattens `useInfiniteQuery` pages into one list. */
export function flattenPages<T>(pages: readonly { data: readonly T[] }[] | undefined): T[] {
  return pages ? pages.flatMap((p) => [...p.data]) : [];
}

/**
 * A key for `Idempotency-Key` headers and `clientMessageId`s. Generate one per user intent and reuse
 * it when retrying that intent (API_STANDARDS §11). Uses `crypto.getRandomValues` when present.
 */
export function idempotencyKey(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
