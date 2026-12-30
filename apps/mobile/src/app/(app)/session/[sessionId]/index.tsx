import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, AppState, Linking, Pressable, StyleSheet, View } from 'react-native';
import { Empty, LoadMore, OfflineBanner } from '@/components/kit';
import { Button, Card, Notice, Screen, Segmented, Text, TextField } from '@/components/ui';
import { Avatar } from '@/features/social';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type Attendance = components['schemas']['AttendanceStatus'];
type Participant = components['schemas']['ParticipantView'];
type Result = { tone: 'ok' | 'dup' | 'bad'; title: string; body?: string; bookingId?: string };

// 8 characters (FD-17), or a 26-character code issued before FD-17.
const CODE = /^(?:[A-HJKMNP-Z2-9]{8}|[A-Z2-7]{26})$/;

/**
 * C11 on native (UI-UX plan P2.3, P2.4): a live "checked in" count, then two ways in. List: find a
 * person by name and check them in without a code, or type the ticket code. Scan: the camera reads
 * the ticket's QR code (FD-11's "later", now approved). Every result is spoken and shown in words, not
 * colour alone. "Mark absent" is the undo (the API records attendance; it has no delete).
 * Stitch layout: the session in the header block (from C10's link; the API has no session read), the
 * code field beside its button, a present/absent/not-marked summary and one grouped list where each
 * person is marked Present, Absent or Excused. The stack title stays "Session roster": it is the iOS
 * back button's name on the waitlist, and the native J4 journey taps it.
 */
