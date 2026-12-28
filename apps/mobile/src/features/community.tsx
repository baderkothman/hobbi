import { apiKey, unwrap, type components, type MediaView } from '@hobbi/api-client';
import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { VerifiedMark } from '@/components/kit';
import { Button, Notice, Segmented, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { pickFile, uploadPicked } from '@/lib/upload';
import { Avatar, SocialAction, SocialIcon } from './social';

type Post = components['schemas']['PostView'];
type Page = { data: Post[] };

function patchPost(queryClient: ReturnType<typeof useQueryClient>, postId: string, change: (p: Post) => Post) {
  for (const path of ['/v1/feed', '/v1/clubs/{clubId}/posts'] as const)
    queryClient.setQueriesData<InfiniteData<Page>>({ queryKey: apiKey(path) }, (data) =>
      data ? { ...data, pages: data.pages.map((pg) => ({ ...pg, data: pg.data.map((p) => (p.id === postId ? change(p) : p)) })) } : data,
    );
  queryClient.setQueriesData<Post>({ queryKey: apiKey('/v1/posts/{postId}', { path: { postId } }) }, (p) => (p ? change(p) : p));
}

/** Likes are optimistic and roll back on error (BR-COM-7). */
export function useLike() {
  const { errorMessage } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (p: Post) =>
      p.viewer.liked
        ? unwrap(api.DELETE('/v1/posts/{postId}/like', { params: { path: { postId: p.id } } }))
        : unwrap(api.PUT('/v1/posts/{postId}/like', { params: { path: { postId: p.id } } })),
    onMutate: (p) => patchPost(queryClient, p.id, (x) => ({ ...x, likeCount: x.likeCount + (p.viewer.liked ? -1 : 1), viewer: { ...x.viewer, liked: !p.viewer.liked } })),
    onError: (e, p) => {
      patchPost(queryClient, p.id, () => p);
      Alert.alert(errorMessage(e));
    },
  });
}

function Heart({ filled }: { filled: boolean }) {
  const { colors } = useTheme();
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill={filled ? colors.coralInk : 'none'} stroke={filled ? colors.coralInk : colors.ink} strokeWidth={2} strokeLinejoin="round">
      <Path d="M19 14c1.5-1.5 3-3.3 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z" />
    </Svg>
  );
}

/** One post: author or club, community, text, images (in moderation: the author only, BR-COM-3), likes, comments. */
export function PostCard({ post, link = true }: { post: Post; link?: boolean }) {
  const { m, f } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const like = useLike();
  const pending = post.media.some((x) => x.status === 'pending_moderation');
  const authorName = post.club?.name ?? post.author?.displayName;
  const authorLink = post.club
    ? { pathname: '/clubs/[clubId]' as const, params: { clubId: post.club.id } }
    : post.author
      ? { pathname: '/person/[userId]' as const, params: { userId: post.author.id } }
      : null;
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]} testID="post">
      <View style={styles.postHeader}>
        {authorName && authorLink ? (
          <Pressable accessibilityRole="link" onPress={() => router.push(authorLink)} style={styles.author}>
            <Avatar name={authorName} url={post.club ? null : post.author?.avatar?.url} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text weight="semibold" style={{ flexShrink: 1 }}>{authorName}</Text>
                {post.club?.verified ? <VerifiedMark /> : null}
              </View>
              <Text size="xs" tone="muted">{fmt.date(post.createdAt)}</Text>
            </View>
          </Pressable>
        ) : <Text size="xs" tone="muted">{fmt.date(post.createdAt)}</Text>}
        {post.community && post.community.id !== post.club?.id ? (
          <Text size="s" tone="muted">{f(m.community.inCommunity, { club: post.community.name })}</Text>
        ) : null}
      </View>
      {post.body ? <Text>{post.body}</Text> : null}
      {post.media.map((x) => (x.url ? <Image key={x.mediaId} source={{ uri: x.url, cacheKey: x.mediaId }} style={[styles.image, x.status === 'pending_moderation' && { opacity: 0.6 }]} contentFit="cover" accessibilityIgnoresInvertColors /> : null))}
      {pending ? (
        <View testID="media-in-review">
          <Notice text={m.community.inReview} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: post.viewer.liked }}
          accessibilityLabel={post.viewer.liked ? m.community.unlike : m.community.like}
          onPress={() => like.mutate(post)}
          hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}
          testID="post-like"
        >
          <Heart filled={post.viewer.liked} />
          <Text size="s" testID="post-like-count">
            {f(m.community.likes, { n: fmt.number(post.likeCount) })}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="link"
          disabled={!link}
          onPress={() => router.push({ pathname: '/post/[postId]', params: { postId: post.id } })}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          testID="post-open"
        >
          <SocialIcon name="comment" color={colors.ink} />
          <Text size="s">{f(m.community.comments, { n: fmt.number(post.commentCount) })}</Text>
        </Pressable>
      </View>
    </View>
  );
}

