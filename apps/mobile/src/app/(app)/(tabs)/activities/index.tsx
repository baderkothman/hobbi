import { flattenPages } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Cover, Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Segmented, StatusBadge, Text } from '@/components/ui';
import { useClubActivities, useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

type Status = 'draft' | 'published' | 'unpublished';

/**
 * C07 on native (Stitch): drafts, published and unpublished in one grouped list, each opening its
 * schedule (C09). "New activity" is the header's "+". The list shows what the activity carries
 * (cover, category, city, seats per session); booked counts are per session, on C09.
 */
export default function Activities() {
  const { m, f, locale, errorMessage } = useI18n();
  const { colors } = useTheme();
  const [status, setStatus] = useState<Status>('draft');
  const club = useMyClub().club;
  const list = useClubActivities(club?.id, status);
  const items = flattenPages(list.data?.pages);
  if (!club)
    return (
      <Screen edges={[]}>
        <Empty title={m.states.noClubTitle} action={<Button title={m.clubNew.submit} onPress={() => router.push('/club/new')} />} />
      </Screen>
    );
  return (
    <Screen edges={[]}>
      <Segmented label={m.activities.title} value={status} onChange={setStatus} options={(['draft', 'published', 'unpublished'] as const).map((s) => ({ value: s, label: m.activities.tabs[s] }))} />
      {list.isPending ? (
        <ActivityIndicator />
      ) : list.isError ? (
        <Notice tone="danger" text={errorMessage(list.error)} />
      ) : items.length === 0 ? (
        <Empty title={m.activities.empty} body={m.activities.emptyBody} action={status === 'draft' ? <Button title={m.activities.new} onPress={() => router.push('/club/activity/new')} /> : undefined} />
      ) : (
        <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {items.map((a, i) => {
            const meta = [categoryName(locale, a.category.slug, a.category.name), a.location?.city].filter(Boolean).join(' · ');
            return (
              <Pressable
                key={a.id}
                accessibilityRole="link"
                accessibilityHint={m.activities.schedule}
                onPress={() => router.push({ pathname: '/club/activity/[activityId]/schedule', params: { activityId: a.id } })}
                testID="club-activity"
                style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }, { opacity: pressed ? 0.7 : 1 }]}
              >
                <View style={styles.thumb} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Cover activity={a} height={64} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text weight="semibold" numberOfLines={1}>
                    {a.title}
                  </Text>
                  <Text size="s" tone="muted" numberOfLines={1}>
                    {meta}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text size="s" style={{ flex: 1 }} numberOfLines={1}>
                      {a.management?.unpublishedByAdmin ? m.activities.lockedByAdmin : a.defaultCapacity ? f(m.activities.capacity, { n: String(a.defaultCapacity) }) : ''}
                    </Text>
                    <StatusBadge domain="activity" status={a.status} />
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
      <LoadMore query={list} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, minHeight: 92 },
  thumb: { width: 64, height: 64, borderRadius: 12, overflow: 'hidden' },
});
