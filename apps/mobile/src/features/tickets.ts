import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { keepTickets, loadTicket, saveTicket, savedTicketIds, type SavedTicket } from '@/lib/offline-tickets';
import { api, useMe } from '@/lib/session';

const WINDOW_MS = 14 * 24 * 3_600_000;

/**
 * Hobbi can't be reached: no connection, or the API is down (a 5xx from it or its gateway). Either way
 * the saved ticket and the offline start screen are what the person needs; a real answer (401, 404…) isn't.
 */
export function isOffline(e: unknown): boolean {
  return e instanceof ApiError ? e.retryable : e instanceof TypeError;
}

/**
 * The ticket, fetched live and saved on the device; when Hobbi can't be reached, the saved copy
 * (`fromDevice`). Any API answer (for example 404 after a cancellation) wins over the saved copy.
 */
export function useTicket(bookingId: string) {
  const params = { path: { bookingId } };
  return useQuery({
    queryKey: apiKey('/v1/bookings/{bookingId}/ticket', params),
    queryFn: async (): Promise<SavedTicket & { fromDevice: boolean; stored: boolean }> => {
      try {
        const ticket = await unwrap(api.GET('/v1/bookings/{bookingId}/ticket', { params }));
        return { ...(await saveTicket(ticket)), fromDevice: false };
      } catch (e) {
        const saved = isOffline(e) ? await loadTicket(bookingId) : null;
        if (saved) return { ...saved, fromDevice: true, stored: true };
        throw e;
      }
    },
    retry: (count, e) => !isOffline(e) && count < 2,
  });
}

/**
 * Keeps the device copies in step with the API (P2.1): every approved booking starting in the next
 * 14 days is saved; tickets for cancelled or past bookings are removed. Runs while online only.
 */
export function useTicketSync(enabled: boolean) {
  const me = useMe();
  const on = enabled && me.data?.accountType === 'explorer';
  const upcoming = useQuery({
    queryKey: apiKey('/v1/me/bookings', { query: { when: 'upcoming', limit: 20 } }),
    queryFn: () => unwrap(api.GET('/v1/me/bookings', { params: { query: { when: 'upcoming', limit: 20 } } })),
    enabled: on,
  });
  const data = upcoming.data;
  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    void (async () => {
      const now = Date.now();
      const want = data.data.filter((b) => b.status === 'approved' && Date.parse(b.session.startsAt) - now < WINDOW_MS).map((b) => b.id);
      const have = new Set(await savedTicketIds());
      for (const id of want) {
        if (cancelled) return;
        if (have.has(id)) continue;
        try {
          await saveTicket(await unwrap(api.GET('/v1/bookings/{bookingId}/ticket', { params: { path: { bookingId: id } } })));
        } catch {
          /* try again next time */
        }
      }
      // A full first page means the list may be longer: keep what's saved rather than guess.
      if (!cancelled && !data.page.hasMore) await keepTickets(want);
    })();
    return () => {
      cancelled = true;
    };
  }, [data]);
}
