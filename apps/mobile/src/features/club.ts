import { apiKey, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/session';
import { useSelectedClubId } from './club-picker';

/** The account's club: the one this device last chose (C02), else the first. `clubs` lists them all. */
export function useMyClub() {
  const clubs = useQuery({ queryKey: apiKey('/v1/me/clubs'), queryFn: () => unwrap(api.GET('/v1/me/clubs')) });
  const selected = useSelectedClubId();
  const list = clubs.data?.data ?? [];
  return { ...clubs, clubs: list, club: list.find((c) => c.id === selected.data) ?? list[0] };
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
