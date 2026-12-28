import type { components } from '@hobbi/api-client';
import { categoryColors } from '@hobbi/design-tokens';
import { categoryName } from '@hobbi/i18n';
import type { UseInfiniteQueryResult, UseQueryResult } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { useMemo, type ReactNode } from 'react';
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

/** A filter chip: 40 pt tall, pressed state announced. */
export function Chip({ label, active, onPress, testID }: { label: string; active: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={onPress}
      testID={testID}
      style={[styles.chip, { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.lineStrong }]}
    >
      <Text size="s" weight="medium" tone={active ? 'onPrimary' : 'ink'}>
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
export function ActivityCard({ activity, status, statusLabel }: { activity: S['ActivitySummary']; status?: ReactNode; statusLabel?: string }) {
  const { colors } = useTheme();
  const { locale, m } = useI18n();
  const fmt = useFormat();
  const session = activity.nextSession;
  const low = (session?.availableSeats ?? 99) <= 3;
  // A custom label replaces the card's text for screen readers, so it carries every visible fact.
  // It starts with the title (Maestro journeys match "<title>, …").
  const label = [
    activity.title,
    activity.club.verified ? `${activity.club.name}, ${m.ui.verified}` : activity.club.name,
    session ? fmt.sessionTime(session.startsAt, session.timezone) : null,
    activity.location ? (activity.distanceKm != null ? `${activity.location.city}, ${fmt.distance(activity.distanceKm)}` : activity.location.city) : null,
    fmt.money(activity.price),
    session ? fmt.seats(session.availableSeats) : null,
    statusLabel ?? null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Link href={{ pathname: '/activity/[activityId]', params: { activityId: activity.id } }} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={label}
        accessibilityHint={categoryName(locale, activity.category.slug, activity.category.name)}
        testID="activity-card"
        style={({ pressed }) => [styles.card, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.85 : 1 }]}
      >
        <View style={styles.thumb}>
          <Cover activity={activity} height={96} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="semibold" numberOfLines={1}>
            {activity.title}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Text size="s" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {activity.club.name}
            </Text>
            {activity.club.verified ? <VerifiedMark /> : null}
          </View>
          {session ? <Text size="s">{fmt.sessionTime(session.startsAt, session.timezone)}</Text> : null}
          {activity.location ? (
            <Text size="s" tone="muted">
              {activity.distanceKm != null ? `${activity.location.city} · ${fmt.distance(activity.distanceKm)}` : activity.location.city}
            </Text>
          ) : null}
          <Text size="s">
            {fmt.money(activity.price)}
            {session ? (
              <Text size="s" weight="semibold" tone={low ? 'danger' : 'ink'}>
                {`  ${fmt.seats(session.availableSeats)}`}
              </Text>
            ) : null}
          </Text>
          {status ? <View style={{ alignItems: 'flex-start', marginTop: 4 }}>{status}</View> : null}
        </View>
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
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { n: count + 4, d: path };
  }, [value]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityLabel={label} testID="ticket-qr">
      <Rect width={n} height={n} fill="#FFFFFF" />
      <Path d={d} fill="#000000" />
    </Svg>
  );
}

const styles = StyleSheet.create({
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
