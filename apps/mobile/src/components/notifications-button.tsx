import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useI18n } from '@/lib/i18n';
import { unreadKey, type UnreadCounts } from '@/lib/realtime';
import { useTheme } from '@/lib/theme';
import { Text } from './ui';

/** Header button for E20 with the unread count from the realtime `unread.counts` event (no polling). */
export function NotificationsButton() {
  const { m, f } = useI18n();
  const { colors } = useTheme();
  const unread = useQuery<UnreadCounts | null>({ queryKey: unreadKey, queryFn: () => null, enabled: false, initialData: null }).data?.notifications ?? 0;
  const label = unread > 0 ? `${m.notifications.open}, ${f(m.notifications.unread, { n: String(unread) })}` : m.notifications.open;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push('/notifications')} hitSlop={8} testID="notifications-bell" style={styles.button}>
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </Svg>
      {unread > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.primary }]} testID="notifications-count">
          <Text size="xs" weight="bold" tone="onPrimary" style={{ lineHeight: 16 }}>
            {unread > 99 ? '99+' : String(unread)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, end: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
});
