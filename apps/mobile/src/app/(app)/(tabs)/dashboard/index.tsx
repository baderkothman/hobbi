import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Chip, Empty, QueryState, VerifiedMark } from '@/components/kit';
import { LinkGroup, LinkRow } from '@/features/explorer-account-ui';
import { Button, Card, Notice, Screen, StatusBadge, Text } from '@/components/ui';
import { useClubActivities, useDashboard, useMyClub } from '@/features/club';
import { useSelectClub } from '@/features/club-picker';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/**
 * C03 on native: verification and subscription as separate badges (BR-CLB-5, no upgrade offer), the
 * setup checklist until the first activity is published, and the way into each setup screen.
 * A club account without a club registers one here (C01).
 */
export default function Dashboard() {
  const { m, errorMessage } = useI18n();
  const { colors } = useTheme();
  const mine = useMyClub();
  const club = mine.club;
  const selectClub = useSelectClub();
  const dashboard = useDashboard(club?.id);
  const published = useClubActivities(club?.id, 'published');
  const drafts = useClubActivities(club?.id, 'draft');
  // Loaded together with the dashboard, so the screen doesn't shift under a tap when it arrives.
  const today = useTodaySessions(club?.id);

  if (mine.isPending || (club && today.query.isPending && today.query.fetchStatus !== 'idle')) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (mine.isError)
    return (
      <Screen edges={[]}>
        <Notice tone="danger" text={errorMessage(mine.error)} />
      </Screen>
    );
  if (!club)
    return (
      <Screen edges={[]}>
        <Empty title={m.states.noClubTitle} body={m.clubNew.lead} action={<Button title={m.clubNew.submit} onPress={() => router.push('/club/new')} testID="dashboard-register-club" />} testID="no-club-title" />
      </Screen>
    );

  return (
    <Screen edges={[]}>
      <QueryState query={dashboard}>
        {(d) => {
          const verified = d.verificationStatus === 'verified';
          const nPublished = published.data?.pages[0]?.data.length ?? 0;
          const nDrafts = drafts.data?.pages[0]?.data.length ?? 0;
          const steps: { done: boolean; label: string; href: Href; testID: string }[] = [
            { done: verified, label: verified ? m.clubHome.stepVerifyDone : m.clubHome.stepVerify, href: '/club/verification', testID: 'step-verify' },
            { done: d.counts.locations > 0, label: m.clubHome.stepLocation, href: '/club/locations', testID: 'step-location' },
            { done: nPublished + nDrafts > 0, label: m.clubHome.stepActivity, href: '/club/activity/new', testID: 'step-activity' },
            { done: nPublished > 0, label: m.clubHome.stepPublish, href: '/activities', testID: 'step-publish' },
          ];
          return (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text size="l" weight="semibold" testID="dashboard-club-name" style={{ flexShrink: 1 }}>
                  {d.club.name}
                </Text>
                {verified ? <VerifiedMark /> : null}
              </View>
              <TodaySessions today={today} />
              {/* Analytics need an active subscription (Q-07); the dashboard reports it to owners. */}
              {d.subscription?.status === 'active' ? <Overview clubId={club.id} /> : null}
              {mine.clubs.length > 1 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityLabel={m.clubManage.switchClub}>
                  {mine.clubs.map((c) => (
                    <Chip key={c.id} label={c.name} active={c.id === club.id} onPress={() => void selectClub(c.id)} testID="club-switch" />
                  ))}
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <Text size="s" tone="muted">
                  {m.clubHome.verification}
                </Text>
                <View testID="dashboard-verification">
                  <StatusBadge domain="verification" status={d.verificationStatus} />
                </View>
                {d.subscription ? (
                  <>
                    <Text size="s" tone="muted">
                      {m.clubHome.subscription}
                    </Text>
                    <StatusBadge domain="subscription" status={d.subscription.status} />
                  </>
                ) : null}
              </View>
              {!steps.every((s) => s.done) ? (
                <Card testID="club-setup">
                  <Text weight="semibold" size="l" accessibilityRole="header">
                    {m.clubHome.setup}
                  </Text>
                  {steps.map((s) => (
                    <Pressable
                      key={s.testID}
                      accessibilityRole="link"
                      accessibilityState={{ checked: s.done }}
                      onPress={() => router.push(s.href)}
                      testID={s.testID}
                      style={[styles.step, { borderColor: colors.line }]}
                    >
                      <Text weight="bold" tone={s.done ? 'accent' : 'muted'}>
                        {s.done ? '✓' : '○'}
                      </Text>
                      <Text style={{ flex: 1 }} weight={s.done ? 'regular' : 'semibold'}>
                        {s.label}
                      </Text>
                    </Pressable>
                  ))}
                </Card>
              ) : null}
              {/* Stitch M05/M10: management links as grouped lists instead of a stack of buttons. */}
              <LinkGroup title={m.clubHome.groupCommunity}>
                <LinkRow href="/club/members" label={m.members.title} testID="dashboard-members" />
                <LinkRow href="/club/community" label={m.clubManage.community} testID="dashboard-community" />
                <LinkRow href="/club/reports" label={m.safety.clubReportsTitle} testID="dashboard-reports" />
                <LinkRow href="/club/reviews" label={m.clubManage.reviews} testID="dashboard-reviews" />
                <LinkRow href="/club/broadcast" label={m.clubManage.broadcast} testID="dashboard-broadcast" />
              </LinkGroup>
              <LinkGroup title={m.clubHome.groupGrow}>
                <LinkRow href="/club/audience" label={m.clubManage.audience} testID="dashboard-audience" />
                <LinkRow href="/club/campaigns" label={m.clubManage.campaigns} testID="dashboard-campaigns" />
                <LinkRow href="/club/analytics" label={m.clubManage.analytics} testID="dashboard-analytics" />
                <LinkRow href="/club/exports" label={m.clubManage.exports} testID="dashboard-exports" />
              </LinkGroup>
              <LinkGroup title={m.clubHome.groupClub}>
                <LinkRow href="/club/profile" label={m.clubManage.profile} testID="dashboard-profile" />
                <LinkRow href="/club/locations" label={m.locations.title} testID="dashboard-locations" />
                <LinkRow href="/club/team" label={m.clubManage.team} testID="dashboard-team" />
                <LinkRow href="/club/subscription" label={m.clubManage.subscription} testID="dashboard-subscription" />
                <LinkRow href="/club/settings" label={m.clubManage.settings} testID="dashboard-settings" />
              </LinkGroup>
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** C03: the last 30 days at a glance (G-04 interim: totals from `analytics.getClubOverview`). */
function Overview({ clubId }: { clubId: string }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const [range] = useState(() => ({ from: day(-29), to: day(0) }));
  const params = { path: { clubId }, query: range };
  const overview = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/analytics/overview', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/analytics/overview', { params })) });
  if (!overview.data) return null;
  const o = overview.data;
  const pct = (r: number | null | undefined) => (r == null ? '–' : `${Math.round(r * 100)}%`);
  return (
    <View style={{ gap: 8 }} testID="club-overview">
      <Text weight="semibold">{m.clubManage.last30}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(
          [
            [m.clubManage.requested, fmt.number(o.bookings.requested), 'overview-requested'],
            [m.clubManage.fillRate, pct(o.sessions.fillRate), 'overview-fill'],
            [m.clubManage.participants, fmt.number(o.participants.unique), 'overview-participants'],
            [m.clubManage.followers, fmt.number(o.followers.total), 'overview-followers'],
          ] as const
        ).map(([label, value, id]) => (
          <Card key={id} style={{ width: '47%', gap: 2 }} testID={id}>
            <Text size="s" tone="muted">
              {label}
            </Text>
            <Text size="xl" weight="semibold">
              {value}
            </Text>
          </Card>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
});

type ClubSession = components['schemas']['ClubSessionView'];

/**
 * Today and tomorrow first (UI-UX plan P3.2): each session with its fill, check-ins, pending requests
 * and waitlist, and one tap to check people in or decide requests. Hidden for staff who can't run
 * sessions (the API answers 403). The query is started by the dashboard (`useTodaySessions`).
 */
function useTodaySessions(clubId: string | undefined) {
  const [range] = useState(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 2);
    return { from: start.toISOString(), to: end.toISOString() };
  });
  const query = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/sessions', { path: { clubId: clubId ?? '' }, query: range }),
    queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/sessions', { params: { path: { clubId: clubId! }, query: { ...range, limit: 50 } } })),
    enabled: Boolean(clubId),
    refetchInterval: 60_000,
  });
  return { query, range };
}

