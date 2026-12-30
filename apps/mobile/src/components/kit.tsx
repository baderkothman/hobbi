import type { components } from '@hobbi/api-client';
import { categoryColors } from '@hobbi/design-tokens';
import { categoryName } from '@hobbi/i18n';
import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Link, router } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import createQr from 'qrcode-generator';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { ArchArt, Button, Card, Notice, Text } from './ui';

type S = components['schemas'];

/** Loading, error (with retry) and data for one query. */
export function QueryState<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  const { m, errorMessage } = useI18n();
  if (query.isPending) return <ActivityIndicator style={{ marginTop: 32 }} accessibilityLabel={m.common.loading} />;
  if (query.isError)
    return (
      <View style={{ gap: 12 }}>
        <Notice tone="danger" text={errorMessage(query.error)} />
        <Button variant="secondary" title={m.common.retry} onPress={() => void query.refetch()} />
      </View>
    );
  return <>{children(query.data)}</>;
}

export function Empty({ title, body, action, testID }: { title: string; body?: string; action?: ReactNode; testID?: string }) {
  return (
    <Card style={{ alignItems: 'center' }} testID={testID}>
      <ArchArt size={64} />
      <Text weight="semibold" size="l" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text tone="muted" style={{ textAlign: 'center' }}>
          {body}
        </Text>
      ) : null}
      {action}
    </Card>
  );
}

export function LoadMore({ query }: { query: Pick<UseInfiniteQueryResult, 'hasNextPage' | 'isFetchingNextPage' | 'fetchNextPage'> }) {
  const { m } = useI18n();
  if (!query.hasNextPage) return null;
  return <Button variant="ghost" title={m.ui.loadMore} loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />;
}

