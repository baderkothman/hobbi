import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Button, Card, Notice, Screen, StatusBadge, Text } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api, useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

const sessionsKey = apiKey('/v1/auth/sessions');

/** E25 (native): where you're signed in, sign out of other devices, sign out. */
export default function Security() {
  const { m, f, formatRelative, errorMessage } = useI18n();
  const { colors } = useTheme();
  const { signOut } = useSession();
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => unwrap(api.GET('/v1/auth/sessions')) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: sessionsKey });
  const revoke = useMutation({
    mutationFn: (sessionId: string) => unwrap(api.DELETE('/v1/auth/sessions/{sessionId}', { params: { path: { sessionId } } })),
    onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
    onSettled: invalidate,
  });
  const revokeOthers = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/auth/sessions/revoke-others')),
    onSuccess: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
    onSettled: invalidate,
  });
  const list = sessions.data?.data ?? [];

  return (
    <Screen>
      <Card>
        <Text weight="semibold" size="l" accessibilityRole="header">
          {m.security.sessions}
        </Text>
        {sessions.isPending ? <ActivityIndicator color={colors.accentText} /> : null}
        {sessions.isError ? <Notice tone="danger" text={errorMessage(sessions.error)} /> : null}
        {revoke.isError || revokeOthers.isError ? <Notice tone="danger" text={errorMessage(revoke.error ?? revokeOthers.error)} /> : null}
        {list.map((s) => (
          <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text weight="medium">{s.kind === 'native' ? m.security.native : m.security.web}</Text>
              {s.current ? <StatusBadge domain="account" status="active" /> : null}
              <Text tone="muted" size="s">
                {s.current ? m.security.thisDevice : f(m.security.lastActive, { time: formatRelative(s.lastActiveAt ?? s.createdAt) })}
              </Text>
            </View>
            {!s.current ? <Button variant="ghost" title={m.security.revoke} onPress={() => revoke.mutate(s.id)} /> : null}
          </View>
        ))}
        {list.some((s) => !s.current) ? (
          <Button
            variant="destructive"
            title={m.security.revokeOthers}
            onPress={() =>
              Alert.alert(m.security.revokeOthers, m.security.revokeOthersBody, [
                { text: m.common.cancel, style: 'cancel' },
                { text: m.security.revokeOthers, style: 'destructive', onPress: () => revokeOthers.mutate() },
              ])
            }
          />
        ) : null}
      </Card>
      <Button variant="secondary" title={m.common.signOut} onPress={() => void signOut()} />
    </Screen>
  );
}