function TodaySessions({ today }: { today: ReturnType<typeof useTodaySessions> }) {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const t = m.clubToday;
  const { query: sessions, range } = today;
  if (sessions.isPending || sessions.isError) return null;
  const tomorrow = new Date(range.from);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const groups = [
    { label: t.today, items: sessions.data.data.filter((s) => Date.parse(s.startsAt) < tomorrow.getTime()) },
    { label: t.tomorrow, items: sessions.data.data.filter((s) => Date.parse(s.startsAt) >= tomorrow.getTime()) },
  ];
  if (sessions.data.data.length === 0)
    return (
      <Card style={{ gap: 8 }} testID="today-empty">
        <Text weight="semibold">{t.none}</Text>
        <Button variant="secondary" title={t.plan} onPress={() => router.navigate('/activities')} />
      </Card>
    );
  return (
    <View style={{ gap: 10 }} testID="today-sessions">
      {groups.map((g) =>
        g.items.length ? (
          <View key={g.label} style={{ gap: 8 }}>
            <Text size="l" weight="semibold" accessibilityRole="header">
              {g.label}
            </Text>
            {g.items.map((s) => (
              <SessionCard key={s.id} s={s} time={fmt.sessionTime(s.startsAt, s.timezone, { hour: '2-digit', minute: '2-digit' })} f={f} />
            ))}
          </View>
        ) : null,
      )}
    </View>
  );
}

