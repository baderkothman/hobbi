import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * Role tabs with the platform tab bar (Liquid Glass on iOS 26, Material 3 on Android). Explorers:
 * Discover, Bookings, Community, Messages, Profile (last, UX law 12; Settings opens from it; UI-UX plan D2). Clubs:
 * Dashboard, Activities, Requests, Inbox, Settings. Five each, so iOS adds no "More" tab. Hidden tabs
 * can't be navigated to.
 */
export default function TabsLayout() {
  const { m } = useI18n();
  const { colors } = useTheme();
  const club = useMe().data?.accountType === 'club';
  return (
    <NativeTabs
      tintColor={colors.accentText}
      // Android: Material 3 bar on the app surface with the brand indicator. iOS keeps the system glass.
      {...(Platform.OS === 'android' ? { backgroundColor: colors.surface, indicatorColor: colors.tealSoft } : {})}
    >
      <NativeTabs.Trigger name="discover" hidden={club}>
        <NativeTabs.Trigger.Label>{m.tabs.discover}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="safari" md="explore" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="bookings" hidden={club}>
        <NativeTabs.Trigger.Label>{m.tabs.bookings}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" md="event" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="community" hidden={club}>
        <NativeTabs.Trigger.Label>{m.tabs.community}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.3" md="groups" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="messages" hidden={club}>
        <NativeTabs.Trigger.Label>{m.tabs.messages}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right" md="chat" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="dashboard" hidden={!club}>
        <NativeTabs.Trigger.Label>{m.clubHome.title}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="square.grid.2x2" md="dashboard" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="activities" hidden={!club}>
        <NativeTabs.Trigger.Label>{m.activities.title}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar.badge.plus" md="event_note" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="requests" hidden={!club}>
        <NativeTabs.Trigger.Label>{m.tabs.requests}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="checklist" md="pending_actions" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="inbox" hidden={!club}>
        <NativeTabs.Trigger.Label>{m.tabs.inbox}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right" md="chat" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile" hidden={club}>
        <NativeTabs.Trigger.Label>{m.tabs.profile}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="account_circle" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings" hidden={!club}>
        <NativeTabs.Trigger.Label>{m.tabs.settings}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="gearshape" md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