export default function Roster() {
  const { sessionId, title, startsAt, timezone } = useLocalSearchParams<{ sessionId: string; title?: string; startsAt?: string; timezone?: string }>();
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
  const tally = { present: 0, absent: 0, excused: 0, unmarked: 0 };
  for (const p of list) tally[p.attendance?.status ?? 'unmarked'] += 1;
  const present = tally.present;
  const when = startsAt && timezone && !Number.isNaN(Date.parse(startsAt)) ? fmt.sessionTime(startsAt, timezone) : null;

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
    const value = data.replace(/[\s-]/g, '').toUpperCase();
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
      {when || title ? (
        <View style={{ gap: 2 }}>
          {when ? (
            <Text size="xl" weight="bold" accessibilityRole="header">
              {when}
            </Text>
          ) : null}
          {title ? <Text tone="muted">{title}</Text> : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          variant="secondary"
          title={r.requests}
          style={{ flex: 1, paddingHorizontal: 12 }}
          onPress={() => router.navigate({ pathname: '/requests', params: { session: sessionId } })}
          testID="roster-requests"
        />
        <Button variant="secondary" title={r.waitlist} style={{ flex: 1, paddingHorizontal: 12 }} onPress={() => router.push({ pathname: '/session/[sessionId]/waitlist', params: { sessionId } })} testID="roster-waitlist" />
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
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <TextField
                label={r.checkin}
                hideLabel
                placeholder={r.checkin}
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
            </View>
            <Button title={r.checkinButton} disabled={!code.trim()} loading={checkIn.isPending} onPress={() => checkIn.mutate(code.trim())} testID="checkin-submit" />
          </View>
          <Summary tally={tally} more={!!participants.hasNextPage} label={f(r.count, { n: String(present), total: String(list.length) })} />
          {list.length > 8 ? <TextField label={r.findName} hideLabel placeholder={r.findName} value={search} onChangeText={setSearch} autoCorrect={false} returnKeyType="search" testID="roster-search" /> : null}
          {participants.isPending ? (
            <ActivityIndicator accessibilityLabel={m.common.loading} />
          ) : participants.isError ? (
            <Notice tone="danger" text={errorMessage(participants.error)} />
          ) : list.length === 0 ? (
            <Empty title={r.empty} />
          ) : shown.length === 0 ? (
            <Text tone="muted">{r.noMatch}</Text>
          ) : (
            <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              {shown.map((p, i) => (
                <Row
                  key={p.bookingId}
                  p={p}
                  first={i === 0}
                  pending={record.isPending && record.variables?.bookingId === p.bookingId ? record.variables.status : null}
                  onRecord={(status) => record.mutate({ bookingId: p.bookingId, status })}
                />
              ))}
            </View>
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

/** Present, absent and not marked, in words and numbers (excused only when someone is). */
function Summary({ tally, more, label }: { tally: Record<'present' | 'absent' | 'excused' | 'unmarked', number>; more: boolean; label: string }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const r = m.roster;
  const cells = [
    { key: 'present', text: r.present, n: tally.present, color: colors.accentText },
    { key: 'absent', text: r.absent, n: tally.absent, color: colors.ink },
    ...(tally.excused ? [{ key: 'excused', text: r.excused, n: tally.excused, color: colors.ink }] : []),
    { key: 'unmarked', text: r.notMarked, n: tally.unmarked, color: colors.muted },
  ];
  return (
    <View accessible accessibilityRole="summary" accessibilityLabel={`${label}${more ? '+' : ''}`} testID="checkin-count" style={[styles.summary, { borderColor: colors.line, backgroundColor: colors.surface }]}>
      {cells.map((c, i) => (
        <View key={c.key} style={[styles.cell, i > 0 && { borderStartWidth: 1, borderColor: colors.line }]}>
          <Text size="s" weight="semibold" style={{ color: c.color, textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>
            {`${c.text} ${fmt.number(c.n)}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** One participant: their name, when they were checked in, and Present / Absent / Excused in one tap. */
function Row({ p, first, pending, onRecord }: { p: Participant; first: boolean; pending: Attendance | null; onRecord: (s: Attendance) => void }) {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const { colors } = useTheme();
  const r = m.roster;
  const status = pending ?? p.attendance?.status ?? null;
  const options: { value: Attendance; label: string; testID: string }[] = [
    { value: 'present', label: r.present, testID: 'participant-checkin' },
    { value: 'absent', label: r.absent, testID: 'participant-absent' },
    { value: 'excused', label: r.excused, testID: 'participant-excused' },
  ];
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }]} testID="participant">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Avatar name={p.explorer.displayName || '?'} size={40} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="semibold">{p.explorer.displayName}</Text>
          <Text size="s" tone="muted">
            {status === 'present' && p.attendance?.status === 'present' ? f(r.checkedAt, { time: fmt.date(p.attendance.recordedAt, { timeStyle: 'short' }) }) : status ? r[status] : r.notYet}
          </Text>
        </View>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={p.explorer.displayName} style={[styles.toggle, { backgroundColor: colors.greySoft, borderColor: colors.line }]}>
        {options.map((o) => {
          const on = status === o.value;
          const bg = on ? (o.value === 'present' ? colors.primary : o.value === 'absent' ? colors.coralSoft : colors.surface) : 'transparent';
          const fg = on ? (o.value === 'present' ? colors.onPrimary : o.value === 'absent' ? colors.coralInk : colors.ink) : colors.muted;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => (on ? undefined : onRecord(o.value))}
              testID={o.testID}
              style={({ pressed }) => [styles.option, { backgroundColor: bg, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text size="s" weight={on ? 'semibold' : 'medium'} style={{ color: fg }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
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
  group: { borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  row: { padding: 16, gap: 12 },
  toggle: { flexDirection: 'row', alignSelf: 'flex-start', borderRadius: 10, borderWidth: 1, padding: 3, gap: 2 },
  option: { minHeight: 40, minWidth: 76, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  summary: { flexDirection: 'row', borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  cell: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14 },
  camera: { height: 320, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#121c19' },
  target: { width: 200, height: 200, borderRadius: 24, borderWidth: 3, borderColor: 'rgba(255,255,255,0.9)' },
  hint: { position: 'absolute', bottom: 14, color: '#FFFFFF', textAlign: 'center', paddingHorizontal: 16 },
});
