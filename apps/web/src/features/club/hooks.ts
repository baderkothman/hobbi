'use client';

import { apiKey, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

type S = components['schemas'];
export type ClubPermission = S['ClubPermission'];

/** The club as its staff see it (`viewer` carries the role and permissions). */
export function useClub(clubId: string, { enabled = true }: { enabled?: boolean } = {}) {
  const params = { path: { clubId } };
  return useQuery({ queryKey: apiKey('/v1/clubs/{clubId}', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}', { params })), enabled });
}

/** UI gating only; the API enforces every permission. */
export function can(club: S['ClubView'] | undefined, permission: ClubPermission | 'owner'): boolean {
  const viewer = club?.viewer;
  if (!viewer) return false;
  if (viewer.role === 'owner') return true;
  return permission !== 'owner' && viewer.permissions.includes(permission);
}

export function useDashboard(clubId: string) {
  const params = { path: { clubId } };
  return useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/dashboard', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/dashboard', { params })) });
}

export function useLocations(clubId: string) {
  const params = { path: { clubId } };
  return useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/locations', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/locations', { params })) });
}

export function useCategories() {
  return useQuery({ queryKey: apiKey('/v1/categories'), queryFn: () => unwrap(api().GET('/v1/categories')), staleTime: 24 * 3600_000 });
}

export function useClubActivities(clubId: string, status?: S['ActivityStatus']) {
  return useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/activities', { path: { clubId }, query: { status } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api().GET('/v1/clubs/{clubId}/activities', { params: { path: { clubId }, query: { status, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
}

export function useActivity(activityId: string | undefined) {
  const params = { path: { activityId: activityId ?? '' } };
  return useQuery({
    queryKey: apiKey('/v1/activities/{activityId}', params),
    queryFn: () => unwrap(api().GET('/v1/activities/{activityId}', { params })),
    enabled: !!activityId,
  });
}

export function useSessions(activityId: string, opts: { from?: string } = {}) {
  return useInfiniteQuery({
    queryKey: apiKey('/v1/activities/{activityId}/sessions', { path: { activityId }, query: opts }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api().GET('/v1/activities/{activityId}/sessions', { params: { path: { activityId }, query: { ...opts, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!activityId,
  });
}

export function useSeries(activityId: string) {
  const params = { path: { activityId } };
  return useQuery({ queryKey: apiKey('/v1/activities/{activityId}/series', params), queryFn: () => unwrap(api().GET('/v1/activities/{activityId}/series', { params })) });
}

export function useClubBookings(clubId: string, query: { status?: S['BookingStatus']; sessionId?: string } = {}) {
  return useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/bookings', { path: { clubId }, query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api().GET('/v1/clubs/{clubId}/bookings', { params: { path: { clubId }, query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
}

export function useParticipants(sessionId: string) {
  return useInfiniteQuery({
    queryKey: apiKey('/v1/sessions/{sessionId}/participants', { path: { sessionId } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api().GET('/v1/sessions/{sessionId}/participants', { params: { path: { sessionId }, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
}

export function useVerification(clubId: string, enabled = true) {
  const params = { path: { clubId } };
  return useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/verification', params),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/verification', { params })),
    enabled,
  });
}
