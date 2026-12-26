import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { Composer, PostCard } from '@/features/community';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { pickFile, uploadPicked } from '@/lib/upload';

type Post = components['schemas']['PostView'];

/**
 * C15 on native: the community's posts for moderators: post as the club, pin (at most 3, Q-42), hide
 * and show again (Q-44), and a story as the club (uploaded as club media).
 */
export default function ClubCommunity() {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const club = useMyClub().club;
  const clubId = club?.id ?? '';
  const params = { path: { clubId } };
  const [composing, setComposing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const posts = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/posts', params),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/posts', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const act = useMutation({
    mutationFn: ({ post, action }: { post: Post; action: 'pin' | 'unpin' | 'hide' | 'unhide' }) => {
      const p = { params: { path: { postId: post.id } } };
      if (action === 'pin') return unwrap(api.POST('/v1/posts/{postId}/pin', p));
      if (action === 'unpin') return unwrap(api.POST('/v1/posts/{postId}/unpin', p));
      if (action === 'hide') return unwrap(api.POST('/v1/posts/{postId}/hide', p));
      return unwrap(api.POST('/v1/posts/{postId}/unhide', p));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/posts') }),
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  async function story() {
    const picked = await pickFile('photo', 'story');
    if (!picked) return;
    setUploading(true);
    try {
      const media = await uploadPicked(picked, 'story', clubId);
      await unwrap(api.POST('/v1/stories', { body: { mediaId: media.id, actingClubId: clubId } }));
      Alert.alert(m.clubManage.storyShared);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/stories') });
    } catch (e) {
      Alert.alert(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }
  const list = flattenPages(posts.data?.pages);
  const pinned = list.filter((p) => p.pinned).length;
  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title={m.clubManage.postAsClub} onPress={() => setComposing(true)} style={{ flex: 1 }} testID="club-compose" />
        <Button variant="secondary" title={m.clubManage.clubStory} loading={uploading} onPress={() => void story()} style={{ flex: 1 }} testID="club-story" />
      </View>
      {posts.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : posts.isError ? (
        <Notice tone="danger" text={errorMessage(posts.error)} />
      ) : (
        list.map((p) => (
          <View key={p.id} style={{ gap: 6 }} testID={p.status === 'hidden' ? 'club-post-hidden' : 'club-post'}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {p.pinned ? (
                <Text size="s" weight="semibold" tone="accent">
                  {m.clubManage.pinned}
                </Text>
              ) : null}
              {p.status === 'hidden' ? (
                <Text size="s" weight="semibold" tone="danger">
                  {m.clubManage.hidden}
                </Text>
              ) : null}
              <View style={{ flex: 1 }} />
              {p.status === 'active' ? (
                <>
                  <Button variant="secondary" title={p.pinned ? m.clubManage.unpin : m.clubManage.pin} disabled={act.isPending || (!p.pinned && pinned >= 3)} onPress={() => act.mutate({ post: p, action: p.pinned ? 'unpin' : 'pin' })} testID="club-post-pin" style={{ paddingHorizontal: 14 }} />
                  <Button
                    variant="ghost"
                    title={m.clubManage.hide}
                    testID="club-post-hide"
                    style={{ paddingHorizontal: 14 }}
                    onPress={() =>
                      Alert.alert(m.clubManage.hideTitle, m.clubManage.hideBody, [
                        { text: m.common.cancel, style: 'cancel' },
                        { text: m.clubManage.hideConfirm, style: 'destructive', onPress: () => act.mutate({ post: p, action: 'hide' }) },
                      ])
                    }
                  />
                </>
              ) : p.status === 'hidden' ? (
                <Button variant="secondary" title={m.clubManage.unhide} onPress={() => act.mutate({ post: p, action: 'unhide' })} testID="club-post-unhide" style={{ paddingHorizontal: 14 }} />
              ) : null}
            </View>
            <PostCard post={p} />
          </View>
        ))
      )}
      <LoadMore query={posts} />
      {club ? <Composer community={{ id: club.id, name: club.name }} actAs visible={composing} onClose={() => setComposing(false)} /> : null}
    </Screen>
  );
}
