import { Stack } from 'expo-router';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

/** Auth screens under a solid header with a hairline (Stitch A02/A03, FD-15). */
export default function AuthLayout() {
  const { colors } = useTheme();
  const { m } = useI18n();
  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.ink,
        headerTitleStyle: { color: colors.ink },
        headerStyle: { backgroundColor: colors.surface },
        headerShadowVisible: true,
        headerTitleAlign: 'center',
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* A visible back control (UX law 3); the screen's own title stays in its body. */}
      <Stack.Screen name="sign-in" options={{ title: m.common.appName }} />
      <Stack.Screen name="register" options={{ title: m.common.appName }} />
      <Stack.Screen name="forgot-password" options={{ title: m.signIn.submit }} />
    </Stack>
  );
}
