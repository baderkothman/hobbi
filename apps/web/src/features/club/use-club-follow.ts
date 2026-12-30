'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * Follow, unfollow and mute a club as an explorer. The relation itself is read from `explorer` on
 * `GET /v1/clubs/{clubId}` (G-07), which every mutation refreshes along with the feed.
 */
export function useClubFollow(clubId: string) {
  const { errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const params = { path: { clubId } };
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}', params) }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') })]);
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const follow = useMutation({ mutationFn: () => unwrap(api().PUT('/v1/clubs/{clubId}/follow', { params })), onSuccess: refresh, onError });
  const unfollow = useMutation({ mutationFn: () => unwrap(api().DELETE('/v1/clubs/{clubId}/follow', { params })), onSuccess: refresh, onError });
  const mute = useMutation({ mutationFn: (muted: boolean) => unwrap(api().PATCH('/v1/clubs/{clubId}/follow', { params, body: { muted } })), onSuccess: refresh, onError });
  return { follow, unfollow, mute, refresh };
}
