import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { Empty } from '@/components/kit';
import { Button, Card, Notice, Screen, Text, TextField } from '@/components/ui';
import { AccountGroup, accountContent } from '@/features/explorer-account-ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * E29 on native: an upload's status for its owner. Rejected media can be appealed once (BR-MED-6) or
 * deleted; the appeal's status shows until it is decided, and that decision is final.
 */
export default function MediaStatus() {
  const { mediaId } = useLocalSearchParams<{ mediaId: string }>();
  const { m, f, errorMessage } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { mediaId } };
  const media = useQuery({ queryKey: apiKey('/v1/media/{mediaId}', params), queryFn: () => unwrap(api.GET('/v1/media/{mediaId}', { params })) });
  const [statement, setStatement] = useState('');
  const appeal = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/media/{mediaId}/appeals', { params, body: { statement: statement.trim() } })),
    onSuccess: async () => {
      setStatement('');
      Alert.alert(m.mediaStatus.appealSent);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/media/{mediaId}', params) });
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/media/{mediaId}', { params })),
    onSuccess: () => {
      Alert.alert(m.mediaStatus.deleted);
      router.back();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  if (media.isPending) return <Screen contentStyle={accountContent}><ActivityIndicator accessibilityLabel={m.common.loading} /></Screen>;
  if (media.isError)
    return (
      <Screen contentStyle={accountContent}>
        {media.error instanceof ApiError && media.error.failure.kind === 'not_found' ? (
          <Empty title={m.mediaStatus.gone} />
        ) : (
          <>
            <Notice tone="danger" text={errorMessage(media.error)} />
            <Button variant="secondary" title={m.common.retry} onPress={() => void media.refetch()} />
          </>
        )}
      </Screen>
    );
  const x = media.data;
  const label = m.mediaStatus.statuses[x.status as keyof typeof m.mediaStatus.statuses] ?? x.status;
  const body =
    x.status === 'pending_moderation'
      ? m.mediaStatus.pendingBody
      : x.status === 'approved'
        ? m.mediaStatus.approvedBody
        : x.status === 'rejected'
          ? m.mediaStatus.rejectedBody
          : x.status === 'failed'
            ? f(m.mediaStatus.failedBody, { reason: x.failureReason ?? '' })
            : null;
  return (
    <Screen contentStyle={accountContent}>
      <AccountGroup>
        {x.url && x.kind === 'image' ? (
          <Image source={{ uri: x.url }} contentFit="contain" style={[styles.preview, { backgroundColor: colors.bg }]} accessibilityIgnoresInvertColors accessibilityLabel={m.mediaStatus.purposes[x.purpose]} />
        ) : null}
        <View style={styles.mediaCopy}>
          <View style={styles.heading}>
            <View style={styles.identity}>
              <Text size="l" weight="semibold" accessibilityRole="header">{m.mediaStatus.purposes[x.purpose]}</Text>
              <Text size="s" tone="muted">{fmt.date(x.createdAt, { dateStyle: 'medium' })}</Text>
            </View>
            <View style={[styles.badge, { backgroundColor: x.status === 'rejected' || x.status === 'failed' ? colors.coralSoft : colors.tealSoft }]}>
              <Text size="s" tone={x.status === 'rejected' || x.status === 'failed' ? 'danger' : 'accent'} weight="semibold" testID="media-status">
                {label}
              </Text>
            </View>
          </View>
          {body ? <Text tone="muted">{body}</Text> : null}
        </View>
      </AccountGroup>
      {x.status === 'rejected' && !x.appealStatus ? (
        <Card testID="appeal-form" style={styles.appeal}>
          <Text size="l" weight="semibold" accessibilityRole="header">
            {m.mediaStatus.appealTitle}
          </Text>
          <TextField label={m.mediaStatus.appealLabel} value={statement} onChangeText={setStatement} maxLength={1000} multiline testID="appeal-statement" style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }} />
          <Button title={m.mediaStatus.appealSend} disabled={statement.trim().length < 3} loading={appeal.isPending} onPress={() => appeal.mutate()} testID="appeal-send" />
        </Card>
      ) : null}
      {x.appealStatus === 'open' || x.appealStatus === 'escalated' ? (
        <View testID="appeal-open">
          <Notice text={m.mediaStatus.appealOpen} />
        </View>
      ) : x.appealStatus === 'rejected' ? (
        <Notice text={m.mediaStatus.appealRejected} />
      ) : null}
      {x.status === 'rejected' || x.status === 'failed' ? (
        <Button
          variant="destructive"
          loading={remove.isPending}
          title={m.mediaStatus.delete}
          testID="media-delete"
          onPress={() =>
            Alert.alert(m.mediaStatus.deleteTitle, m.mediaStatus.deleteBody, [
              { text: m.common.cancel, style: 'cancel' },
              { text: m.mediaStatus.delete, style: 'destructive', onPress: () => remove.mutate() },
            ])
          }
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { height: 240, borderTopStartRadius: 12, borderTopEndRadius: 12 },
  mediaCopy: { gap: 12, padding: 14 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 },
  identity: { flexGrow: 1, flexBasis: 148, gap: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  appeal: { borderRadius: 12, elevation: 0, shadowOpacity: 0 },
});
