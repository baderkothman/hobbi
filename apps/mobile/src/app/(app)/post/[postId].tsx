import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { LoadMore, QueryState } from '@/components/kit';
import { Button, Notice, Screen, Text } from '@/components/ui';
import { PostCard } from '@/features/community';
import { ReportButton } from '@/features/safety';
import { Avatar } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** E12 on native: the post, oldest-first comments, adding one, deleting what `viewer` allows. */
export default function PostDetail() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const { m, errorMessage, rtl } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const me = useMe();
  const queryClient = useQueryClient();
  const params = { path: { postId } };
  const post = useQuery({ queryKey: apiKey('/v1/posts/{postId}', params), queryFn: () => unwrap(api.GET('/v1/posts/{postId}', { params })) });
  const comments = useInfiniteQuery({
    queryKey: apiKey('/v1/posts/{postId}/comments', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/posts/{postId}/comments', { params: { ...params, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const [body, setBody] = useState('');
  // Comment counts also show in the feed and on club pages.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/posts/{postId}/comments', params) }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/posts/{postId}', params) }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/posts') }),
    ]);
  const add = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/posts/{postId}/comments', { params, body: { body: body.trim() } })),
    onSuccess: async () => {
      setBody('');
      await refresh();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const removeComment = useMutation({ mutationFn: (commentId: string) => unwrap(api.DELETE('/v1/comments/{commentId}', { params: { path: { commentId } } })), onSuccess: refresh, onError: (e) => Alert.alert(errorMessage(e)) });
  const removePost = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/posts/{postId}', { params })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') });
      router.back();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const list = flattenPages(comments.data?.pages);
  return (
    <Screen scroll={false} contentStyle={{ padding: 0, gap: 0 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
          <QueryState query={post}>
            {(p) => (
              <>
                <PostCard post={p} link={false} />
                {!p.viewer.canEdit ? <ReportButton targetType="post" targetId={p.id} testID="post-report" /> : null}
                {p.viewer.canDelete ? (
                  <Button
                    variant="ghost"
                    title={m.community.deletePost}
                    onPress={() =>
                      Alert.alert(m.community.deletePostTitle, m.community.deletePostBody, [
                        { text: m.common.cancel, style: 'cancel' },
                        { text: m.community.deletePost, style: 'destructive', onPress: () => removePost.mutate() },
                      ])
                    }
                  />
                ) : null}
              </>
            )}
          </QueryState>
          <Text size="l" weight="semibold" accessibilityRole="header">
            {m.community.comment}
          </Text>
          {comments.isPending ? (
            <ActivityIndicator />
          ) : comments.isError ? (
            <Notice tone="danger" text={errorMessage(comments.error)} />
          ) : list.length === 0 ? (
            <Text tone="muted">{m.community.noComments}</Text>
          ) : (
            list.map((c) => {
              const name = c.club?.name ?? c.author?.displayName ?? '';
              return (
                <View key={c.id} style={[styles.comment, { borderColor: colors.line }]} testID="comment">
                  <Avatar name={name} url={c.club ? null : c.author?.avatar?.url} size={36} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
                      <Text weight="semibold" size="s">{name}</Text>
                      <Text size="xs" tone="muted">{fmt.date(c.createdAt)}</Text>
                    </View>
                    <Text>{c.body}</Text>
                    {c.author && c.author.id !== me.data?.id ? <ReportButton targetType="comment" targetId={c.id} testID="comment-report" /> : null}
                    {c.viewer.canDelete ? <Button variant="ghost" title={m.community.deleteComment} onPress={() => removeComment.mutate(c.id)} /> : null}
                  </View>
                </View>
              );
            })
          )}
          <LoadMore query={comments} />
        </ScrollView>
        <View style={[styles.composer, { borderColor: colors.line, backgroundColor: colors.surface }]}>
          <TextInput
            accessibilityLabel={m.community.commentPlaceholder}
            placeholder={m.community.commentPlaceholder}
            placeholderTextColor={colors.muted}
            value={body}
            onChangeText={setBody}
            maxLength={2000}
            multiline
            style={[styles.field, { color: colors.ink, borderColor: colors.lineStrong, writingDirection: rtl ? 'rtl' : 'ltr' }]}
            testID="comment-body"
          />
          <Button title={m.community.send} disabled={!body.trim()} loading={add.isPending} onPress={() => add.mutate()} testID="comment-send" />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16 },
  comment: { flexDirection: 'row', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 12 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  field: { flex: 1, fontSize: 16, minHeight: 48, maxHeight: 120, padding: 10, borderWidth: 1, borderRadius: 12 },
});
