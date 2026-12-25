import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty } from '@/components/kit';
import { Button, Card, Notice, Screen, Text, TextField } from '@/components/ui';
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

  if (media.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (media.isError)
    return (
      <Screen>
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
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text tone="muted">{m.mediaStatus.purposes[x.purpose]}</Text>
        <View style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: colors.surface }}>
          <Text size="s" weight="semibold" testID="media-status">
            {label}
          </Text>
        </View>
      </View>
      {x.url && x.kind === 'image' ? <Image source={{ uri: x.url }} contentFit="contain" style={{ height: 240, borderRadius: 20, backgroundColor: colors.surface }} accessibilityIgnoresInvertColors /> : null}
      {body ? <Text>{body}</Text> : null}
      {x.status === 'rejected' && !x.appealStatus ? (
        <Card testID="appeal-form">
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
          variant="ghost"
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
