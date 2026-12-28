import { View } from 'react-native';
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
  return (
    <View style={{ gap: 12 }}>
      {/* Shown whenever Hobbi couldn't be reached, even if the phone reports a connection (venue wifi, captive portals). */}
      {fromDevice ? <Notice text={f(m.offline.ticketFromDevice, { time: fmt.date(savedAt) })} /> : null}
      <View style={{ alignItems: 'center', gap: 12, padding: 20, borderRadius: 28, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1 }}>
        <Text size="xl" weight="semibold" style={{ textAlign: 'center' }}>
          {t.activity.title}
        </Text>
        <Text>{t.club.name}</Text>
        <Text weight="semibold">{fmt.sessionTime(t.session.startsAt, t.session.timezone)}</Text>
        <StatusBadge domain="booking" status="approved" />
        <QrCode value={t.ticketCode} label={m.ticket.code} />
        <Text size="s">{m.ticket.code}</Text>
        <Text size="xl" weight="bold" selectable testID="ticket-code" style={{ letterSpacing: 1.5, writingDirection: 'ltr', textAlign: 'center' }}>
          {t.ticketCode}
        </Text>
        <Text size="s">{`${m.ticket.holder}: ${t.holderName}`}</Text>
        <Text size="s">{m.ticket.show}</Text>
      </View>
      {!fromDevice && stored ? (
        <Text size="s" tone="muted" style={{ textAlign: 'center' }} testID="ticket-offline-ready">
          {f(m.offline.ticketSaved, { time: fmt.date(savedAt, { timeStyle: 'short' }) })}
        </Text>
      ) : null}
    </View>
  );
}
