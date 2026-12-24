import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

type Attendance = components['schemas']['AttendanceStatus'];

/** C11 on native: check-in by ticket code, attendance per participant, announcements (BR-ATT-3), and the way to the session's requests and waitlist. */
export default function Roster() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const announce = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/sessions/{sessionId}/announcements', { params: { path: { sessionId } }, body: { message: message.trim() } })),
    onSuccess: () => {
      setMessage('');
      Alert.alert(m.roster.announced);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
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
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          variant="secondary"
          title={m.roster.requests}
          style={{ flex: 1 }}
          onPress={() => router.navigate({ pathname: '/requests', params: { session: sessionId } })}
          testID="roster-requests"
        />
        <Button variant="secondary" title={m.roster.waitlist} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/session/[sessionId]/waitlist', params: { sessionId } })} testID="roster-waitlist" />
      </View>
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
      <Card>
        <Text weight="semibold" size="l" accessibilityRole="header">
          {m.roster.announce}
        </Text>
        <Text size="s">{m.roster.announceLead}</Text>
        <TextField label={m.roster.announceMessage} value={message} onChangeText={setMessage} maxLength={500} multiline style={{ minHeight: 90, textAlignVertical: 'top', paddingTop: 12 }} testID="announce-message" />
        <Button title={m.roster.announceSend} disabled={!message.trim()} loading={announce.isPending} onPress={() => announce.mutate()} testID="announce-send" />
      </Card>
    </Screen>
  );
}