function SessionCard({ s, time, f }: { s: ClubSession; time: string; f: (t: string, v: Record<string, string>) => string }) {
  const { m } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const t = m.clubToday;
  const booked = s.capacity - s.availableSeats;
  const cancelled = s.status === 'cancelled';
  return (
    <Card style={{ gap: 8 }} testID="today-session">
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="semibold">{s.activity.title}</Text>
          <Text size="s" tone="muted">
            {s.location ? `${time} · ${s.location.name}` : time}
          </Text>
        </View>
        {!cancelled && s.counts.pending ? <StatusBadge domain="booking" status="pending" /> : null}
      </View>
      {cancelled ? (
        <Text size="s" tone="muted">
          {t.cancelled}
        </Text>
      ) : (
        <>
          <View accessible accessibilityRole="progressbar" accessibilityLabel={f(t.booked, { n: String(booked), cap: String(s.capacity) })} style={{ gap: 4 }}>
            <Text size="s">{`${f(t.booked, { n: fmt.number(booked), cap: fmt.number(s.capacity) })} · ${f(t.checkedIn, { n: fmt.number(s.counts.checkedIn) })}`}</Text>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.greySoft, overflow: 'hidden' }}>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.primary, width: `${s.capacity ? (booked / s.capacity) * 100 : 0}%` }} />
            </View>
            {s.counts.pending || s.counts.waitlist ? (
              <Text size="s" tone="muted">
                {[s.counts.pending ? f(t.pending, { n: fmt.number(s.counts.pending) }) : null, s.counts.waitlist ? f(t.waitlist, { n: fmt.number(s.counts.waitlist) }) : null].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button title={t.checkIn} style={{ flexGrow: 1 }} onPress={() => router.push({ pathname: '/session/[sessionId]', params: { sessionId: s.id } })} testID="today-checkin" />
            {s.counts.pending ? (
              <Button variant="secondary" title={f(t.requests, { n: fmt.number(s.counts.pending) })} onPress={() => router.navigate({ pathname: '/requests', params: { session: s.id } })} testID="today-requests" />
            ) : null}
            <Button variant="secondary" title={t.manage} onPress={() => router.push({ pathname: '/club/activity/[activityId]/schedule', params: { activityId: s.activityId } })} testID="today-manage" />
          </View>
        </>
      )}
    </Card>
  );
}
