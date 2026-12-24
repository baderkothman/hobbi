import { Stack } from 'expo-router';
import { NotificationsButton } from '@/components/notifications-button';
import { useHeaderOptions } from '@/lib/header';
import { useI18n } from '@/lib/i18n';

export default function InboxStack() {
  const header = useHeaderOptions();
  const { m } = useI18n();
  return (
    <Stack screenOptions={header}>
      <Stack.Screen name="index" options={{ title: m.messages.clubInbox, headerRight: () => <NotificationsButton /> }} />
    </Stack>
  );
}
