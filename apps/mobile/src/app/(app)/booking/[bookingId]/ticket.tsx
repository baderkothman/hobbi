import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { QrCode, QueryState } from '@/components/kit';
import { Screen, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** E09 on native: an opaque card with full contrast so the code scans in sunlight (FD-05). */
export default function TicketScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const { m } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const params = { path: { bookingId } };
  const ticket = useQuery({ queryKey: apiKey('/v1/bookings/{bookingId}/ticket', params), queryFn: () => unwrap(api.GET('/v1/bookings/{bookingId}/ticket', { params })) });
  return (
    <Screen>
      <QueryState query={ticket}>
        {(t) => (
          <View style={{ alignItems: 'center', gap: 12, padding: 20, borderRadius: 28, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1 }}>
            <Text size="xl" weight="semibold" style={{ textAlign: 'center' }}>
              {t.activity.title}
            </Text>
            <Text>{t.club.name}</Text>
            <Text weight="semibold">{fmt.sessionTime(t.session.startsAt, t.session.timezone)}</Text>
            <QrCode value={t.ticketCode} label={m.ticket.code} />
            <Text size="s">{m.ticket.code}</Text>
            <Text size="xl" weight="bold" selectable testID="ticket-code" style={{ letterSpacing: 1.5, writingDirection: 'ltr', textAlign: 'center' }}>
              {t.ticketCode}
            </Text>
            <Text size="s">{`${m.ticket.holder}: ${t.holderName}`}</Text>
            <Text size="s">{m.ticket.show}</Text>
          </View>
        )}
      </QueryState>
    </Screen>
  );
}
