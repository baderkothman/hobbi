import { View } from 'react-native';
import { Button, LogoMark, Screen, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';

/** FD-03: the admin console is web only. An admin signing in on the app sees this, plus sign-out. */
export default function AdminOnWeb() {
  const { m } = useI18n();
  const { signOut } = useSession();
  return (
    <Screen scroll={false} edges={['top', 'bottom']} contentStyle={{ justifyContent: 'center', alignItems: 'center' }}>
      <LogoMark size={64} />
      <Text size="2xl" weight="bold" accessibilityRole="header" style={{ textAlign: 'center' }} testID="admin-web-only">
        {m.states.adminTitle}
      </Text>
      <Text tone="muted" style={{ textAlign: 'center' }}>
        {m.states.adminBody}
      </Text>
      <View style={{ alignSelf: 'stretch' }}>
        <Button variant="secondary" title={m.common.signOut} onPress={() => void signOut()} />
      </View>
    </Screen>
  );
}
