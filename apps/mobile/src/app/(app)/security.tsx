import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { Button, Card, Notice, Screen, StatusBadge, Text, TextField } from '@/components/ui';
import { AccountGroup, accountContent } from '@/features/explorer-account-ui';
import { useI18n } from '@/lib/i18n';
import { api, meKey, useMe, useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

const sessionsKey = apiKey('/v1/auth/sessions');

/** E25 (native): where you're signed in, sign out of other devices, sign out; E28: delete the account. */
export default function Security() {
  const { m, f, formatRelative, errorMessage } = useI18n();
  const { colors } = useTheme();
  const { signOut } = useSession();
  const me = useMe();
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
  const otherSessions = list.filter((s) => !s.current);
  const updating = revoke.isPending || revokeOthers.isPending;

  return (
    <Screen contentStyle={accountContent}>
      <Text weight="semibold" size="l" accessibilityRole="header">{m.security.sessions}</Text>
      {sessions.isPending ? <ActivityIndicator color={colors.accentText} accessibilityLabel={m.common.loading} /> : null}
      {sessions.isError ? <Notice tone="danger" text={errorMessage(sessions.error)} /> : null}
      {revoke.isError || revokeOthers.isError ? <Notice tone="danger" text={errorMessage(revoke.error ?? revokeOthers.error)} /> : null}
      {list.filter((s) => s.current).map((s) => (
        <AccountGroup key={s.id}>
          <View style={styles.session}>
            <View style={styles.sessionCopy}>
              <Text weight="semibold">{s.kind === 'native' ? m.security.native : m.security.web}</Text>
              <Text tone="muted" size="s">{m.security.thisDevice}</Text>
            </View>
            <StatusBadge domain="account" status="active" />
          </View>
        </AccountGroup>
      ))}
      {otherSessions.length ? (
        <>
          <View style={styles.sectionHeading}>
            <Text size="l" weight="semibold" accessibilityRole="header" style={styles.sessionCopy}>{m.explore.otherSessions}</Text>
            <Button
              variant="ghost"
              title={m.security.revokeOthers}
              disabled={updating}
              onPress={() =>
                Alert.alert(m.security.revokeOthers, m.security.revokeOthersBody, [
                  { text: m.common.cancel, style: 'cancel' },
                  { text: m.security.revokeOthers, style: 'destructive', onPress: () => revokeOthers.mutate() },
                ])
              }
              style={styles.revokeAll}
            />
          </View>
          <AccountGroup>
            {otherSessions.map((s, index) => (
              <View key={s.id} style={[styles.session, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
                <View style={styles.sessionCopy}>
                  <Text weight="semibold">{s.kind === 'native' ? m.security.native : m.security.web}</Text>
                  <Text tone="muted" size="s">{f(m.security.lastActive, { time: formatRelative(s.lastActiveAt ?? s.createdAt) })}</Text>
                </View>
                <Button variant="ghost" title={m.security.revoke} disabled={updating} onPress={() => revoke.mutate(s.id)} style={styles.revoke} />
              </View>
            ))}
          </AccountGroup>
        </>
      ) : null}
      <Button variant="secondary" title={m.common.signOut} onPress={() => void signOut()} />
      {me.data && me.data.accountType !== 'admin' ? <DeleteAccount /> : null}
    </Screen>
  );
}

/**
 * E28 on native: the current password and a confirmation; the account then enters its grace period
 * and the app moves to the restricted session (A09). Refusals show as localized API errors.
 */
function DeleteAccount() {
  const { m, errorMessage } = useI18n();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const request = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/deletion', { body: { password } })),
    onSuccess: async () => {
      setPassword('');
      await queryClient.invalidateQueries({ queryKey: meKey });
    },
  });
  return (
    <Card testID="delete-account-card" style={[styles.deletion, { borderColor: colors.coralInk }]}>
      <Text size="l" tone="danger" weight="semibold" accessibilityRole="header">
        {m.deleteAccount.title}
      </Text>
      <Text tone="muted">{m.deleteAccount.body}</Text>
      <TextField
        label={m.deleteAccount.password}
        value={password}
        onChangeText={(v) => (setPassword(v), request.reset())}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        error={request.isError ? errorMessage(request.error) : undefined}
        testID="delete-password"
      />
      <Button
        variant="destructive"
        title={m.deleteAccount.submit}
        disabled={!password}
        loading={request.isPending}
        testID="delete-account"
        onPress={() =>
          Alert.alert(m.deleteAccount.confirmTitle, m.deleteAccount.confirmBody, [
            { text: m.common.cancel, style: 'cancel' },
            { text: m.deleteAccount.confirm, style: 'destructive', onPress: () => request.mutate() },
          ])
        }
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  session: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 12 },
  sessionCopy: { flex: 1, minWidth: 100, gap: 4 },
  sectionHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  revoke: { paddingHorizontal: 8, minHeight: 44 },
  revokeAll: { paddingHorizontal: 0, minHeight: 44, flexShrink: 1 },
  deletion: { gap: 12, borderRadius: 12, shadowOpacity: 0, elevation: 0 },
});
