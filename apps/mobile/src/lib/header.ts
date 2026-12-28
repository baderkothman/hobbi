import type { Stack } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform } from 'react-native';
import { useTheme } from './theme';

/**
 * Native stack headers on a solid background (FD-15: no Liquid Glass, translucency or blur). iOS
 * keeps large titles.
 */
type StackOptions = Extract<NonNullable<ComponentProps<typeof Stack>['screenOptions']>, object>;

export function useHeaderOptions(): StackOptions {
  const { colors } = useTheme();
  return {
    contentStyle: { backgroundColor: colors.bg },
    headerTintColor: colors.accentText,
    headerTitleStyle: { color: colors.ink },
    headerLargeTitle: Platform.OS === 'ios',
    headerTransparent: false,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: colors.bg },
    headerLargeStyle: { backgroundColor: colors.bg },
    headerLargeTitleStyle: { color: colors.ink },
  };
}
