import { useMutation } from '@tanstack/react-query';
import { Alert, Platform } from 'react-native';
import { apiBaseUrl } from '@/lib/env';
import { useI18n } from '@/lib/i18n';
import { saveTextFile } from '@/lib/save-file';
import { api, getAccessToken } from '@/lib/session';

/**
 * E08 and E09: the booking's calendar file from the API, offered to the share sheet (iOS) or saved
 * to a folder the person picks (Android). It needs a connection, so offline tickets don't show it.
 */
export function useCalendarFile(bookingId: string) {
  const { m, errorMessage } = useI18n();
  return useMutation({
    mutationFn: async () => {
      // A cheap call first so an expired access token is refreshed before the raw fetch.
      await api.GET('/v1/me');
      const res = await fetch(`${apiBaseUrl()}/v1/bookings/${bookingId}/calendar.ics`, { headers: { authorization: `Bearer ${getAccessToken() ?? ''}` } });
      if (!res.ok) throw new Error(String(res.status));
      const saved = await saveTextFile('hobbi-booking.ics', 'text/calendar', await res.text());
      if (saved && Platform.OS === 'android') Alert.alert(m.booking.calendarSaved);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
}