/** Filter chip with its selection exposed to assistive technology. A chosen chip is ink, so teal stays for actions (FD-16). */
export function Chip({ label, active, onPress, testID }: { label: string; active: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={onPress}
      testID={testID}
      style={[styles.chip, { minHeight: 44, borderWidth: 1 }, { backgroundColor: active ? colors.ink : colors.surface, borderColor: active ? colors.ink : colors.lineStrong }]}
    >
      <Text size="s" weight="medium" style={active ? { color: colors.bg } : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** The procedural category cover (same geometry as web), used until an approved cover exists. */
export function CategoryArt({ slug, seed = 0, width = 96, height = 96 }: { slug: string; seed?: number; width?: number | `${number}%`; height?: number }) {
  const { scheme } = useTheme();
  const { bg, ink } = categoryColors(slug, scheme);
  const v = seed % 3;
  const x = [70, 210, 120][v] ?? 70;
  return (
    <Svg width={width} height={height} viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width="400" height="260" fill={bg} />
      <Path d={`M${x} 300V${60 + v * 20}M${x} ${150 + v * 10}a60 60 0 0 1 120 0V300`} fill="none" stroke={ink} strokeOpacity={0.85} strokeWidth={40} strokeLinecap="round" />
      <Circle cx={x + 128} cy={48 + v * 20} r={16} fill={v === 1 ? '#FF8066' : '#FFC857'} />
    </Svg>
  );
}

export function Cover({ activity, height }: { activity: Pick<S['ActivitySummary'], 'id' | 'cover' | 'category'>; height: number }) {
  if (activity.cover?.url && activity.cover.status === 'approved')
    return <Image source={{ uri: activity.cover.url, cacheKey: activity.cover.mediaId }} style={{ width: '100%', height }} contentFit="cover" accessibilityIgnoresInvertColors />;
  return <CategoryArt slug={activity.category.slug} seed={hash(activity.id)} width="100%" height={height} />;
}

/**
 * The verified badge. With `explain`, tapping it says what Hobbi checked (UI-UX plan P1.4). Leave
 * `explain` off inside pressable cards.
 */
export function VerifiedMark({ explain = false }: { explain?: boolean }) {
  const { m } = useI18n();
  const mark = (
    <Text size="xs" weight="semibold" tone="accent" style={explain ? { textDecorationLine: 'underline', textDecorationStyle: 'dashed' } : undefined}>
      {`✓ ${m.ui.verified}`}
    </Text>
  );
  if (!explain) return mark;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={m.trust.whyVerified}
      hitSlop={12}
      onPress={() => Alert.alert(m.trust.verifiedTitle, m.trust.verifiedBody, [{ text: m.trust.gotIt }])}
      testID="verified-explain"
    >
      {mark}
    </Pressable>
  );
}

/** At most five facts: title, club with Verified, when, where, price with seats (UX law 4). */
/** `status`: the explorer's own state on the next session (a `ParticipationBadge`); `statusLabel` is its text for screen readers. */
export function ActivityCard({ activity, status, statusLabel, featured = false }: { activity: S['ActivitySummary']; status?: ReactNode; statusLabel?: string; featured?: boolean }) {
  const { colors } = useTheme();
  const { locale, m } = useI18n();
  const fmt = useFormat();
  const session = activity.nextSession;
  const low = (session?.availableSeats ?? 99) <= 3;
  const location = activity.location?.city;
  const distance = activity.distanceKm == null ? null : fmt.distance(activity.distanceKm);
  const locationLabel = [location, distance].filter(Boolean).join(' · ');
  // The custom label starts with the title, then includes the card's visible facts.
  const label = [
    activity.title,
    activity.club.verified ? `${activity.club.name}, ${m.ui.verified}` : activity.club.name,
    session ? fmt.sessionTime(session.startsAt, session.timezone) : null,
    locationLabel,
    fmt.money(activity.price),
    session ? fmt.seats(session.availableSeats) : null,
    statusLabel,
  ].filter(Boolean).join(', ');
  const price = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 }}>
      <Text size={featured ? 'l' : 's'} weight="bold">{fmt.money(activity.price)}</Text>
      {session ? <Text size="s" weight="semibold" tone={low ? 'danger' : 'muted'}>{fmt.seats(session.availableSeats)}</Text> : null}
    </View>
  );
  return (
    <Link href={{ pathname: '/activity/[activityId]', params: { activityId: activity.id } }} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={label}
        accessibilityHint={categoryName(locale, activity.category.slug, activity.category.name)}
        testID="activity-card"
        style={({ pressed }) => [styles.card, featured && styles.featuredCard, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.85 : 1 }]}
      >
        {featured ? (
          <>
            <Cover activity={activity} height={190} />
            <View style={{ padding: 16, gap: 8 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <Text size="s" tone="muted" style={{ flexShrink: 1 }}>{[activity.club.name, locationLabel].filter(Boolean).join(' · ')}</Text>
                {activity.club.verified ? <VerifiedMark /> : null}
              </View>
              <Text size="xl" weight="bold">{activity.title}</Text>
              {session ? <Text size="s" tone="muted">{fmt.sessionTime(session.startsAt, session.timezone)}</Text> : null}
              <View style={{ borderTopWidth: 1, borderColor: colors.line, paddingTop: 10, gap: 6 }}>
                {price}
                {status}
              </View>
            </View>
          </>
        ) : (
          <>
            <View style={styles.thumb}><Cover activity={activity} height={96} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="semibold">{activity.title}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <Text size="s" tone="muted" style={{ flexShrink: 1 }}>{activity.club.name}</Text>
                {activity.club.verified ? <VerifiedMark /> : null}
              </View>
              {session ? <Text size="s">{fmt.sessionTime(session.startsAt, session.timezone)}</Text> : null}
              {locationLabel ? <Text size="s" tone="muted">{locationLabel}</Text> : null}
              {price}
              {status ? <View style={{ alignItems: 'flex-start', marginTop: 4 }}>{status}</View> : null}
            </View>
          </>
        )}
      </Pressable>
    </Link>
  );
}

/** A QR code drawn from the module grid (black on white whatever the theme, so it scans). */
export function QrCode({ value, label, size = 240 }: { value: string; label: string; size?: number }) {
  const { n, d } = useMemo(() => {
    const qr = createQr(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let path = '';
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { n: count + 8, d: path };
  }, [value]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityLabel={label} testID="ticket-qr">
      <Rect width={n} height={n} fill="#FFFFFF" />
      <Path d={d} fill="#000000" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  featuredCard: { flexDirection: 'column', padding: 0, gap: 0, borderRadius: 12, overflow: 'hidden', borderWidth: 1 },
  chip: { minHeight: 40, paddingHorizontal: 16, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', gap: 12, padding: 10, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  thumb: { width: 96, height: 96, borderRadius: 14, overflow: 'hidden' },
});

/**
 * A quiet, non-blocking strip while the device is offline (UI-UX plan P2.2). Cached content stays on
 * screen; screen readers hear the change once.
 */
export function OfflineBanner({ text }: { text?: string }) {
  const { colors } = useTheme();
  const { m } = useI18n();
  const net = useNetworkState();
  const offline = net.isConnected === false || net.isInternetReachable === false;
  if (!offline) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="offline-banner"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: colors.greySoft }}
    >
      <Text size="s" weight="medium" style={{ color: colors.greyInk }}>
        {text ?? m.offline.banner}
      </Text>
    </View>
  );
}

