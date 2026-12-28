import { Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, type ColorValue } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type SymbolName = SymbolViewProps['name'];

function icon(name: SymbolName) {
  return function TabIcon({ color }: { color: ColorValue }) {
    return <SymbolView name={name} tintColor={typeof color === 'string' ? color : undefined} size={24} resizeMode="scaleAspectFit" />;
  };
}

/**
 * Role tabs on a solid bar (FD-15: no Liquid Glass, so not the system tab bar, which iOS 26 draws as
 * glass). Explorers: Discover, Bookings, Community, Messages, Profile (last, UX law 12; Settings opens
 * from it; UI-UX plan D2). Clubs: Dashboard, Activities, Requests, Inbox, Settings. Hidden tabs can't
 * be navigated to.
 */
export default function TabsLayout() {
  const { m } = useI18n();
  const { colors } = useTheme();
  const club = useMe().data?.accountType === 'club';
  const forExplorer = club ? { href: null } : {};
  const forClub = club ? {} : { href: null };
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accentText,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="discover" options={{ ...forExplorer, title: m.tabs.discover, tabBarIcon: icon({ ios: 'safari', android: 'explore' }) }} />
      <Tabs.Screen name="bookings" options={{ ...forExplorer, title: m.tabs.bookings, tabBarIcon: icon({ ios: 'calendar', android: 'event' }) }} />
      <Tabs.Screen name="community" options={{ ...forExplorer, title: m.tabs.community, tabBarIcon: icon({ ios: 'person.3', android: 'groups' }) }} />
      <Tabs.Screen
        name="messages"
        options={{ ...forExplorer, title: m.tabs.messages, tabBarIcon: icon({ ios: 'bubble.left.and.bubble.right', android: 'chat' }) }}
      />
      <Tabs.Screen name="dashboard" options={{ ...forClub, title: m.clubHome.title, tabBarIcon: icon({ ios: 'square.grid.2x2', android: 'dashboard' }) }} />
      <Tabs.Screen
        name="activities"
        options={{ ...forClub, title: m.activities.title, tabBarIcon: icon({ ios: 'calendar.badge.plus', android: 'event_note' }) }}
      />
      <Tabs.Screen name="requests" options={{ ...forClub, title: m.tabs.requests, tabBarIcon: icon({ ios: 'checklist', android: 'pending_actions' }) }} />
      <Tabs.Screen
        name="inbox"
        options={{ ...forClub, title: m.tabs.inbox, tabBarIcon: icon({ ios: 'bubble.left.and.bubble.right', android: 'chat' }) }}
      />
      <Tabs.Screen name="profile" options={{ ...forExplorer, title: m.tabs.profile, tabBarIcon: icon({ ios: 'person.crop.circle', android: 'account_circle' }) }} />
      <Tabs.Screen name="settings" options={{ ...forClub, title: m.tabs.settings, tabBarIcon: icon({ ios: 'gearshape', android: 'settings' }) }} />
    </Tabs>
  );
}
