import { isLiquidGlassAvailable } from 'expo-glass-effect';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { RealtimeProvider } from '@/lib/realtime';
import { useTheme } from '@/lib/theme';

/**
 * Signed-in explorers and clubs. Headers are native: on iOS they are transparent with a system
 * material (Liquid Glass on iOS 26) and large titles; on Android they use the dense chrome tint.
 * Role tabs (NativeTabs) arrive with the first Phase 4 tab screens.
 */
export default function AppLayout() {
  const { colors, materials, scheme } = useTheme();
  const { m } = useI18n();
  return (
    <RealtimeProvider>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.accentText,
          headerTitleStyle: { color: colors.ink },
          headerLargeTitle: Platform.OS === 'ios',
          headerTransparent: Platform.OS === 'ios',
          // iOS 26 draws Liquid Glass headers with scroll-edge effects itself; older iOS gets a material blur.
          headerBlurEffect:
            Platform.OS === 'ios' && !isLiquidGlassAvailable() ? (scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight') : undefined,
          headerStyle: Platform.OS === 'android' ? { backgroundColor: materials.chromeDense.fill } : undefined,
          headerLargeTitleStyle: { color: colors.ink },
        }}
      >
        <Stack.Screen name="index" options={{ title: m.common.settings }} />
        <Stack.Screen name="security" options={{ title: m.security.title, headerLargeTitle: false }} />
      </Stack>
    </RealtimeProvider>
  );
}
