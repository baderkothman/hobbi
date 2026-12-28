import { useLocalSearchParams } from 'expo-router';
import { QueryState } from '@/components/kit';
import { Screen } from '@/components/ui';
import { TicketCard } from '@/features/ticket-card';
import { useTicket } from '@/features/tickets';

/** E09 on native: the live ticket, saved on the device; with no connection, the saved copy (UI-UX plan P2.1). */
export default function TicketScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const ticket = useTicket(bookingId);
  return (
    <Screen>
      <QueryState query={ticket}>{(t) => <TicketCard {...t} />}</QueryState>
    </Screen>
  );
}
