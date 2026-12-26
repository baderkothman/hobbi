import { ApiError, apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { deviceTimeZone, utcToZonedLocal, zonedToUtc } from '@hobbi/i18n';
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
/** A picker Date that shows the venue's wall-clock time for `iso` (the reverse of `wall` + `zonedToUtc`). */
const pickerDate = (iso: string, tz: string) => {
  const [date, time] = utcToZonedLocal(iso, tz).split('T') as [string, string];
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  return new Date(y, mo - 1, d, h, mi);
};

/** C09: one active weekly series: its days and time, edited inline (days, start time) or ended. */
function SeriesRow({ series, onChanged }: { series: components['schemas']['SeriesView']; onChanged: () => Promise<unknown> }) {
  const { m, errorMessage } = useI18n();
  const [editing, setEditing] = useState(false);
  const [days, setDays] = useState<number[]>(series.byWeekday);
  const [time, setTime] = useState(series.localStartTime.slice(0, 5));
  const onError = (e: unknown) => Alert.alert(errorMessage(e));
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH('/v1/series/{seriesId}', { params: { path: { seriesId: series.id } }, body: { byWeekday: [...days].sort((a, b) => a - b), localStartTime: time } })),
    onSuccess: async () => {
      setEditing(false);
      Alert.alert(m.schedule.seriesUpdated);
      await onChanged();
    },
    onError,
  });
  const end = useMutation({ mutationFn: () => unwrap(api.POST('/v1/series/{seriesId}/end', { params: { path: { seriesId: series.id } } })), onSuccess: onChanged, onError });
  return (
    <View style={{ gap: 8 }} testID="series-row">
      <Text weight="medium">{`${series.byWeekday.map((d) => m.schedule.days[DAYS[d - 1] ?? 'MO']).join(', ')} · ${series.localStartTime.slice(0, 5)}`}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button variant="ghost" title={m.schedule.editSession} onPress={() => setEditing((v) => !v)} testID="series-edit" />
        <Button
          variant="ghost"
          title={m.schedule.endSeries}
          onPress={() =>
            Alert.alert(m.schedule.endSeriesTitle, m.schedule.editSeriesBody, [
              { text: m.common.cancel, style: 'cancel' },
              { text: m.schedule.endSeries, style: 'destructive', onPress: () => end.mutate() },
            ])
          }
          testID="series-end"
        />
      </View>
      {editing ? (
        <View style={{ gap: 8 }}>
          <Text size="s" tone="muted">
            {m.schedule.editSeriesBody}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {DAYS.map((d, i) => (
              <Chip key={d} label={m.schedule.days[d]} active={days.includes(i + 1)} onPress={() => setDays((all) => (all.includes(i + 1) ? all.filter((x) => x !== i + 1) : [...all, i + 1]))} testID={`series-edit-day-${d}`} />
            ))}
          </View>
          <TextField label={m.schedule.startTime} value={time} onChangeText={setTime} ltr keyboardType="numbers-and-punctuation" returnKeyType="done" submitBehavior="blurAndSubmit" placeholder="18:30" />
          <Button title={m.native.save} loading={save.isPending} disabled={days.length === 0 || !/^\d{2}:\d{2}$/.test(time)} onPress={() => save.mutate()} testID="series-edit-save" />
        </View>
      ) : null}
    </View>
  );
}

/** C09: edit one future session's time (in its venue zone) and capacity; capacity can't drop below seats held. */
function SessionEditor({ session, onDone }: { session: components['schemas']['ActivitySessionView']; onDone: () => Promise<unknown> }) {
  const { m, errorMessage } = useI18n();
  const [start, setStart] = useState(() => pickerDate(session.startsAt, session.timezone));
  const [end, setEnd] = useState(() => pickerDate(session.endsAt, session.timezone));
  const [capacity, setCapacity] = useState(String(session.capacity));
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PATCH('/v1/sessions/{sessionId}', {
          params: { path: { sessionId: session.id } },
          body: { startsAt: zonedToUtc(wall(start), session.timezone), endsAt: zonedToUtc(wall(end), session.timezone), capacity: Number(capacity) },
        }),
      ),
    onSuccess: onDone,
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  return (
    <View style={{ gap: 8 }} testID="session-editor">
      <Text size="s" tone="muted">
        {m.schedule.editSessionBody.replace('{tz}', session.timezone)}
      </Text>
      <DateTimeField label={m.schedule.startsAt} value={start} onChange={setStart} />
      <DateTimeField label={m.schedule.endsAt} value={end} onChange={setEnd} />
      <TextField label={m.schedule.capacity} value={capacity} onChangeText={setCapacity} keyboardType="numbers-and-punctuation" returnKeyType="done" submitBehavior="blurAndSubmit" testID="session-edit-capacity" />
      <Button title={m.native.save} loading={save.isPending} disabled={Number(capacity) < 1} onPress={() => save.mutate()} testID="session-edit-save" />
    </View>
  );
}
const at = (daysAhead: number, h: number, min: number) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(h, min, 0, 0);
  return d;
};

/**
 * C09 on native: one-off sessions (add, edit) and weekly series (add, edit, end), cancellation with a reason, publish and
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
  const [editingSession, setEditingSession] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [publishError, setPublishError] = useState<ApiError | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/series') }),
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
  const seriesList = useQuery({
    queryKey: apiKey('/v1/activities/{activityId}/series', params),
    queryFn: () => unwrap(api.GET('/v1/activities/{activityId}/series', { params })),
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
              <Button variant="ghost" title={m.schedule.editSession} onPress={() => setEditingSession(editingSession === s.id ? null : s.id)} testID="session-edit" />
              <Button variant="ghost" title={m.schedule.cancelSession} onPress={() => setCancelling(cancelling === s.id ? null : s.id)} />
            </View>
            {editingSession === s.id ? (
              <SessionEditor
                session={s}
                onDone={async () => {
                  setEditingSession(null);
                  Alert.alert(m.schedule.sessionUpdated);
                  await refresh();
                }}
              />
            ) : null}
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
        <TextField label={m.schedule.duration} value={duration} onChangeText={setDuration} ltr keyboardType="numbers-and-punctuation" returnKeyType="done" submitBehavior="blurAndSubmit" />
        <DateTimeField label={m.schedule.startsOn} value={from} onChange={setFrom} mode="date" />
        <DateTimeField label={m.schedule.endsOn} value={until} onChange={setUntil} mode="date" />
        <Button variant="secondary" title={m.schedule.addSeries} loading={addSeries.isPending} disabled={days.length === 0 || !(Number(duration) > 0)} onPress={() => addSeries.mutate()} testID="series-add" />
        {(seriesList.data?.data ?? [])
          .filter((x) => x.status === 'active')
          .map((x) => (
            <SeriesRow key={x.id} series={x} onChanged={refresh} />
          ))}
      </Card>
    </Screen>
  );
}