type Visibility = 'public' | 'followers' | 'members';

/** E13 on native: text, who can see it, one photo uploaded privately (in review until approved). */
/** Up to 10 images per post (the contract's `mediaIds` limit). */
const MAX_IMAGES = 10;

/** `actAs`: staff with `community.moderate` post as the club in its own community (C15), with club media. */
export function Composer({ community, actAs, visible, onClose }: { community?: { id: string; name: string }; actAs?: boolean; visible: boolean; onClose: () => void }) {
  const { m, f, errorMessage } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useMe();
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<Visibility>(community ? 'members' : 'public');
  const [media, setMedia] = useState<{ media: MediaView; preview: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const publish = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/v1/posts', { body: { body: body.trim(), visibility, ...(community ? { communityClubId: community.id } : {}), ...(community && actAs ? { actingClubId: community.id } : {}), mediaIds: media.map((x) => x.media.id) } })),
    onSuccess: async () => {
      setBody('');
      setMedia([]);
      onClose();
      await Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/posts') })]);
    },
  });
  async function addPhoto() {
    try {
      const picked = await pickFile('photo', 'post');
      if (!picked) return;
      setUploading(true);
      const uploaded = await uploadPicked(picked, 'post', actAs && community ? community.id : undefined);
      setMedia((list) => [...list, { media: uploaded, preview: picked.uri }].slice(0, MAX_IMAGES));
    } catch (e) {
      Alert.alert(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }
  const options: Visibility[] = community ? ['members', 'followers', 'public'] : ['public', 'followers'];
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
        <View style={styles.composerHeader}>
          <SocialAction icon="close" label={m.common.cancel} onPress={onClose} />
          <Text size="xl" weight="semibold" accessibilityRole="header" style={{ flex: 1 }}>
            {community ? f(m.community.composeIn, { club: community.name }) : m.community.compose}
          </Text>
        </View>
        {me.data && !actAs ? (
          <View style={styles.author}>
            <Avatar name={me.data.displayName} url={me.data.avatar?.url} />
            <Text weight="semibold" style={{ flex: 1 }}>{me.data.displayName}</Text>
          </View>
        ) : null}
        {publish.error ? <Notice tone="danger" text={errorMessage(publish.error)} /> : null}
        <TextField label={m.community.body} value={body} onChangeText={setBody} maxLength={5000} multiline style={{ minHeight: 120, textAlignVertical: 'top', paddingTop: 12 }} testID="compose-body" />
        <Text weight="semibold" size="s">
          {m.community.visibility}
        </Text>
        <Segmented label={m.community.visibility} value={visibility} onChange={setVisibility} options={options.map((v) => ({ value: v, label: m.community.visibilityOptions[v] }))} />
        {media.length < MAX_IMAGES ? <Button variant="secondary" title={m.community.addImage} loading={uploading} onPress={() => void addPhoto()} testID="compose-photo" /> : null}
        {media.length > 0 ? (
          <View testID="compose-media-added" style={{ gap: 8 }}>
            <Text size="s" testID="compose-media-count">
              {f(m.community.imagesAdded, { n: String(media.length), max: String(MAX_IMAGES) })}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {media.map(({ media: item, preview }) => (
                <Image key={item.id} source={{ uri: preview }} style={styles.preview} contentFit="cover" accessibilityIgnoresInvertColors />
              ))}
            </ScrollView>
            <Notice text={m.community.inReview} />
            <Button variant="ghost" title={m.community.clearImages} onPress={() => setMedia([])} />
          </View>
        ) : null}
        <Button title={m.community.publish} loading={publish.isPending} disabled={(!body.trim() && media.length === 0) || uploading} onPress={() => publish.mutate()} testID="compose-publish" />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: 1, padding: 14, gap: 12 },
  postHeader: { gap: 4 },
  author: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: 10 },
  composerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  preview: { width: 96, height: 96, borderRadius: 10 },
});
