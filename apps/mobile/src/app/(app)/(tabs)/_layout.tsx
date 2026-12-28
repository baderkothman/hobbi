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
  const tab = (name: string, title: string, sf: SymbolName, role: 'explorer' | 'club') => (
    <Tabs.Screen
      key={name}
      name={name}
      options={{
        ...((role === 'club') !== club ? { href: null } : {}),
        title,
        tabBarIcon: icon(sf),
        // The plain title, not React Navigation's "Title, tab, 2 of 5": the button is found by its name (Maestro, VoiceOver).
        tabBarAccessibilityLabel: title,
        tabBarButtonTestID: `tab-${name}`,
      }}
    />
  );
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
      {tab('discover', m.tabs.discover, { ios: 'safari', android: 'explore' }, 'explorer')}
      {tab('bookings', m.tabs.bookings, { ios: 'calendar', android: 'event' }, 'explorer')}
      {tab('community', m.tabs.community, { ios: 'person.3', android: 'groups' }, 'explorer')}
      {tab('messages', m.tabs.messages, { ios: 'bubble.left.and.bubble.right', android: 'chat' }, 'explorer')}
      {tab('dashboard', m.clubHome.title, { ios: 'square.grid.2x2', android: 'dashboard' }, 'club')}
      {tab('activities', m.activities.title, { ios: 'calendar.badge.plus', android: 'event_note' }, 'club')}
      {tab('requests', m.tabs.requests, { ios: 'checklist', android: 'pending_actions' }, 'club')}
      {tab('inbox', m.tabs.inbox, { ios: 'bubble.left.and.bubble.right', android: 'chat' }, 'club')}
      {tab('profile', m.tabs.profile, { ios: 'person.crop.circle', android: 'account_circle' }, 'explorer')}
      {tab('settings', m.tabs.settings, { ios: 'gearshape', android: 'settings' }, 'club')}
    </Tabs>
  );
}
