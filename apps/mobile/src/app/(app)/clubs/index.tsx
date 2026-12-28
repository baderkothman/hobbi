import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { Chip, Empty, LoadMore, VerifiedMark } from '@/components/kit';
import { Card, Notice, Screen, Text, TextField } from '@/components/ui';
import { useCategories } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** E05 on native: clubs by name, category and verification; opened from Discover. */
export default function ClubSearch() {
  const { m, locale, errorMessage } = useI18n();
  const { colors } = useTheme();
  const categories = useCategories();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  const query = { ...(q ? { q } : {}), ...(categoryId ? { categoryId: [categoryId] } : {}), ...(verifiedOnly ? { verifiedOnly: 'true' } : {}) };
  const clubs = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(clubs.data?.pages);
  return (
    <Screen>
      <TextField label={m.explore.searchClubs} placeholder={m.explore.searchClubs} hideLabel value={text} onChangeText={setText} autoCorrect={false} returnKeyType="search" testID="clubs-search" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label={m.discover.all} active={!categoryId} onPress={() => setCategoryId(null)} />
        <Chip label={m.explore.verifiedOnly} active={verifiedOnly} onPress={() => setVerifiedOnly((v) => !v)} testID="clubs-verified" />
        {(categories.data?.data ?? []).map((c) => (
          <Chip key={c.id} label={categoryName(locale, c.slug, c.name)} active={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
        ))}
      </ScrollView>
      {clubs.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : clubs.isError ? (
        <Notice tone="danger" text={errorMessage(clubs.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.explore.clubsEmpty} body={m.explore.clubsEmptyBody} />
      ) : (
        list.map((c) => (
          <Pressable key={c.id} accessibilityRole="link" onPress={() => router.push({ pathname: '/clubs/[clubId]', params: { clubId: c.id } })} testID="club-result">
            <Card style={{ minHeight: 80, flexDirection: 'row', alignItems: 'center' }}>
              {c.logo?.status === 'approved' && c.logo.url ? (
                <Image source={{ uri: c.logo.url, cacheKey: c.logo.mediaId }} style={{ width: 48, height: 48, borderRadius: 12 }} contentFit="cover" accessibilityIgnoresInvertColors />
              ) : (
                <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: colors.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Text size="l" weight="bold" tone="accent" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{c.name.trim().slice(0, 1)}</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  <Text weight="semibold" style={{ flexShrink: 1 }}>{c.name}</Text>
                  {c.verified ? <VerifiedMark /> : null}
                </View>
                {c.description ? <Text size="s" tone="muted" numberOfLines={2}>{c.description}</Text> : null}
              </View>
            </Card>
          </Pressable>
        ))
      )}
      <LoadMore query={clubs} />
    </Screen>
  );
}
