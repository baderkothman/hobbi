import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Attendance = components['schemas']['AttendanceStatus'];

/** C11 on native: check-in by ticket code, then attendance (present, absent, excused) per participant. */
export default function Roster() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const key = apiKey('/v1/sessions/{sessionId}/participants', { path: { sessionId } });
  const participants = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/sessions/{sessionId}/participants', { params: { path: { sessionId }, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const record = useMutation({
    mutationFn: ({ bookingId, status }: { bookingId: string; status: Attendance }) =>
      unwrap(api.PUT('/v1/bookings/{bookingId}/attendance', { params: { path: { bookingId } }, body: { status } })),
    onError: (e) => Alert.alert(errorMessage(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const checkIn = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/sessions/{sessionId}/check-ins', { params: { path: { sessionId } }, body: { ticketCode: code.trim() } })),
    onSuccess: async (r) => {
      setCode('');
      setDone(f(r.alreadyCheckedIn ? m.roster.alreadyCheckedIn : m.roster.checkedIn, { name: r.explorer.displayName }));
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const list = flattenPages(participants.data?.pages);

  return (
    <Screen>
      <Card>
        <TextField
          label={m.roster.checkin}
          value={code}
          onChangeText={(v) => {
            setCode(v);
            setDone(null);
          }}
          ltr
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => code.trim() && checkIn.mutate()}
          testID="ticket-code-input"
        />
        <Button title={m.roster.checkinButton} disabled={!code.trim()} loading={checkIn.isPending} onPress={() => checkIn.mutate()} testID="checkin-submit" />
        {checkIn.error ? <Notice tone="danger" text={errorMessage(checkIn.error)} /> : null}
        {done ? <Notice text={done} /> : null}
      </Card>
      <Text size="l" weight="semibold" accessibilityRole="header">
        {m.roster.participants}
      </Text>
      {participants.isPending ? (
        <ActivityIndicator />
      ) : participants.isError ? (
        <Notice tone="danger" text={errorMessage(participants.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.roster.empty} />
      ) : (
        list.map((p) => {
          const value = record.isPending && record.variables?.bookingId === p.bookingId ? record.variables.status : p.attendance?.status;
          return (
            <View key={p.bookingId} style={{ gap: 6 }} testID="participant">
              <Text weight="semibold">{p.explorer.displayName}</Text>
              <Segmented<Attendance>
                label={p.explorer.displayName}
                value={(value ?? '') as Attendance}
                onChange={(status) => record.mutate({ bookingId: p.bookingId, status })}
                options={(['present', 'absent', 'excused'] as const).map((s) => ({ value: s, label: m.roster[s] }))}
              />
            </View>
          );
        })
      )}
      <LoadMore query={participants} />
    </Screen>
  );
}
