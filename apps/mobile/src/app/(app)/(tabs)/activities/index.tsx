import { flattenPages } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Segmented, Text } from '@/components/ui';
import { useClubActivities, useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

type Status = 'draft' | 'published' | 'unpublished';

/** C07 on native: drafts, published and unpublished, each opening its schedule (C09). */
export default function Activities() {
  const { m, locale, errorMessage } = useI18n();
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
      <Button title={m.activities.new} onPress={() => router.push('/club/activity/new')} testID="activity-new" />
      <Segmented label={m.activities.title} value={status} onChange={setStatus} options={(['draft', 'published', 'unpublished'] as const).map((s) => ({ value: s, label: m.activities.tabs[s] }))} />
      {list.isPending ? (
        <ActivityIndicator />
      ) : list.isError ? (
        <Notice tone="danger" text={errorMessage(list.error)} />
      ) : items.length === 0 ? (
        <Empty title={m.activities.empty} body={m.activities.emptyBody} />
      ) : (
        items.map((a) => (
          <Pressable
            key={a.id}
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/club/activity/[activityId]/schedule', params: { activityId: a.id } })}
            testID="club-activity"
            style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.85 : 1 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="semibold">{a.title}</Text>
              <Text size="s" tone="muted">
                {categoryName(locale, a.category.slug, a.category.name)}
              </Text>
            </View>
            <Text tone="accent" weight="semibold">
              {m.activities.schedule}
            </Text>
          </Pressable>
        ))
      )}
      <LoadMore query={list} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
});
