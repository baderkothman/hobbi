import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { Alert, Linking, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { QrCode } from '@/components/kit';
import { Button, Notice, StatusBadge, Text } from '@/components/ui';
import { useCalendarFile } from '@/features/calendar';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { TicketCopy } from '@/lib/offline-tickets';
import { useTheme } from '@/lib/theme';

type Icon = ComponentProps<typeof SymbolView>['name'];
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/**
 * E09's ticket (Stitch): an opaque card with full contrast so the code scans in sunlight (FD-05), the
 * code as text and QR (FD-11), and which copy it is (UI-UX plan P2.1). Used online and at offline
 * start. "Add to calendar" needs the API, so the device copy leaves it out; directions search the
 * venue in the maps app with core `Linking` (no new module).
 */
export function TicketCard({ ticket: t, savedAt, fromDevice, stored }: { ticket: TicketCopy; savedAt: string; fromDevice: boolean; stored: boolean }) {
  const { m, f, errorMessage } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const { width } = useWindowDimensions();
  const calendar = useCalendarFile(t.bookingId);
  const venue = t.session.venue;
  const directions = () => {
    const q = encodeURIComponent(venue ?? '');
    Linking.openURL(Platform.OS === 'ios' ? `https://maps.apple.com/?q=${q}` : `geo:0,0?q=${q}`).catch((e: unknown) => Alert.alert(errorMessage(e)));
  };
  return (
    <View style={{ gap: 12 }}>
      {/* Shown whenever Hobbi couldn't be reached, even if the phone reports a connection (venue wifi, captive portals). */}
      {fromDevice ? <Notice text={f(m.offline.ticketFromDevice, { time: fmt.date(savedAt) })} /> : null}
      <View style={[styles.ticket, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <View style={styles.top}>
          <View style={{ alignSelf: 'flex-start' }}>
            <StatusBadge domain="booking" status="approved" />
          </View>
          <View style={{ gap: 2 }}>
            <Text size="2xl" weight="bold" accessibilityRole="header">
              {t.activity.title}
            </Text>
            <Text tone="muted">{t.club.name}</Text>
          </View>
          <View style={{ gap: 8 }}>
            <Fact icon={{ ios: 'calendar', android: 'calendar_today' }} text={fmt.sessionTime(t.session.startsAt, t.session.timezone)} />
            {venue ? <Fact icon={{ ios: 'mappin.and.ellipse', android: 'location_on' }} text={venue} /> : null}
            <Fact icon={{ ios: 'person', android: 'person' }} text={t.holderName} label={`${m.ticket.holder}: ${t.holderName}`} />
          </View>
        </View>
        <Perforation />
        <View style={styles.bottom}>
          <View style={[styles.qrFrame, { borderColor: colors.line }]}>
            <QrCode value={t.ticketCode} label={m.ticket.code} size={Math.min(200, width - 150)} />
          </View>
          {/* One unbroken line: check-in types exactly this code. */}
          <Text size="s" weight="semibold" selectable testID="ticket-code" style={{ fontFamily: MONO, letterSpacing: 0.5, writingDirection: 'ltr', textAlign: 'center' }}>
            {t.ticketCode}
          </Text>
          <Text size="s" tone="muted" style={{ textAlign: 'center' }}>
            {m.ticket.show}
          </Text>
        </View>
      </View>
      {!fromDevice && stored ? (
        <View style={styles.saved}>
          <SymbolView name={{ ios: 'checkmark.circle', android: 'check_circle' }} tintColor={colors.accentText} size={20} accessibilityElementsHidden importantForAccessibility="no" />
          <Text size="s" tone="muted" testID="ticket-offline-ready">
            {f(m.offline.ticketSaved, { time: fmt.date(savedAt, { timeStyle: 'short' }) })}
          </Text>
        </View>
      ) : null}
      {!fromDevice ? <Button variant="secondary" title={m.booking.calendar} loading={calendar.isPending} onPress={() => calendar.mutate()} testID="ticket-calendar" /> : null}
      {venue ? <Button variant="ghost" title={m.ticket.directions} onPress={directions} testID="ticket-directions" /> : null}
    </View>
  );
}

/** One line of the ticket with its icon; `label` is what a screen reader says when the text alone is unclear. */
function Fact({ icon, text, label }: { icon: Icon; text: string; label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.fact} accessible={!!label} accessibilityLabel={label}>
      <SymbolView name={icon} tintColor={colors.muted} size={20} accessibilityElementsHidden importantForAccessibility="no" />
      <Text style={{ flex: 1 }}>{text}</Text>
    </View>
  );
}

/** The tear line between the details and the code: a dashed rule with a notch at each edge. */
function Perforation() {
  const { colors } = useTheme();
  return (
    <View style={styles.perforation} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.notch, { start: -12, backgroundColor: colors.bg, borderColor: colors.line }]} />
      <View style={[styles.dash, { borderColor: colors.lineStrong }]} />
      <View style={[styles.notch, { end: -12, backgroundColor: colors.bg, borderColor: colors.line }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  ticket: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  top: { padding: 20, paddingBottom: 8, gap: 12 },
  bottom: { padding: 20, paddingTop: 8, gap: 10, alignItems: 'center' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  qrFrame: { padding: 10, borderWidth: 1, borderRadius: 16, backgroundColor: '#FFFFFF' },
  perforation: { height: 24, justifyContent: 'center' },
  notch: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 1 },
  dash: { marginHorizontal: 24, borderTopWidth: 1, borderStyle: 'dashed' },
  saved: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});

