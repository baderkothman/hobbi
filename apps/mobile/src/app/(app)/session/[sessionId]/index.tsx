import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, AppState, Linking, StyleSheet, View } from 'react-native';
import { Empty, LoadMore, OfflineBanner } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type Attendance = components['schemas']['AttendanceStatus'];
type Participant = components['schemas']['ParticipantView'];
type Result = { tone: 'ok' | 'dup' | 'bad'; title: string; body?: string; bookingId?: string };

const CODE = /^[A-Z2-7]{26}$/;

/**
 * C11 on native (UI-UX plan P2.3, P2.4): a live "checked in" count, then two ways in. List: find a
 * person by name and check them in without a code, or type the ticket code. Scan: the camera reads
 * the ticket's QR code (FD-11's "later", now approved). Every result is spoken and shown in words, not
 * colour alone. "Mark absent" is the undo (the API records attendance; it has no delete).
 */
export default function Roster() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const r = m.roster;
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'list' | 'scan'>('list');
  const [code, setCode] = useState('');
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [message, setMessage] = useState('');
  const lastScan = useRef<{ code: string; at: number } | null>(null);

  const key = apiKey('/v1/sessions/{sessionId}/participants', { path: { sessionId } });
  const participants = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/sessions/{sessionId}/participants', { params: { path: { sessionId }, query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const list = flattenPages(participants.data?.pages);
  const present = list.filter((p) => p.attendance?.status === 'present').length;

  const show = (next: Result) => {
    setResult(next);
    AccessibilityInfo.announceForAccessibility(next.body ? `${next.title}. ${next.body}` : next.title);
    void Haptics.notificationAsync(next.tone === 'ok' ? Haptics.NotificationFeedbackType.Success : next.tone === 'dup' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  };

  const announce = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/sessions/{sessionId}/announcements', { params: { path: { sessionId } }, body: { message: message.trim() } })),
    onSuccess: () => {
      setMessage('');
      Alert.alert(r.announced);
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const record = useMutation({
    mutationFn: ({ bookingId, status }: { bookingId: string; status: Attendance }) =>
      unwrap(api.PUT('/v1/bookings/{bookingId}/attendance', { params: { path: { bookingId } }, body: { status } })),
    onError: (e) => Alert.alert(errorMessage(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const checkIn = useMutation({
    mutationFn: (ticketCode: string) => unwrap(api.POST('/v1/sessions/{sessionId}/check-ins', { params: { path: { sessionId } }, body: { ticketCode } })),
    onSuccess: async (res) => {
      setCode('');
      const when = fmt.date(res.attendance.recordedAt, { timeStyle: 'short' });
      show(
        res.alreadyCheckedIn
          ? { tone: 'dup', title: f(r.alreadyCheckedIn, { name: res.explorer.displayName }), body: f(r.checkedAt, { time: when }), bookingId: res.bookingId }
          : { tone: 'ok', title: f(r.checkedIn, { name: res.explorer.displayName }), bookingId: res.bookingId },
      );
      await queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) => show({ tone: 'bad', title: errorMessage(e) }),
  });

  const onScan = ({ data }: { data: string }) => {
    const value = data.trim().toUpperCase();
    const now = Date.now();
    // The camera reports the same code many times a second: act once per code every few seconds.
    if (checkIn.isPending || (lastScan.current?.code === value && now - lastScan.current.at < 4000)) return;
    lastScan.current = { code: value, at: now };
    if (!CODE.test(value)) return show({ tone: 'bad', title: r.notATicket });
    checkIn.mutate(value);
  };

  const needle = search.trim().toLocaleLowerCase();
  const shown = needle ? list.filter((p) => p.explorer.displayName.toLocaleLowerCase().includes(needle)) : list;

  return (
    <Screen>
      <OfflineBanner />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          variant="secondary"
          title={r.requests}
          style={{ flex: 1 }}
          onPress={() => router.navigate({ pathname: '/requests', params: { session: sessionId } })}
          testID="roster-requests"
        />
        <Button variant="secondary" title={r.waitlist} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/session/[sessionId]/waitlist', params: { sessionId } })} testID="roster-waitlist" />
      </View>

      <View style={{ gap: 6 }} accessible accessibilityRole="progressbar" accessibilityLabel={f(r.count, { n: String(present), total: String(list.length) })} testID="checkin-count">
        <Text weight="semibold">{f(r.count, { n: fmt.number(present), total: `${fmt.number(list.length)}${participants.hasNextPage ? '+' : ''}` })}</Text>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.greySoft, overflow: 'hidden' }}>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.primary, width: `${list.length ? (present / list.length) * 100 : 0}%` }} />
        </View>
      </View>

      <Segmented<'list' | 'scan'>
        label={r.checkin}
        value={mode}
        onChange={(v) => {
          setMode(v);
          setResult(null);
        }}
        options={[
          { value: 'list', label: r.modeList },
          { value: 'scan', label: r.modeScan },
        ]}
      />

      {result ? <ResultCard result={result} onMarkAbsent={(bookingId) => (record.mutate({ bookingId, status: 'absent' }), setResult(null))} /> : null}

      {mode === 'scan' ? (
        <Scanner onScan={onScan} />
      ) : (
        <>
          <Card>
            <TextField
              label={r.checkin}
              value={code}
              onChangeText={(v) => {
                setCode(v);
                setResult(null);
              }}
              ltr
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => code.trim() && checkIn.mutate(code.trim())}
              testID="ticket-code-input"
            />
            <Button title={r.checkinButton} disabled={!code.trim()} loading={checkIn.isPending} onPress={() => checkIn.mutate(code.trim())} testID="checkin-submit" />
          </Card>
          <TextField label={r.findName} value={search} onChangeText={setSearch} autoCorrect={false} returnKeyType="search" testID="roster-search" />
          <Text size="l" weight="semibold" accessibilityRole="header">
            {r.participants}
          </Text>
          {participants.isPending ? (
            <ActivityIndicator accessibilityLabel={m.common.loading} />
          ) : participants.isError ? (
            <Notice tone="danger" text={errorMessage(participants.error)} />
          ) : list.length === 0 ? (
            <Empty title={r.empty} />
          ) : shown.length === 0 ? (
            <Text tone="muted">{r.noMatch}</Text>
          ) : (
            shown.map((p) => <Row key={p.bookingId} p={p} pending={record.isPending && record.variables?.bookingId === p.bookingId ? record.variables.status : null} onRecord={(status) => record.mutate({ bookingId: p.bookingId, status })} />)
          )}
          <LoadMore query={participants} />
        </>
      )}

      <Card>
        <Text weight="semibold" size="l" accessibilityRole="header">
          {r.announce}
        </Text>
        <Text size="s">{r.announceLead}</Text>
        <TextField label={r.announceMessage} value={message} onChangeText={setMessage} maxLength={500} multiline style={{ minHeight: 90, textAlignVertical: 'top', paddingTop: 12 }} testID="announce-message" />
        <Button title={r.announceSend} disabled={!message.trim()} loading={announce.isPending} onPress={() => announce.mutate()} testID="announce-send" />
      </Card>
    </Screen>
  );
}

