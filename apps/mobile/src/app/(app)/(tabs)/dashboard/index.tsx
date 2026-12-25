import { router, type Href } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Empty, QueryState } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text } from '@/components/ui';
import { useClubActivities, useDashboard, useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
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
  const dashboard = useDashboard(club?.id);
  const published = useClubActivities(club?.id, 'published');
  const drafts = useClubActivities(club?.id, 'draft');

  if (mine.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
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
              <Text size="xl" weight="semibold" testID="dashboard-club-name">
                {d.club.name}
              </Text>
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
              <Button variant="secondary" title={m.members.title} onPress={() => router.push('/club/members')} testID="dashboard-members" />
              <Button variant="secondary" title={m.safety.clubReportsTitle} onPress={() => router.push('/club/reports')} testID="dashboard-reports" />
              <Button variant="secondary" title={m.locations.title} onPress={() => router.push('/club/locations')} />
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
});
