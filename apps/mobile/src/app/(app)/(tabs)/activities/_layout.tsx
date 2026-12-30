import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { NotificationsButton } from '@/components/notifications-button';
import { useHeaderOptions } from '@/lib/header';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export default function ActivitiesStack() {
  const header = useHeaderOptions();
  const { m } = useI18n();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen
        name="index"
        options={{
          title: m.activities.title,
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <NewActivityButton />
              <NotificationsButton />
            </View>
          ),
        }}
      />
    </Stack>
  );
}

/** C07's "+" (Stitch): starts a new activity (C08). Its accessible name is the full action. */
function NewActivityButton() {
  const { m } = useI18n();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={m.activities.new}
      onPress={() => router.push('/club/activity/new')}
      hitSlop={8}
      testID="activity-new"
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={colors.accentText} strokeWidth={2} strokeLinecap="round">
        <Path d="M12 5v14M5 12h14" />
      </Svg>
    </Pressable>
  );
}