/** One participant: status in words, one-tap check-in, and attendance after the session. */
function Row({ p, pending, onRecord }: { p: Participant; pending: Attendance | null; onRecord: (s: Attendance) => void }) {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const r = m.roster;
  const status = pending ?? p.attendance?.status ?? null;
  const here = status === 'present';
  return (
    <View style={{ gap: 6 }} testID="participant">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="semibold">{p.explorer.displayName}</Text>
          <Text size="s" tone="muted">
            {here && p.attendance ? f(r.checkedAt, { time: fmt.date(p.attendance.recordedAt, { timeStyle: 'short' }) }) : status ? r[status] : r.notYet}
          </Text>
        </View>
        {here ? (
          <Button variant="secondary" title={r.markAbsent} onPress={() => onRecord('absent')} testID="participant-absent" />
        ) : (
          <Button title={r.checkInRow} onPress={() => onRecord('present')} testID="participant-checkin" />
        )}
      </View>
    </View>
  );
}

function ResultCard({ result, onMarkAbsent }: { result: Result; onMarkAbsent: (bookingId: string) => void }) {
  const { m } = useI18n();
  const { colors } = useTheme();
  const tone = { ok: { bg: colors.tealSoft, fg: colors.accentTextStrong, icon: '✓' }, dup: { bg: colors.yellowSoft, fg: colors.yellowInk, icon: '◷' }, bad: { bg: colors.coralSoft, fg: colors.coralInk, icon: '✕' } }[result.tone];
  return (
    <View style={[styles.result, { backgroundColor: tone.bg }]} accessibilityRole={result.tone === 'bad' ? 'alert' : 'text'} testID={`checkin-result-${result.tone}`}>
      <Text size="xl" weight="bold" style={{ color: tone.fg }} accessibilityElementsHidden importantForAccessibility="no">
        {tone.icon}
      </Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="semibold" style={{ color: tone.fg }}>
          {result.title}
        </Text>
        {result.body ? (
          <Text size="s" style={{ color: tone.fg }}>
            {result.body}
          </Text>
        ) : null}
        {result.tone === 'ok' && result.bookingId ? <Button variant="ghost" title={m.roster.wrongPerson} onPress={() => onMarkAbsent(result.bookingId!)} style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} /> : null}
      </View>
    </View>
  );
}

/** The camera, asked for only when Scan is chosen; the list stays the way in without it. */
function Scanner({ onScan }: { onScan: (r: { data: string }) => void }) {
  const { m } = useI18n();
  const r = m.roster;
  const [permission, request] = useCameraPermissions();
  // Off when another screen is pushed over the roster or the app is in the background: no scanning out of sight.
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  if (!permission) return <ActivityIndicator accessibilityLabel={m.common.loading} />;
  if (!permission.granted)
    return (
      <Card style={{ gap: 10 }} testID="camera-permission">
        <Text>{permission.canAskAgain ? r.cameraNeeded : r.cameraDenied}</Text>
        {permission.canAskAgain ? <Button title={r.cameraAllow} onPress={() => void request()} testID="camera-allow" /> : <Button variant="secondary" title={r.openSettings} onPress={() => void Linking.openSettings()} />}
      </Card>
    );
  return (
    <View style={styles.camera} accessibilityLabel={r.scanHint}>
      {focused && active ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} /> : null}
      <View style={styles.target} pointerEvents="none" />
      <Text size="s" weight="semibold" style={styles.hint}>
        {r.scanHint}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14 },
  camera: { height: 320, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#121c19' },
  target: { width: 200, height: 200, borderRadius: 24, borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)' },
  hint: { position: 'absolute', bottom: 14, color: '#FFFFFF', textAlign: 'center', paddingHorizontal: 16 },
});
