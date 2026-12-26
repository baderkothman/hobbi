import { Stack } from 'expo-router';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export default function AuthLayout() {
  const { colors } = useTheme();
  const { m } = useI18n();
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: colors.bg }, headerTintColor: colors.accentText, headerShadowVisible: false }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* A visible back control (UX law 3); the title stays in the screen body. */}
      <Stack.Screen name="sign-in" options={{ title: '', headerTransparent: true, headerBackTitle: m.common.appName }} />
      <Stack.Screen name="register" options={{ title: '', headerTransparent: true, headerBackTitle: m.common.appName }} />
      <Stack.Screen name="forgot-password" options={{ title: '', headerTransparent: true, headerBackTitle: m.signIn.submit }} />
    </Stack>
  );
}
