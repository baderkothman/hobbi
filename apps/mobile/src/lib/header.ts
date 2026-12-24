import { isLiquidGlassAvailable } from 'expo-glass-effect';
import type { Stack } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform } from 'react-native';
import { useTheme } from './theme';

/**
 * Native stack headers: on iOS transparent with a system material (Liquid Glass on iOS 26) and large
 * titles; on Android the dense chrome tint.
 */
type StackOptions = Extract<NonNullable<ComponentProps<typeof Stack>['screenOptions']>, object>;

export function useHeaderOptions(): StackOptions {
  const { colors, materials, scheme } = useTheme();
  return {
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
  };
}
