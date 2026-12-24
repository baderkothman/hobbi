import { apiKey, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/session';

/** The account's club: the first one (the switcher, C02, isn't built on native yet). */
export function useMyClub() {
  const clubs = useQuery({ queryKey: apiKey('/v1/me/clubs'), queryFn: () => unwrap(api.GET('/v1/me/clubs')) });
  return { ...clubs, club: clubs.data?.data[0] };
}

export function useDashboard(clubId: string | undefined) {
  const params = { path: { clubId: clubId ?? '' } };
  return useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/dashboard', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/dashboard', { params })), enabled: !!clubId });
}

export function useVerification(clubId: string | undefined) {
  const params = { path: { clubId: clubId ?? '' } };
  return useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/verification', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/verification', { params })), enabled: !!clubId });
}

export function useLocations(clubId: string | undefined) {
  const params = { path: { clubId: clubId ?? '' } };
  return useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/locations', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/locations', { params })), enabled: !!clubId });
}

export function useCategories() {
  return useQuery({ queryKey: apiKey('/v1/categories'), queryFn: () => unwrap(api.GET('/v1/categories')), staleTime: 60 * 60_000 });
}

export function useClubActivities(clubId: string | undefined, status: 'draft' | 'published' | 'unpublished') {
  const query = { status };
  return useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/activities', { path: { clubId: clubId ?? '' }, query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/activities', { params: { path: { clubId: clubId! }, query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
}
