import { Stack } from 'expo-router';
import { useHeaderOptions } from '@/lib/header';
import { useI18n } from '@/lib/i18n';
import { RealtimeProvider } from '@/lib/realtime';

/**
 * Signed-in explorers and clubs: the role's tabs, plus detail screens pushed over them.
 * `index` only redirects to the role's first tab.
 */
export default function AppLayout() {
  const header = useHeaderOptions();
  const { m } = useI18n();
  return (
    <RealtimeProvider>
      {/* Back buttons show only the chevron: the previous title can be long, and a route group has none. */}
      <Stack screenOptions={{ ...header, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        {/* Its title is the back button's accessible name on iOS (the button shows only the chevron). */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: m.ui.back }} />
        <Stack.Screen name="activity/[activityId]" options={{ title: '', headerLargeTitle: false }} />
        <Stack.Screen name="booking/[bookingId]/index" options={{ title: m.booking.title, headerLargeTitle: false }} />
        <Stack.Screen name="booking/[bookingId]/ticket" options={{ title: m.ticket.title, headerLargeTitle: false }} />
        <Stack.Screen name="session/[sessionId]" options={{ title: m.roster.title, headerLargeTitle: false }} />
        <Stack.Screen name="notifications" options={{ title: m.notifications.title, headerLargeTitle: false }} />
        <Stack.Screen name="waitlist/[entryId]" options={{ title: m.offer.title, headerLargeTitle: false }} />
        <Stack.Screen name="security" options={{ title: m.security.title, headerLargeTitle: false }} />
      </Stack>
    </RealtimeProvider>
  );
}
