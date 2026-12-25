import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { LoadMore, QueryState } from '@/components/kit';
import { Button, Card, Screen, Text, TextField } from '@/components/ui';
import { PostCard } from '@/features/community';
import { ReportButton } from '@/features/safety';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';

/** E12 on native: the post, oldest-first comments, adding one, deleting what `viewer` allows. */
export default function PostDetail() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const { m, errorMessage } = useI18n();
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
    <Screen>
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
      ) : list.length === 0 ? (
        <Text tone="muted">{m.community.noComments}</Text>
      ) : (
        list.map((c) => (
          <Card key={c.id} style={{ gap: 4, padding: 12 }} testID="comment">
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <Text weight="semibold" size="s">
                {c.club?.name ?? c.author?.displayName ?? ''}
              </Text>
              <Text size="xs" tone="muted">
                {fmt.date(c.createdAt)}
              </Text>
            </View>
            <Text>{c.body}</Text>
            {c.author && c.author.id !== me.data?.id ? <ReportButton targetType="comment" targetId={c.id} testID="comment-report" /> : null}
            {c.viewer.canDelete ? <Button variant="ghost" title={m.community.deleteComment} onPress={() => removeComment.mutate(c.id)} /> : null}
          </Card>
        ))
      )}
      <LoadMore query={comments} />
      <TextField label={m.community.commentPlaceholder} value={body} onChangeText={setBody} maxLength={2000} multiline testID="comment-body" />
      <Button title={m.community.send} disabled={!body.trim()} loading={add.isPending} onPress={() => add.mutate()} testID="comment-send" />
    </Screen>
  );
}
