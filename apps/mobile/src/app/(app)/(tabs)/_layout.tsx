import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * Role tabs with the platform tab bar (Liquid Glass on iOS 26, Material 3 on Android). Explorers:
 * Discover, Bookings, Settings. Clubs: Dashboard, Activities, Requests, Settings. Hidden tabs can't be navigated to.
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
        <NativeTabs.Trigger.Icon sf="tray" md="inbox" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>{m.tabs.settings}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="gearshape" md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
