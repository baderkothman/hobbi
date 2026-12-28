import { View, useWindowDimensions } from 'react-native';
import { QrCode } from '@/components/kit';
import { Notice, StatusBadge, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { TicketCopy } from '@/lib/offline-tickets';
import { useTheme } from '@/lib/theme';

/**
 * E09's ticket: an opaque card with full contrast so the code scans in sunlight (FD-05), the code as
 * text and QR (FD-11), and which copy it is (UI-UX plan P2.1). Used online and at offline start.
 */
export function TicketCard({ ticket: t, savedAt, fromDevice, stored }: { ticket: TicketCopy; savedAt: string; fromDevice: boolean; stored: boolean }) {
  const { m, f } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const { width } = useWindowDimensions();
  return (
    <View style={{ gap: 12 }}>
      {/* Shown whenever Hobbi couldn't be reached, even if the phone reports a connection (venue wifi, captive portals). */}
      {fromDevice ? <Notice text={f(m.offline.ticketFromDevice, { time: fmt.date(savedAt) })} /> : null}
      <View style={{ gap: 16, padding: 20, borderRadius: 12, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1 }}>
        <View style={{ gap: 6 }}>
          <StatusBadge domain="booking" status="approved" />
          <Text size="2xl" weight="bold" accessibilityRole="header">{t.activity.title}</Text>
          <Text tone="muted">{t.club.name}</Text>
          <Text weight="semibold">{fmt.sessionTime(t.session.startsAt, t.session.timezone)}</Text>
          {t.session.venue ? <Text size="s" tone="muted">{t.session.venue}</Text> : null}
          <Text size="s">{`${m.ticket.holder}: ${t.holderName}`}</Text>
        </View>
        <View style={{ alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: colors.line, paddingTop: 16 }}>
          <Text weight="semibold" style={{ textAlign: 'center' }}>{m.ticket.show}</Text>
          <QrCode value={t.ticketCode} label={m.ticket.code} size={Math.min(240, width - 88)} />
          <Text size="s" tone="muted">{m.ticket.code}</Text>
          <Text weight="bold" selectable testID="ticket-code" style={{ letterSpacing: 0.5, writingDirection: 'ltr', textAlign: 'center' }}>
            {t.ticketCode}
          </Text>
        </View>
      </View>
      {!fromDevice && stored ? (
        <Text size="s" tone="muted" style={{ textAlign: 'center' }} testID="ticket-offline-ready">
          {f(m.offline.ticketSaved, { time: fmt.date(savedAt, { timeStyle: 'short' }) })}
        </Text>
      ) : null}
    </View>
  );
}
