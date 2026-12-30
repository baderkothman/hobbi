import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { areaName, categoryName, searchArea, searchAreas } from '@hobbi/i18n';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { NotificationsButton } from '@/components/notifications-button';
import { ActivityCard, Agenda, Chip, Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Text, TextField } from '@/components/ui';
import { ParticipationBadge, participationAction, useParticipation, useParticipationLabel } from '@/features/participation';
import { useI18n } from '@/lib/i18n';
import { currentPoint } from '@/lib/location';
import { api, useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';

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
 * E01 + E02 on native. Search first; "Near me" and a Filters sheet with "Show results" (UI-UX plan
 * P1.3); every applied filter is a removable chip. If the position isn't available, the person picks
 * their profile area or a city instead (P1.2; no geocoder, G-17). Cards show the explorer's own state.
 */
export default function Discover() {
  const { m, f, locale, errorMessage } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useMe();
  const d = m.discover;
  const fl = m.filters;
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [when, setWhen] = useState<When>('any');
  const [free, setFree] = useState(false);
  const [available, setAvailable] = useState(false);
  // `near`: the device's position; `area`: 'mine' (profile point) or a search-area id.
  const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [sortNearest, setSortNearest] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationOff, setLocationOff] = useState(false);
  const [sheet, setSheet] = useState(false);

  const profile = me.data?.location ? { lat: Math.round(me.data.location.lat * 100) / 100, lng: Math.round(me.data.location.lng * 100) / 100 } : null;
  const city = searchArea(area);
  const point = near ?? (area === 'mine' ? profile : city ? { lat: city.lat, lng: city.lng } : null);
  const categories = useQuery({ queryKey: apiKey('/v1/categories'), queryFn: () => unwrap(api.GET('/v1/categories')) });
  const query = {
    ...(q.length >= 2 ? { q } : {}),
    ...(categoryId ? { categoryId: [categoryId] } : {}),
    ...range(when),
    ...(free ? { free: 'true' } : {}),
    ...(available ? { hasAvailability: 'true' } : {}),
    ...(point ? { lat: point.lat, lng: point.lng, radiusKm: 25, sort: sortNearest ? ('distance' as const) : ('soonest' as const) } : {}),
  };
  const results = useInfiniteQuery({
    queryKey: apiKey('/v1/activities', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/activities', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const filtered = Boolean(q || categoryId || when !== 'any' || free || available || point);
  const clearPlace = () => {
    setNear(null);
    setArea(null);
    setSortNearest(false);
  };
  const toggleNear = async () => {
    if (near) return clearPlace();
    setLocating(true);
    const found = await currentPoint(2);
    setLocating(false);
    if (found) {
      setArea(null);
      setNear(found);
      setLocationOff(false);
    } else setLocationOff(true);
  };
  const pickArea = (id: string | null) => {
    setNear(null);
    setArea(id);
    setLocationOff(false);
    if (!id) setSortNearest(false);
  };
  const recommended = useQuery({
    queryKey: apiKey('/v1/activities/recommended'),
    queryFn: () => unwrap(api.GET('/v1/activities/recommended', { params: { query: { limit: 6 } } })),
    enabled: !filtered && me.data?.accountType === 'explorer',
  });
  const list = flattenPages(results.data?.pages);
  const picks = !filtered ? (recommended.data?.data ?? []) : [];
  // Picks and the paginated results are separate groups, so "Load more" only adds a batch.
  const nextIds = (xs: readonly { nextSession?: { id: string } | null }[]) => xs.flatMap((a) => (a.nextSession ? [a.nextSession.id] : []));
  const mine = useParticipation(nextIds(picks), nextIds(list));
  const labelOf = useParticipationLabel();
  const stateOf = (a: (typeof list)[number]) => (a.nextSession ? participationAction({ availableSeats: a.nextSession.availableSeats }, mine.get(a.nextSession.id)) : undefined);
  const card = (a: (typeof list)[number]) => {
    const st = stateOf(a);
    return <ActivityCard key={a.id} activity={a} featured={!filtered} status={st?.badge ? <ParticipationBadge state={st} /> : undefined} statusLabel={st ? labelOf(st) : undefined} />;
  };
  const clear = () => {
    setText('');
    setQ('');
    setCategoryId(null);
    setWhen('any');
    setFree(false);
    setAvailable(false);
    clearPlace();
  };

  const myArea = me.data?.city ? f(fl.myAreaCity, { city: me.data.city }) : fl.myArea;
  const placeLabel = near ? d.near : area === 'mine' ? f(fl.nearArea, { area: myArea }) : city ? f(fl.nearArea, { area: areaName(locale, city) }) : null;
  const categoryLabel = categoryId ? (categories.data?.data ?? []).find((c) => c.id === categoryId) : undefined;
  const applied = [
    ...(q ? [{ key: 'q', label: f(fl.query, { q }), clear: () => (setQ(''), setText('')) }] : []),
    ...(categoryLabel ? [{ key: 'category', label: categoryName(locale, categoryLabel.slug, categoryLabel.name), clear: () => setCategoryId(null) }] : []),
    ...(when !== 'any' ? [{ key: 'when', label: d[when], clear: () => setWhen('any') }] : []),
    ...(free ? [{ key: 'free', label: d.freeOnly, clear: () => setFree(false) }] : []),
    ...(available ? [{ key: 'available', label: d.available, clear: () => setAvailable(false) }] : []),
    ...(placeLabel ? [{ key: 'place', label: placeLabel, clear: clearPlace }] : []),
  ];
  const filterCount = applied.filter((a) => a.key !== 'q').length;

  const areaChips = (
    <>
      {profile ? <Chip label={myArea} active={area === 'mine'} onPress={() => pickArea(area === 'mine' ? null : 'mine')} testID="area-mine" /> : null}
      {searchAreas.map((a) => (
        <Chip key={a.id} label={areaName(locale, a)} active={area === a.id} onPress={() => pickArea(area === a.id ? null : a.id)} testID={`area-${a.id}`} />
      ))}
    </>
  );
  const group = (label: string, children: React.ReactNode) => (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text weight="semibold" accessibilityRole="header">
        {label}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
    </View>
  );

  return (
    <Screen edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={fl.area} accessibilityHint={placeLabel ?? myArea} onPress={() => setSheet(true)} style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.accentText} strokeWidth={2} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
            <Circle cx={12} cy={10} r={2.5} />
          </Svg>
          <Text weight="semibold" style={{ flexShrink: 1 }}>{placeLabel ?? (me.data?.city || fl.area)}</Text>
          <Svg width={14} height={14} viewBox="0 0 16 16" fill="none" stroke={colors.muted} strokeWidth={2} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Path d="m4 6 4 4 4-4" />
          </Svg>
        </Pressable>
        <NotificationsButton />
      </View>
      <Text size="3xl" weight="bold" accessibilityRole="header">{m.tabs.discover}</Text>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={d.search}
            hideLabel
            value={text}
            onChangeText={setText}
            placeholder={d.searchPlaceholder}
            returnKeyType="search"
            onSubmitEditing={() => setQ(text.trim())}
            testID="discover-q"
          />
        </View>
        <Button title={d.search} onPress={() => setQ(text.trim())} testID="discover-search" style={{ paddingHorizontal: 16 }} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label={d.all} active={!categoryId} onPress={() => setCategoryId(null)} />
        {(categories.data?.data ?? []).map((c) => (
          <Chip key={c.id} label={categoryName(locale, c.slug, c.name)} active={categoryId === c.id} onPress={() => setCategoryId(c.id)} />
        ))}
      </ScrollView>
      {!filtered ? (
        <Pressable accessibilityRole="link" onPress={() => router.push('/clubs')} testID="discover-clubs">
          <Card style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text size="l" weight="semibold">{m.explore.findClubs}</Text>
            <Svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke={colors.muted} strokeWidth={2} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Path d={locale === 'ar' ? 'm10 3-5 5 5 5' : 'm6 3 5 5-5 5'} />
            </Svg>
          </Card>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label={filterCount ? f(fl.count, { n: String(filterCount) }) : fl.title} active={false} onPress={() => setSheet(true)} testID="discover-filters" />
        <Chip label={locating ? d.locating : d.near} active={!!near} onPress={() => void toggleNear()} testID="discover-near" />
        {point ? (
          <>
            <Chip label={fl.sortSoonest} active={!sortNearest} onPress={() => setSortNearest(false)} testID="sort-soonest" />
            <Chip label={fl.sortNearest} active={sortNearest} onPress={() => setSortNearest(true)} testID="sort-nearest" />
          </>
        ) : null}
      </View>
      {applied.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: 'center' }} testID="applied-filters">
          {applied.map((a) => (
            <Pressable
              key={a.key}
              onPress={a.clear}
              accessibilityRole="button"
              accessibilityLabel={f(fl.remove, { label: a.label })}
              style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.tealSoft, borderColor: colors.teal100, borderWidth: 1 }}
            >
              <Text size="s" weight="semibold" style={{ color: colors.accentTextStrong }}>
                {`${a.label}  ✕`}
              </Text>
            </Pressable>
          ))}
          <Button variant="ghost" title={fl.clearAll} onPress={clear} testID="discover-clear" />
        </ScrollView>
      ) : null}

      {locationOff ? (
        <Card style={{ gap: 10 }} testID="location-off">
          <Text weight="semibold">{fl.locOffTitle}</Text>
          <Text size="s">{fl.locOffBody}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {areaChips}
          </ScrollView>
        </Card>
      ) : null}

      {picks.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Text size="xl" weight="bold" accessibilityRole="header">
            {d.forYou}
          </Text>
          {/* One pick, so the agenda starts near the top (FD-16). */}
          {picks.slice(0, 1).map((a) => card(a))}
        </View>
      ) : null}

      <View style={{ gap: 8 }}>
        <Text size="xl" weight="bold" accessibilityRole="header">
          {filtered ? d.title : d.soon}
        </Text>
        {results.isPending ? (
          <ActivityIndicator accessibilityLabel={m.common.loading} />
        ) : results.isError ? (
          <>
            <Notice tone="danger" text={errorMessage(results.error)} />
            <Button variant="secondary" title={m.common.retry} onPress={() => void results.refetch()} />
          </>
        ) : list.length === 0 ? (
          <Empty title={d.empty} body={d.emptyBody} action={filtered ? <Button variant="secondary" title={d.clear} onPress={clear} /> : undefined} />
        ) : (
          <Agenda
            activities={list}
            byDay={!(point && sortNearest)}
            status={(a) => {
              const st = stateOf(a);
              return st?.badge ? <ParticipationBadge state={st} /> : undefined;
            }}
            statusLabel={(a) => {
              const st = stateOf(a);
              return st ? labelOf(st) : undefined;
            }}
          />
        )}
        <LoadMore query={results} />
      </View>

      <Modal visible={sheet} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSheet(false)}>
        <View style={{ flex: 1, backgroundColor: colors.bg }}>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: 24 }}>
            <Text size="xl" weight="semibold" accessibilityRole="header">
              {fl.title}
            </Text>
            {group(
              fl.when,
              (['any', 'today', 'weekend', 'week'] as const).map((w) => <Chip key={w} label={w === 'any' ? fl.anyTime : d[w]} active={when === w} onPress={() => setWhen(w)} />),
            )}
            {group(fl.area, areaChips)}
            {group(fl.price, <Chip label={d.freeOnly} active={free} onPress={() => setFree((v) => !v)} />)}
            {group(fl.availability, <Chip label={d.available} active={available} onPress={() => setAvailable((v) => !v)} />)}
            {group(
              fl.category,
              <>
                <Chip label={d.all} active={!categoryId} onPress={() => setCategoryId(null)} />
                {(categories.data?.data ?? []).map((c) => (
                  <Chip key={c.id} label={categoryName(locale, c.slug, c.name)} active={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
                ))}
              </>,
            )}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 16 + insets.bottom, borderTopWidth: 1, borderColor: colors.line }}>
            <Button variant="ghost" title={fl.clearAll} onPress={clear} />
            <Button title={fl.showResults} style={{ flex: 1 }} onPress={() => setSheet(false)} testID="discover-show-results" />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}
