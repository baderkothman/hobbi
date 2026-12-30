import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Screen, Text } from '@/components/ui';
import { TicketCard } from '@/features/ticket-card';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { loadSavedTickets } from '@/lib/offline-tickets';
import { useTheme } from '@/lib/theme';

/**
 * Signed in, but the account can't be loaded because Hobbi can't be reached (UI-UX plan P2.1): the
 * tickets saved on this phone still open, so entry at a venue with no signal works. Retry leaves this
 * screen as soon as the account loads.
 */
export function OfflineStart({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const saved = useQuery({ queryKey: ['hobbi', 'saved-tickets'], queryFn: loadSavedTickets, staleTime: 0 });
  const [open, setOpen] = useState<string | null>(null);
  const tickets = saved.data ?? [];
  const chosen = tickets.find((t) => t.ticket.bookingId === open);
  return (
    <Screen>
      <View style={{ gap: 6, paddingTop: 48 }} testID="offline-start">
        <Text size="xl" weight="semibold" accessibilityRole="header">
          {m.offline.startTitle}
        </Text>
        {/* Once a ticket is open, its notice says the same: the code and QR stay on screen without scrolling. */}
        {chosen ? null : <Text>{m.offline.startBody}</Text>}
      </View>
      {chosen ? (
        <>
          <TicketCard ticket={chosen.ticket} savedAt={chosen.savedAt} fromDevice stored />
          <Button variant="secondary" title={m.ui.back} onPress={() => setOpen(null)} />
        </>
      ) : (
        <>
          {tickets.length === 0 && !saved.isPending ? <Text tone="muted">{m.offline.noTickets}</Text> : null}
          {tickets.map(({ ticket: t }) => (
            <Pressable
              key={t.bookingId}
              accessibilityRole="button"
              onPress={() => setOpen(t.bookingId)}
              testID="offline-ticket"
              style={{ gap: 2, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}
            >
              <Text weight="semibold">{t.activity.title}</Text>
              <Text size="s">{`${t.club.name} · ${fmt.sessionTime(t.session.startsAt, t.session.timezone)}`}</Text>
              <Text size="s" tone="accent" weight="semibold">
                {m.nextUp.ticket}
              </Text>
            </Pressable>
          ))}
        </>
      )}
      <Button variant="secondary" title={m.offline.retry} loading={retrying} onPress={onRetry} testID="offline-retry" />
    </Screen>
  );
}
