'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Booking = components['schemas']['BookingView'];

/**
 * Approve or reject one booking request (C03, C10). No optimistic update: only the API decides, and
 * the request lists, session seats and today's sessions are refreshed after it answers.
 */
export function useBookingDecisions() {
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/bookings') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/sessions') }),
    ]);
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const approve = useMutation({
    mutationFn: (b: Booking) => unwrap(api().POST('/v1/bookings/{bookingId}/approve', { params: { path: { bookingId: b.id } } })),
    onSuccess: async (_, b) => {
      toast.success(f(m.requests.approved, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError,
  });
  const reject = useMutation({
    mutationFn: ({ b, reason }: { b: Booking; reason: string }) =>
      unwrap(api().POST('/v1/bookings/{bookingId}/reject', { params: { path: { bookingId: b.id } }, body: reason ? { reason } : {} })),
    onSuccess: async (_, { b }) => {
      toast.success(f(m.requests.rejected, { name: b.explorer?.displayName ?? '' }));
      await refresh();
    },
    onError,
  });
  return { approve, reject, refresh };
}
