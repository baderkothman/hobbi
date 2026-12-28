import { apiKey, flattenPages, nextCursor, unwrap, type components, type MediaView } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Notice, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { pickFile, uploadPicked } from '@/lib/upload';
import { Avatar, SocialAction } from './social';

type Story = components['schemas']['StoryView'];
type Group = { key: string; name: string; avatar: string | null; stories: Story[]; mine: boolean };
const SLIDE_MS = 5000;

/** Groups the feed by author (a person, or the club a story was posted as), oldest first in each. */
function groupStories(stories: Story[], meId: string | undefined): Group[] {
  const groups = new Map<string, Group>();
  for (const s of stories) {
    const key = s.club ? `club:${s.club.id}` : `person:${s.author?.id ?? 'unknown'}`;
    const g = groups.get(key) ?? { key, name: s.club?.name ?? s.author?.displayName ?? '', avatar: s.club ? null : (s.author?.avatar?.url ?? null), stories: [], mine: !s.club && s.author?.id === meId };
    g.stories.push(s);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, stories: [...g.stories].reverse() }));
}

/**
 * E14 on native: the stories rail on the feed (people and clubs you follow, and your own, for 24
 * hours), a full-screen viewer (tap the sides for previous/next, auto-advance with pause, delete your
 * own) and
 * "Add a story" for explorers.
 */
