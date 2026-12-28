import { apiKey, flattenPages, nextCursor, notificationTarget, unwrap, type components, type NotificationTarget } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { AccountGroup, accountContent } from '@/features/explorer-account-ui';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type Notification = components['schemas']['NotificationView'];

function open(target: NotificationTarget) {
  if (target.kind === 'booking') router.push({ pathname: '/booking/[bookingId]', params: { bookingId: target.bookingId } });
  else if (target.kind === 'activity') router.push({ pathname: '/activity/[activityId]', params: { activityId: target.activityId } });
  else if (target.kind === 'offer') router.push({ pathname: '/waitlist/[entryId]', params: target.sessionId ? { entryId: target.entryId, session: target.sessionId } : { entryId: target.entryId } });
  else if (target.kind === 'media') router.push({ pathname: '/media/[mediaId]', params: { mediaId: target.mediaId } });
  // `verification` has no native screen yet (C04 is web-only so far): the notification only marks as read.
}

/**
 * E20 on native: newest first, titles from the localized catalogue by `type` (G-03). Opening one
 * marks it read and follows its deep link. Push delivery is separate and still blocked (Q-11).
 */
export default function Notifications() {
  const { m, catalog, errorMessage, formatRelative } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: apiKey('/v1/notifications'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/notifications', { params: { query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/notifications') });
  const markRead = useMutation({
    mutationFn: (n: Notification) => unwrap(api.POST('/v1/notifications/{notificationId}/read', { params: { path: { notificationId: n.id } } })),
    onSettled: refresh,
  });
  const markAll = useMutation({ mutationFn: () => unwrap(api.POST('/v1/notifications/read-all')), onSettled: refresh, onError: (e) => Alert.alert(errorMessage(e)) });
  const remove = useMutation({
    mutationFn: (n: Notification) => unwrap(api.DELETE('/v1/notifications/{notificationId}', { params: { path: { notificationId: n.id } } })),
    onSettled: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const items = flattenPages(list.data?.pages);
  const anyUnread = items.some((n) => !n.readAt);
  const calendarDay = (iso: string) => fmt.date(iso, { dateStyle: 'short' });
  const today = calendarDay(new Date().toISOString());
  const groups = [
    { title: m.notifications.today, rows: items.filter((n) => calendarDay(n.createdAt) === today) },
    { title: m.notifications.earlier, rows: items.filter((n) => calendarDay(n.createdAt) !== today) },
  ];

  return (
    <Screen contentStyle={accountContent}>
      <Stack.Screen
        options={{
          headerRight: anyUnread
            ? () => (
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: markAll.isPending }} disabled={markAll.isPending} onPress={() => markAll.mutate()} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text tone="accent" weight="semibold">
                    {m.notifications.markAll}
                  </Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      {list.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : list.isError ? (
        <Notice tone="danger" text={errorMessage(list.error)} />
      ) : items.length === 0 ? (
        <Empty title={m.notifications.empty} body={m.notifications.emptyBody} />
      ) : (
        groups.filter(({ rows }) => rows.length > 0).map(({ title, rows }) => (
          <View key={title} style={styles.section}>
            <Text accessibilityRole="header" size="l" weight="semibold">{title}</Text>
            <AccountGroup>
              {rows.map((n, index) => (
                <View key={n.id} style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: !n.readAt }}
                    onPress={() => {
                      if (!n.readAt) markRead.mutate(n);
                      const target = notificationTarget(n);
                      if (target) open(target);
                    }}
                    testID={`notification-${n.type}`}
                    style={({ pressed }) => [styles.notification, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <View style={[styles.dot, { backgroundColor: n.readAt ? 'transparent' : colors.primary }]} />
                    <View style={styles.copy}>
                      <Text weight={n.readAt ? 'medium' : 'semibold'}>{catalog.notifications[n.type] ?? n.title}</Text>
                      {n.body ? <Text size="s" tone="muted" numberOfLines={2}>{n.body}</Text> : null}
                      <Text size="xs" tone="muted">{formatRelative(n.createdAt)}</Text>
                    </View>
                  </Pressable>
                  <Button variant="ghost" title="✕" accessibilityLabel={m.notifications.remove} onPress={() => remove.mutate(n)} style={styles.remove} />
                </View>
              ))}
            </AccountGroup>
          </View>
        ))
      )}
      <LoadMore query={list} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  notification: { flex: 1, flexDirection: 'row', gap: 10, padding: 12, minHeight: 48 },
  copy: { flex: 1, gap: 3 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  remove: { width: 44, paddingHorizontal: 0 },
});
