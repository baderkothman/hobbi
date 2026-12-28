import { Stack } from 'expo-router';
import { useTicketSync } from '@/features/tickets';
import { useHeaderOptions } from '@/lib/header';
import { useI18n } from '@/lib/i18n';
import { RealtimeProvider } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { ExplorerTheme } from '@/lib/theme';

/**
 * Signed-in explorers and clubs: the role's tabs, plus detail screens pushed over them.
 * `index` only redirects to the role's first tab.
 */
/** Saves upcoming tickets wherever the explorer is in the app, not only after opening Bookings (UI-UX plan P2.1). */
function TicketSync() {
  useTicketSync(true);
  return null;
}

export default function AppLayout() {
  const explorer = useMe().data?.accountType === 'explorer';
  return (
    <ExplorerTheme enabled={explorer}>
      <AppStack />
    </ExplorerTheme>
  );
}

function AppStack() {
  const header = useHeaderOptions();
  const { m } = useI18n();
  return (
    <RealtimeProvider>
      <TicketSync />
      {/* Back buttons show only the chevron: the previous title can be long, and a route group has none. */}
      <Stack screenOptions={{ ...header, headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        {/* Its title is the back button's accessible name on iOS (the button shows only the chevron). */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: m.ui.back }} />
        <Stack.Screen name="activity/[activityId]" options={{ title: '', headerLargeTitle: false }} />
        <Stack.Screen name="booking/[bookingId]/index" options={{ title: m.booking.title, headerLargeTitle: false }} />
        <Stack.Screen name="booking/[bookingId]/ticket" options={{ title: m.ticket.title, headerLargeTitle: false }} />
        <Stack.Screen name="session/[sessionId]/index" options={{ title: m.roster.title, headerLargeTitle: false }} />
        <Stack.Screen name="session/[sessionId]/waitlist" options={{ title: m.sessionWaitlist.title, headerLargeTitle: false }} />
        <Stack.Screen name="club/new" options={{ title: m.clubNew.title, headerLargeTitle: false }} />
        <Stack.Screen name="club/verification" options={{ title: m.verification.title, headerLargeTitle: false }} />
        <Stack.Screen name="club/locations" options={{ title: m.locations.title, headerLargeTitle: false }} />
        <Stack.Screen name="club/activity/new" options={{ title: m.editor.newTitle, headerLargeTitle: false }} />
        <Stack.Screen name="club/activity/[activityId]/edit" options={{ title: m.editor.editTitle, headerLargeTitle: false }} />
        <Stack.Screen name="club/activity/[activityId]/schedule" options={{ title: m.schedule.title, headerLargeTitle: false }} />
        <Stack.Screen name="clubs/[clubId]" options={{ title: '', headerLargeTitle: false }} />
        <Stack.Screen name="post/[postId]" options={{ title: m.community.comment, headerLargeTitle: false }} />
        <Stack.Screen name="conversation/[conversationId]" options={{ title: m.messages.title, headerLargeTitle: false }} />
        <Stack.Screen name="person/[userId]" options={{ title: '', headerLargeTitle: false }} />
        <Stack.Screen name="club/members" options={{ title: m.members.title, headerLargeTitle: false }} />
        <Stack.Screen name="notifications" options={{ title: m.notifications.title, headerLargeTitle: false }} />
        <Stack.Screen name="waitlist/[entryId]" options={{ title: m.offer.title, headerLargeTitle: false }} />
        <Stack.Screen name="media/[mediaId]" options={{ title: m.mediaStatus.title, headerLargeTitle: false }} />
        <Stack.Screen name="security" options={{ title: m.security.title, headerLargeTitle: false }} />
        <Stack.Screen name="report" options={{ title: m.safety.report, headerLargeTitle: false, presentation: 'modal' }} />
        <Stack.Screen name="blocked" options={{ title: m.safety.blockedTitle, headerLargeTitle: false }} />
        <Stack.Screen name="club/reports" options={{ title: m.safety.clubReportsTitle, headerLargeTitle: false }} />
        <Stack.Screen name="club/profile" options={{ title: m.clubManage.profile, headerLargeTitle: false }} />
        <Stack.Screen name="club/settings" options={{ title: m.clubManage.settings, headerLargeTitle: false }} />
        <Stack.Screen name="club/subscription" options={{ title: m.clubManage.subscription, headerLargeTitle: false }} />
        <Stack.Screen name="club/reviews" options={{ title: m.clubManage.reviews, headerLargeTitle: false }} />
        <Stack.Screen name="club/team" options={{ title: m.clubManage.team, headerLargeTitle: false }} />
        <Stack.Screen name="club/audience" options={{ title: m.clubManage.audience, headerLargeTitle: false }} />
        <Stack.Screen name="club/analytics" options={{ title: m.clubManage.analytics, headerLargeTitle: false }} />
        <Stack.Screen name="club/exports" options={{ title: m.clubManage.exports, headerLargeTitle: false }} />
        <Stack.Screen name="club/community" options={{ title: m.clubManage.community, headerLargeTitle: false }} />
        <Stack.Screen name="club/broadcast" options={{ title: m.clubManage.broadcast, headerLargeTitle: false }} />
        <Stack.Screen name="club/campaigns" options={{ title: m.clubManage.campaigns, headerLargeTitle: false }} />
        <Stack.Screen name="club/campaign/[campaignId]" options={{ title: m.clubManage.campaigns, headerLargeTitle: false }} />
        <Stack.Screen name="me/edit" options={{ title: m.explore.editTitle, headerLargeTitle: false }} />
        <Stack.Screen name="me/reviews" options={{ title: m.explore.reviewsTitle, headerLargeTitle: false }} />
        <Stack.Screen name="interests" options={{ title: m.explore.interestsTitle, headerLargeTitle: false }} />
        <Stack.Screen name="people" options={{ title: m.explore.peopleTitle, headerLargeTitle: false }} />
        <Stack.Screen name="connections/[userId]" options={{ title: m.explore.connections, headerLargeTitle: false }} />
        <Stack.Screen name="clubs/index" options={{ title: m.explore.clubsTitle, headerLargeTitle: false }} />
      </Stack>
    </RealtimeProvider>
  );
}