export function StoriesRail() {
  const { m, f } = useI18n();
  const { colors } = useTheme();
  const me = useMe();
  const stories = useInfiniteQuery({
    queryKey: apiKey('/v1/stories'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/stories', { params: { query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const groups = groupStories(flattenPages(stories.data?.pages), me.data?.id);
  const [open, setOpen] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  return (
    <View accessibilityLabel={m.explore.stories}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 4 }}>
        {me.data?.accountType === 'explorer' ? (
          <Pressable accessibilityRole="button" accessibilityLabel={m.explore.addStory} onPress={() => setComposing(true)} style={{ width: 64, alignItems: 'center', gap: 4 }} testID="story-add">
            <View style={{ width: 60, height: 60, borderRadius: 30, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Text size="xl" tone="accent">+</Text>
            </View>
            <Text size="xs" numberOfLines={1}>
              {m.explore.addStory}
            </Text>
          </Pressable>
        ) : null}
        {groups.map((g, i) => (
          <Pressable
            key={g.key}
            accessibilityRole="button"
            accessibilityLabel={f(m.explore.storyOf, { name: g.name })}
            onPress={() => setOpen(i)}
            style={{ width: 64, alignItems: 'center', gap: 4 }}
            testID={g.mine ? 'story-ring-mine' : 'story-ring'}
          >
            <View style={{ padding: 2, borderWidth: 2, borderColor: colors.accentText, borderRadius: 30 }}>
              <Avatar name={g.name || '?'} url={g.avatar} size={52} />
            </View>
            <Text size="xs" numberOfLines={1}>
              {g.mine ? m.explore.you : g.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {open !== null && groups[open] ? <StoryViewer groups={groups} start={open} onClose={() => setOpen(null)} /> : null}
      <StoryComposer visible={composing} onClose={() => setComposing(false)} />
    </View>
  );
}

function StoryViewer({ groups, start, onClose }: { groups: Group[]; start: number; onClose: () => void }) {
  const { m, errorMessage, rtl } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const [pos, setPos] = useState({ g: start, s: 0 });
  const [paused, setPaused] = useState(false);
  // No auto-advance under VoiceOver or TalkBack: the next story would arrive before the caption is read.
  const [reader, setReader] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setReader);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);
  const group = groups[pos.g];
  const story = group?.stories[pos.s];
  const step = (dir: 1 | -1) =>
    setPos((p) => {
      const g = groups[p.g]!;
      if (dir === 1) {
        if (p.s + 1 < g.stories.length) return { g: p.g, s: p.s + 1 };
        if (p.g + 1 < groups.length) return { g: p.g + 1, s: 0 };
        onClose();
        return p;
      }
      if (p.s > 0) return { g: p.g, s: p.s - 1 };
      if (p.g > 0) return { g: p.g - 1, s: groups[p.g - 1]!.stories.length - 1 };
      return p;
    });
  useEffect(() => {
    if (paused || reader) return;
    const t = setTimeout(() => step(1), SLIDE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart the timer per slide
  }, [pos, paused, reader]);
  const remove = useMutation({
    mutationFn: (storyId: string) => unwrap(api.DELETE('/v1/stories/{storyId}', { params: { path: { storyId } } })),
    onSuccess: async () => {
      onClose();
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/stories') });
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  if (!group || !story) return null;
  // Tap zones by reading direction: the side you read from goes back, the side you read towards goes
  // forward. The row is pinned left-to-right so this holds whether or not the layout itself is
  // mirrored (Expo Go keeps it left-to-right in Arabic, G-13). Each zone's label matches its action.
  const previousZone = <Pressable key="previous" accessibilityRole="button" accessibilityLabel={m.explore.previous} style={{ flex: 1 }} onPress={() => step(-1)} />;
  const nextZone = <Pressable key="next" accessibilityRole="button" accessibilityLabel={m.explore.next} style={{ flex: 2 }} onPress={() => step(1)} testID="story-next" />;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} presentationStyle="fullScreen">
      <SafeAreaView style={{ flex: 1, backgroundColor: '#18181B' }} testID="story-viewer">
        <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingTop: 8 }}>
          {group.stories.map((s, i) => (
            <View key={s.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= pos.s ? '#fff' : 'rgba(255,255,255,0.3)' }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8 }}>
          <Avatar name={group.name} url={group.avatar} size={36} />
          <View style={{ flex: 1 }}>
            <Text weight="semibold" style={{ color: '#fff' }}>{group.name}</Text>
            <Text size="xs" style={{ color: '#e4e4e7' }}>{fmt.date(story.createdAt, { timeStyle: 'short' })}</Text>
          </View>
          <SocialAction icon={paused ? 'play' : 'pause'} label={paused ? m.explore.play : m.explore.pause} onPress={() => setPaused((p) => !p)} testID="story-pause" inverted />
          <SocialAction icon="close" label={m.explore.close} onPress={onClose} testID="story-close" inverted />
        </View>
        <View style={{ flex: 1 }}>
          {story.media.url ? (
            <Image source={{ uri: story.media.url, cacheKey: story.media.mediaId }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel={story.caption ?? undefined} testID="story-image" />
          ) : (
            <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.1)' }} />
          )}
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row', direction: 'ltr' }}>
            {rtl ? [nextZone, previousZone] : [previousZone, nextZone]}
          </View>
        </View>
        {story.caption ? (
          <Text style={{ color: '#fff', padding: 12 }} testID="story-caption">
            {story.caption}
          </Text>
        ) : null}
        {group.mine ? (
          <View style={{ padding: 12 }}>
            <Button
              variant="secondary"
              title={m.explore.deleteStory}
              testID="story-delete"
              onPress={() => {
                setPaused(true);
                Alert.alert(m.explore.deleteStoryTitle, m.explore.deleteStoryBody, [
                  { text: m.common.cancel, style: 'cancel', onPress: () => setPaused(false) },
                  { text: m.explore.deleteConfirm, style: 'destructive', onPress: () => remove.mutate(story.id) },
                ]);
              }}
            />
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function StoryComposer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { m, errorMessage } = useI18n();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [media, setMedia] = useState<MediaView | null>(null);
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const close = () => {
    setMedia(null);
    setCaption('');
    onClose();
  };
  const publish = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/stories', { body: { mediaId: media!.id, ...(caption.trim() ? { caption: caption.trim() } : {}) } })),
    onSuccess: async () => {
      close();
      Alert.alert(m.explore.storyPublished);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/stories') });
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  async function choose() {
    const picked = await pickFile('photo', 'story');
    if (!picked) return;
    setUploading(true);
    try {
      setMedia(await uploadPicked(picked, 'story'));
    } catch (e) {
      Alert.alert(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            <Text size="2xl" weight="bold" accessibilityRole="header">{m.explore.addStory}</Text>
            <Button variant="secondary" title={m.explore.pickPhoto} loading={uploading} onPress={() => void choose()} testID="story-pick" />
            {media ? (
              <View testID="story-photo-ready"><Notice text={m.explore.photoReady} /></View>
            ) : null}
            <TextField label={m.explore.storyCaption} value={caption} onChangeText={setCaption} maxLength={200} returnKeyType="done" testID="story-caption-input" />
          </ScrollView>
          <View style={{ paddingHorizontal: 20, paddingVertical: 12, gap: 4, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
            <Button title={m.explore.publishStory} loading={publish.isPending} disabled={!media || uploading} onPress={() => publish.mutate()} testID="story-publish" />
            <Button variant="ghost" title={m.common.cancel} onPress={close} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
