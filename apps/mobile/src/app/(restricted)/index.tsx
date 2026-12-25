import { unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { ArchArt, Button, Notice, Screen, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api, meKey, useMe, useSession } from '@/lib/session';

/** A09: restricted session of an account awaiting deletion (BR-ACC-8). */
export default function PendingDeletion() {
  const { m, f, formatDateTime, errorMessage } = useI18n();
  const me = useMe();
  const { signOut } = useSession();
  const queryClient = useQueryClient();
  const keep = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/me/deletion')),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meKey }),
  });
  const scheduled = me.data?.deletion?.scheduledFor;
  return (
    <Screen scroll={false} edges={['top', 'bottom']} contentStyle={{ justifyContent: 'center', alignItems: 'center' }}>
      <ArchArt />
      <Text size="2xl" weight="bold" accessibilityRole="header" style={{ textAlign: 'center' }} testID="pending-deletion-title">
        {m.pendingDeletion.title}
      </Text>
      {scheduled ? (
        <Text tone="muted" style={{ textAlign: 'center' }}>
          {f(m.pendingDeletion.body, { date: formatDateTime(scheduled, { dateStyle: 'long' }) })}
        </Text>
      ) : null}
      {keep.isError ? <Notice tone="danger" text={errorMessage(keep.error)} /> : null}
      <View style={{ alignSelf: 'stretch', gap: 10 }}>
        <Button title={m.pendingDeletion.keep} loading={keep.isPending} onPress={() => keep.mutate()} testID="keep-account" />
        <Button variant="ghost" title={m.common.signOut} onPress={() => void signOut()} />
      </View>
    </Screen>
  );
}
