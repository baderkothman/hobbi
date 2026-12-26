import { Stack } from 'expo-router';
import { useHeaderOptions } from '@/lib/header';
import { useI18n } from '@/lib/i18n';

export default function ProfileStack() {
  const header = useHeaderOptions();
  const { m } = useI18n();
  return (
    <Stack screenOptions={{ ...header, headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="index" options={{ title: m.tabs.profile }} />
      <Stack.Screen name="settings" options={{ title: m.tabs.settings, headerLargeTitle: false }} />
    </Stack>
  );
}