/**
 * E01's agenda (FD-16): activities grouped by the day of their next session, in the venue's own time
 * zone. Each activity appears once, at its next session; its page lists the others. `byDay={false}`
 * keeps the API's order as one list, for results sorted by distance.
 */
export function Agenda({ activities, status, statusLabel, byDay = true }: { activities: readonly S['ActivitySummary'][]; status: (a: S['ActivitySummary']) => ReactNode; statusLabel: (a: S['ActivitySummary']) => string | undefined; byDay?: boolean }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  // Read once per mount: "Today" and "Tomorrow" are about when the screen opened.
  const [now] = useState(() => Date.now());
  const keyOpts: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };
  const groups: { key: string; label: string; items: S['ActivitySummary'][] }[] = [];
  const box = { borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, overflow: 'hidden' as const };
  if (!byDay)
    return (
      <View style={box}>
        {activities.map((a, i) => (
          <AgendaRow key={a.id} activity={a} first={i === 0} status={status(a)} statusLabel={statusLabel(a)} />
        ))}
      </View>
    );
  const sorted = [...activities].sort((a, b) => (a.nextSession?.startsAt ?? '9999').localeCompare(b.nextSession?.startsAt ?? '9999'));
  for (const a of sorted) {
    const s = a.nextSession;
    const key = s ? fmt.sessionTime(s.startsAt, s.timezone, keyOpts) : 'none';
    let g = groups.find((x) => x.key === key);
    if (!g) {
      let label = m.ui.noDate;
      if (s) {
        const today = fmt.sessionTime(new Date(now).toISOString(), s.timezone, keyOpts);
        const tomorrow = fmt.sessionTime(new Date(now + 86_400_000).toISOString(), s.timezone, keyOpts);
        label = key === today ? m.ui.today : key === tomorrow ? m.ui.tomorrow : fmt.sessionTime(s.startsAt, s.timezone, { weekday: 'long', day: 'numeric', month: 'long' });
      }
      g = { key, label, items: [] };
      groups.push(g);
    }
    g.items.push(a);
  }
  return (
    <View style={{ gap: 20 }}>
      {groups.map((g) => (
        <View key={g.key} style={{ gap: 8 }}>
          <Text weight="semibold" accessibilityRole="header">
            {g.label}
          </Text>
          <View style={box}>
            {g.items.map((a, i) => (
              <AgendaRow key={a.id} activity={a} first={i === 0} status={status(a)} statusLabel={statusLabel(a)} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** One agenda row; its accessible name starts with "<title>, <club>", as the card's did. */
function AgendaRow({ activity, first, status, statusLabel }: { activity: S['ActivitySummary']; first: boolean; status?: ReactNode; statusLabel?: string }) {
  const { colors } = useTheme();
  const { m, rtl } = useI18n();
  const fmt = useFormat();
  const s = activity.nextSession;
  const few = (s?.availableSeats ?? 99) <= 3;
  const time = s ? fmt.sessionTime(s.startsAt, s.timezone, { hour: '2-digit', minute: '2-digit' }) : '';
  const label = [
    activity.title,
    activity.club.verified ? `${activity.club.name}, ${m.ui.verified}` : activity.club.name,
    s ? fmt.sessionTime(s.startsAt, s.timezone) : null,
    activity.location?.city,
    fmt.money(activity.price),
    s ? fmt.seats(s.availableSeats) : null,
    statusLabel,
  ].filter(Boolean).join(', ');
  return (
    // router.push, not <Link asChild>: Link drops a Pressable's function style, so the row would lose its layout.
    <Pressable
        accessibilityRole="link"
        accessibilityLabel={label}
        testID="activity-card"
        onPress={() => router.push({ pathname: '/activity/[activityId]', params: { activityId: activity.id } })}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 76, opacity: pressed ? 0.7 : 1 }, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}
      >
        <Text weight="semibold" numberOfLines={1} style={{ minWidth: 52, fontVariant: ['tabular-nums'] }}>{time}</Text>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="semibold" numberOfLines={1}>{activity.title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text size="s" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{activity.club.name}</Text>
            {activity.club.verified ? <VerifiedMark /> : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <Text size="s" weight="semibold">{fmt.money(activity.price)}</Text>
            {s ? <Text size="s" weight={few ? 'semibold' : 'regular'} tone={few ? 'ink' : 'muted'}>{fmt.seats(s.availableSeats)}</Text> : null}
          </View>
          {status ? <View style={{ alignItems: 'flex-start', marginTop: 4 }}>{status}</View> : null}
        </View>
        <Text tone="muted" aria-hidden>{rtl ? '‹' : '›'}</Text>
    </Pressable>
  );
}
