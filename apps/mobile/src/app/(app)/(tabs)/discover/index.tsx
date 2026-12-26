import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, ActivityIndicator, ScrollView, View } from 'react-native';
import { ActivityCard, Chip, Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { router } from 'expo-router';
import { currentPoint } from '@/lib/location';

type When = 'any' | 'today' | 'weekend' | 'week';

function range(when: When): { from?: string; to?: string } {
  const now = new Date();
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (when === 'today') {
    const end = day(now);
    end.setDate(end.getDate() + 1);
    return { from: now.toISOString(), to: end.toISOString() };
  }
  if (when === 'weekend') {
    const sat = day(now);
    sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7));
    const mon = new Date(sat);
    mon.setDate(mon.getDate() + 2);
    return { from: (sat > now ? sat : now).toISOString(), to: mon.toISOString() };
  }
  if (when === 'week') {
    const end = day(now);
    end.setDate(end.getDate() + 7);
    return { from: now.toISOString(), to: end.toISOString() };
  }
  return {};
}

/**
 * E01 + E02 on native: search, categories and a few date chips up front, the rest one step away
 * (UX law 2). Recommendations show while nothing is filtered. "Near me" uses the device's position
 * (25 km); typed places need geocoding (G-17).
 */
export default function Discover() {
  const { m, locale, errorMessage } = useI18n();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('any');
  const [more, setMore] = useState(false);
  const [free, setFree] = useState(false);
  const [available, setAvailable] = useState(false);
  const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);

  const categories = useQuery({ queryKey: apiKey('/v1/categories'), queryFn: () => unwrap(api.GET('/v1/categories')) });
  const query = {
    ...(q.length >= 2 ? { q } : {}),
    ...(categoryId ? { categoryId: [categoryId] } : {}),
    ...range(when),
    ...(free ? { free: 'true' } : {}),
    ...(available ? { hasAvailability: 'true' } : {}),
    ...(near ? { lat: near.lat, lng: near.lng, radiusKm: 25 } : {}),
  };
  const results = useInfiniteQuery({
    queryKey: apiKey('/v1/activities', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/activities', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const filtered = Boolean(q || categoryId || when !== 'any' || free || available || near);
  const toggleNear = async () => {
    if (near) return setNear(null);
    setLocating(true);
    const point = await currentPoint(2);
    setLocating(false);
    if (point) setNear(point);
    else Alert.alert(m.discover.locationUnavailable);
  };
  const recommended = useQuery({
    queryKey: apiKey('/v1/activities/recommended'),
    queryFn: () => unwrap(api.GET('/v1/activities/recommended', { params: { query: { limit: 6 } } })),
    enabled: !filtered,
  });
  const list = flattenPages(results.data?.pages);
  const clear = () => {
    setText('');
    setQ('');
    setCategoryId(null);
    setWhen('any');
    setFree(false);
    setAvailable(false);
    setNear(null);
  };

  return (
    <Screen edges={[]}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={m.discover.search}
            value={text}
            onChangeText={setText}
            placeholder={m.discover.searchPlaceholder}
            returnKeyType="search"
            onSubmitEditing={() => setQ(text.trim())}
            testID="discover-q"
          />
        </View>
        <Button title={m.discover.search} onPress={() => setQ(text.trim())} testID="discover-search" style={{ paddingHorizontal: 16 }} />
      </View>
      <Button variant="ghost" title={m.explore.findClubs} onPress={() => router.push('/clubs')} testID="discover-clubs" style={{ alignSelf: 'flex-start' }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityLabel={m.discover.all}>
        <Chip label={m.discover.all} active={!categoryId} onPress={() => setCategoryId(null)} />
        {(categories.data?.data ?? []).map((c) => (
          <Chip key={c.id} label={categoryName(locale, c.slug, c.name)} active={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['today', 'weekend', 'week'] as const).map((w) => (
          <Chip key={w} label={m.discover[w]} active={when === w} onPress={() => setWhen(when === w ? 'any' : w)} />
        ))}
        <Chip label={m.discover.moreFilters} active={more} onPress={() => setMore((v) => !v)} />
      </View>
      {more ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label={m.discover.freeOnly} active={free} onPress={() => setFree((v) => !v)} />
          <Chip label={m.discover.available} active={available} onPress={() => setAvailable((v) => !v)} />
          <Chip label={locating ? m.discover.locating : m.discover.near} active={!!near} onPress={() => void toggleNear()} testID="discover-near" />
        </View>
      ) : null}

      {!filtered && (recommended.data?.data.length ?? 0) > 0 ? (
        <View style={{ gap: 8 }}>
          <Text size="l" weight="semibold" accessibilityRole="header">
            {m.discover.forYou}
          </Text>
          {recommended.data!.data.map((a) => (
            <ActivityCard key={a.id} activity={a} />
          ))}
        </View>
      ) : null}

      <View style={{ gap: 8 }}>
        <Text size="l" weight="semibold" accessibilityRole="header">
          {filtered ? m.discover.title : m.discover.soon}
        </Text>
        {results.isPending ? (
          <ActivityIndicator accessibilityLabel={m.common.loading} />
        ) : results.isError ? (
          <>
            <Notice tone="danger" text={errorMessage(results.error)} />
            <Button variant="secondary" title={m.common.retry} onPress={() => void results.refetch()} />
          </>
        ) : list.length === 0 ? (
          <Empty title={m.discover.empty} body={m.discover.emptyBody} action={filtered ? <Button variant="secondary" title={m.discover.clear} onPress={clear} /> : undefined} />
        ) : (
          list.map((a) => <ActivityCard key={a.id} activity={a} />)
        )}
        <LoadMore query={results} />
      </View>
    </Screen>
  );
}
