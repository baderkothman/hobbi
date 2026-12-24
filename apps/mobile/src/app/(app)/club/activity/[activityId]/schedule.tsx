import { ApiError, apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { deviceTimeZone, zonedToUtc } from '@hobbi/i18n';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { DateTimeField } from '@/components/date-time-field';
import { Chip } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
const pad = (n: number) => String(n).padStart(2, '0');
/** The wall-clock reading of a picker Date as `YYYY-MM-DDTHH:mm` (pickers work in the device zone). */
const wall = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ymd = (d: Date) => wall(d).slice(0, 10);
const at = (daysAhead: number, h: number, min: number) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(h, min, 0, 0);
  return d;
};

/**
 * C09 on native: one-off sessions and weekly series, cancellation with a reason, publish and
 * unpublish. Times are read as wall-clock times in the chosen venue time zone (default: this
 * device's), so a club abroad still schedules correctly. Sensible defaults (tomorrow evening, a
 * four-week series) mean adding a session needs no picker interaction.
 */
export default function Schedule() {
  const { activityId } = useLocalSearchParams<{ activityId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { activityId } };
  const activity = useQuery({ queryKey: apiKey('/v1/activities/{activityId}', params), queryFn: () => unwrap(api.GET('/v1/activities/{activityId}', { params })) });
  const [now] = useState(() => new Date().toISOString());
  const sessionQuery = { from: now };
  const sessions = useInfiniteQuery({
    queryKey: apiKey('/v1/activities/{activityId}/sessions', { ...params, query: sessionQuery }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/activities/{activityId}/sessions', { params: { ...params, query: { ...sessionQuery, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const [tz, setTz] = useState(deviceTimeZone());
  const [start, setStart] = useState(() => at(1, 18, 0));
  const [end, setEnd] = useState(() => at(1, 19, 30));
  const [days, setDays] = useState<string[]>(['TU', 'TH']);
  const [time, setTime] = useState(() => at(0, 18, 30));
  const [duration, setDuration] = useState('90');
  const [from, setFrom] = useState(() => at(1, 0, 0));
  const [until, setUntil] = useState(() => at(29, 0, 0));
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [publishError, setPublishError] = useState<ApiError | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/activities') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/dashboard') }),
    ]);
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const addSession = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/v1/activities/{activityId}/sessions', { params, body: { startsAt: zonedToUtc(wall(start), tz), endsAt: zonedToUtc(wall(end), tz), timezone: tz } })),
    onSuccess: async () => {
      Alert.alert(m.schedule.sessionAdded);
      await refresh();
    },
    onError,
  });
  const addSeries = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/activities/{activityId}/series', {
          params,
          body: {
            frequency: 'weekly',
            interval: 1,
            byWeekday: days.map((d) => DAYS.indexOf(d as (typeof DAYS)[number]) + 1).sort((x, y) => x - y),
            startsOn: ymd(from),
            endsOn: ymd(until),
            timezone: tz,
            localStartTime: wall(time).slice(11, 16),
            durationMinutes: Number(duration),
          },
        }),
      ),
    onSuccess: async () => {
      Alert.alert(m.schedule.seriesAdded);
      await refresh();
    },
    onError,
  });
  const cancelSession = useMutation({
    mutationFn: (sessionId: string) => unwrap(api.POST('/v1/sessions/{sessionId}/cancel', { params: { path: { sessionId } }, body: { reason: reason.trim() } })),
    onSuccess: async () => {
      setCancelling(null);
      setReason('');
      await refresh();
    },
    onError,
  });
  const publish = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/activities/{activityId}/publish', { params })),
    onSuccess: async () => {
      setPublishError(null);
      Alert.alert(m.schedule.published);
      await refresh();
    },
    onError: (e) => (e instanceof ApiError ? setPublishError(e) : onError(e)),
  });
  const unpublish = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/activities/{activityId}/unpublish', { params })),
    onSuccess: refresh,
    onError,
  });

  if (activity.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  if (activity.isError)
    return (
      <Screen>
        <Notice tone="danger" text={errorMessage(activity.error)} />
      </Screen>
    );
  const a = activity.data;
  const list = flattenPages(sessions.data?.pages).filter((s) => s.status === 'scheduled');

  return (
    <Screen>
      <Stack.Screen options={{ title: a.title }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <View testID="activity-status">
          <StatusBadge domain="activity" status={a.status} />
        </View>
        <Button variant="ghost" title={m.editor.editTitle} onPress={() => router.push({ pathname: '/club/activity/[activityId]/edit', params: { activityId } })} />
      </View>
      {a.status === 'published' ? (
        <Button
          variant="secondary"
          title={m.schedule.unpublish}
          testID="activity-unpublish"
          onPress={() =>
            Alert.alert(m.schedule.unpublishTitle, m.schedule.unpublishBody, [
              { text: m.common.cancel, style: 'cancel' },
              { text: m.schedule.unpublish, style: 'destructive', onPress: () => unpublish.mutate() },
            ])
          }
        />
      ) : (
        <Button title={m.schedule.publish} loading={publish.isPending} disabled={!!a.management?.unpublishedByAdmin} onPress={() => publish.mutate()} testID="activity-publish" />
      )}
      {publishError ? (
        <View style={{ gap: 8 }} testID="publish-error">
          <Notice tone="danger" text={errorMessage(publishError)} />
          {publishError.code === 'CLUB_NOT_VERIFIED' ? <Button variant="secondary" title={m.clubHome.stepVerify} onPress={() => router.push('/club/verification')} testID="publish-verify" /> : null}
        </View>
      ) : null}

      <Text size="l" weight="semibold" accessibilityRole="header">
        {m.schedule.sessions}
      </Text>
      {sessions.isPending ? (
        <ActivityIndicator />
      ) : list.length === 0 ? (
        <Text tone="muted">{m.schedule.noSessions}</Text>
      ) : (
        list.map((s) => (
          <Card key={s.id} style={{ gap: 6 }} testID="club-session">
            <Text weight="semibold">{fmt.sessionTime(s.startsAt, s.timezone)}</Text>
            {s.capacity != null ? <Text size="s">{f(m.schedule.held, { taken: fmt.number(s.capacity - (s.availableSeats ?? 0)), capacity: fmt.number(s.capacity) })}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button variant="ghost" title={m.schedule.roster} onPress={() => router.push({ pathname: '/session/[sessionId]', params: { sessionId: s.id } })} />
              <Button variant="ghost" title={m.schedule.cancelSession} onPress={() => setCancelling(cancelling === s.id ? null : s.id)} />
            </View>
            {cancelling === s.id ? (
              <View style={{ gap: 8 }}>
                <Text size="s">{m.schedule.cancelBody}</Text>
                <TextField label={m.schedule.cancelReason} value={reason} onChangeText={setReason} maxLength={500} />
                <Button variant="destructive" title={m.schedule.cancelSession} disabled={reason.trim().length < 3} loading={cancelSession.isPending} onPress={() => cancelSession.mutate(s.id)} />
              </View>
            ) : null}
          </Card>
        ))
      )}

      <Card>
        <TextField label={m.schedule.timezone} value={tz} onChangeText={setTz} ltr autoCapitalize="none" autoCorrect={false} testID="schedule-tz" />
        <Text size="s" tone="muted">
          {m.schedule.tzHint}
        </Text>
      </Card>
      <Card>
        <Text weight="semibold" size="l">
          {m.schedule.addSession}
        </Text>
        <DateTimeField label={m.schedule.startsAt} value={start} onChange={setStart} />
        <DateTimeField label={m.schedule.endsAt} value={end} onChange={setEnd} />
        <Button title={m.schedule.addSession} loading={addSession.isPending} disabled={end <= start} onPress={() => addSession.mutate()} testID="session-add" />
      </Card>
      <Card>
        <Text weight="semibold" size="l">
          {m.schedule.series}
        </Text>
        <Text weight="semibold" size="s">
          {m.schedule.weekdays}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {DAYS.map((d) => (
            <Chip key={d} label={m.schedule.days[d]} active={days.includes(d)} onPress={() => setDays((all) => (all.includes(d) ? all.filter((x) => x !== d) : [...all, d]))} />
          ))}
        </View>
        <DateTimeField label={m.schedule.startTime} value={time} onChange={setTime} mode="time" />
        <TextField label={m.schedule.duration} value={duration} onChangeText={setDuration} ltr keyboardType="number-pad" />
        <DateTimeField label={m.schedule.startsOn} value={from} onChange={setFrom} mode="date" />
        <DateTimeField label={m.schedule.endsOn} value={until} onChange={setUntil} mode="date" />
        <Button variant="secondary" title={m.schedule.addSeries} loading={addSeries.isPending} disabled={days.length === 0 || !(Number(duration) > 0)} onPress={() => addSeries.mutate()} testID="series-add" />
      </Card>
    </Screen>
  );
}
