import { apiKey, flattenPages, idempotencyKey, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Notice, Screen, Text } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { addMessage, conversationKey, messagesKey } from './message-cache';
import { openReport } from './safety';

type Message = components['schemas']['MessageView'];
type Conversation = components['schemas']['ConversationView'];
type Draft = { clientMessageId: string; body: string; failed: boolean };

export function counterpartName(c: Conversation, unknown: string): string {
  return c.counterpart.type === 'club' ? (c.counterpart.club?.name ?? unknown) : (c.counterpart.person?.displayName ?? unknown);
}

/** E18, and C18 with `asClubId`: most recent first, unread counts, the last message. */
export function Inbox({ asClubId }: { asClubId?: string }) {
  const { m, f } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const query = asClubId ? { asClubId } : {};
  const list = useInfiniteQuery({
    queryKey: apiKey('/v1/conversations', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/conversations', { params: { query: { ...query, cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const items = flattenPages(list.data?.pages);
  if (list.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  return (
    <Screen edges={[]}>
      {list.isError ? (
        <Notice tone="danger" text={m.common.retry} />
      ) : items.length === 0 ? (
        <Empty title={asClubId ? m.messages.clubEmpty : m.messages.empty} body={asClubId ? m.messages.clubEmptyBody : m.messages.emptyBody} />
      ) : (
        items.map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/conversation/[conversationId]', params: { conversationId: c.id } })}
            testID="conversation"
            style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.line, opacity: pressed ? 0.85 : 1 }]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight={c.unreadCount ? 'semibold' : 'medium'} numberOfLines={1}>
                {counterpartName(c, m.messages.unknownPerson)}
              </Text>
              {c.lastMessage ? (
                <Text size="s" tone="muted" numberOfLines={1}>
                  {`${c.lastMessage.mine ? `${m.messages.you}: ` : ''}${c.lastMessage.removed ? m.messages.removed : c.lastMessage.body}`}
                </Text>
              ) : null}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              {c.lastMessageAt ? (
                <Text size="xs" tone="muted">
                  {fmt.date(c.lastMessageAt)}
                </Text>
              ) : null}
              {c.unreadCount ? (
                <View style={[styles.badge, { backgroundColor: colors.primary }]} accessibilityLabel={f(m.messages.unread, { n: String(c.unreadCount) })} testID="conversation-unread">
                  <Text size="xs" weight="bold" tone="onPrimary">
                    {String(c.unreadCount)}
                  </Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        ))
      )}
      <LoadMore query={list} />
    </Screen>
  );
}

/**
 * E19 (and C18's thread) on native: an inverted list (newest at the bottom) in its own keyboard-
 * avoiding layout, not inside Screen's ScrollView. Sends are optimistic with a `clientMessageId`
 * per draft, reused on retry; the realtime echo replaces the pending bubble. Opening the thread and
 * each incoming message mark it read; "Seen" shows under my latest message the other side has read.
 * A club's replies are sent and shown as the club (BR-MSG-2).
 */
export function Thread({ conversationId }: { conversationId: string }) {
  const { m, f, errorMessage } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = { path: { conversationId } };
  const conversation = useQuery({ queryKey: conversationKey(conversationId), queryFn: () => unwrap(api.GET('/v1/conversations/{conversationId}', { params })) });
  const messages = useInfiniteQuery({
    queryKey: messagesKey(conversationId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/conversations/{conversationId}/messages', { params: { ...params, query: { cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const newest = flattenPages(messages.data?.pages);
  const latestId = newest[0]?.id;
  const lastMarked = useRef<string | null>(null);
  useEffect(() => {
    const latest = newest[0];
    if (!latest || latest.mine || lastMarked.current === latest.id) return;
    lastMarked.current = latest.id;
    void api
      .POST('/v1/conversations/{conversationId}/read', { params, body: { lastReadMessageId: latest.id } })
      .then(() => queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/conversations'] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per newest message
  }, [latestId]);

  const send = useMutation({
    mutationFn: (d: Draft) => unwrap(api.POST('/v1/conversations/{conversationId}/messages', { params, body: { clientMessageId: d.clientMessageId, body: d.body } })),
    onSuccess: (message, d) => {
      addMessage(queryClient, message);
      setDrafts((all) => all.filter((x) => x.clientMessageId !== d.clientMessageId));
      void queryClient.invalidateQueries({ queryKey: ['hobbi', '/v1/conversations'] });
    },
    onError: (_, d) => setDrafts((all) => all.map((x) => (x.clientMessageId === d.clientMessageId ? { ...x, failed: true } : x))),
  });
  const submit = () => {
    const body = text.trim();
    if (!body) return;
    const draft = { clientMessageId: idempotencyKey(), body, failed: false };
    setText('');
    setDrafts((all) => [...all, draft]);
    send.mutate(draft);
  };

  const c = conversation.data;
  const readId = c?.counterpartRead?.lastReadMessageId;
  const readIndex = readId ? newest.findIndex((x) => x.id === readId) : -1; // newest-first
  const lastMine = newest.findIndex((x) => x.mine);
  const seenId = lastMine >= 0 && readIndex >= 0 && readIndex <= lastMine ? newest[lastMine]!.id : null;
  const pending = drafts.filter((d) => !newest.some((x) => x.clientMessageId === d.clientMessageId));
  type Row = { kind: 'message'; message: Message } | { kind: 'draft'; draft: Draft };
  const rows: Row[] = [...[...pending].reverse().map((d) => ({ kind: 'draft' as const, draft: d })), ...newest.map((x) => ({ kind: 'message' as const, message: x }))];

  const bubble = (mine: boolean, body: string, faded = false) => (
    <View style={[styles.bubble, mine ? { alignSelf: 'flex-end', backgroundColor: colors.primary } : { alignSelf: 'flex-start', backgroundColor: colors.surface, borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth }, faded && { opacity: 0.7 }]}>
      <Text tone={mine ? 'onPrimary' : 'ink'}>{body}</Text>
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen options={{ title: c ? counterpartName(c, m.messages.unknownPerson) : m.messages.title }} />
      {messages.isPending ? (
        <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />
      ) : (
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => (r.kind === 'message' ? r.message.id : r.draft.clientMessageId)}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          onEndReached={() => messages.hasNextPage && void messages.fetchNextPage()}
          renderItem={({ item }) =>
            item.kind === 'message' ? (
              <View testID={item.message.mine ? 'message-mine' : 'message-theirs'} style={{ gap: 2 }}>
                {!item.message.mine && !item.message.removed && item.message.kind !== 'system' ? (
                  <Pressable
                    onLongPress={() => openReport('message', item.message.id)}
                    accessibilityActions={[{ name: 'report', label: m.safety.report }]}
                    onAccessibilityAction={(e) => e.nativeEvent.actionName === 'report' && openReport('message', item.message.id)}
                    accessibilityHint={f(m.safety.reportTitle, { target: m.safety.targets.message })}
                    testID="message-report"
                  >
                    {bubble(false, item.message.body)}
                  </Pressable>
                ) : (
                  bubble(item.message.mine, item.message.removed ? m.messages.removed : item.message.body)
                )}
                <Text size="xs" tone="muted" style={{ alignSelf: item.message.mine ? 'flex-end' : 'flex-start' }}>
                  {fmt.date(item.message.createdAt)}
                  {item.message.id === seenId ? ` · ${m.messages.seen}` : ''}
                </Text>
                {item.message.id === seenId ? <View testID="message-seen" /> : null}
              </View>
            ) : (
              <View testID="message-pending" style={{ gap: 2 }}>
                {bubble(true, item.draft.body, true)}
                {item.draft.failed ? (
                  <Pressable accessibilityRole="button" onPress={() => (setDrafts((all) => all.map((x) => (x.clientMessageId === item.draft.clientMessageId ? { ...x, failed: false } : x))), send.mutate(item.draft))} style={{ alignSelf: 'flex-end' }}>
                    <Text size="xs" tone="danger" weight="semibold">
                      {m.messages.failed}
                    </Text>
                  </Pressable>
                ) : (
                  <Text size="xs" tone="muted" style={{ alignSelf: 'flex-end' }}>
                    {m.messages.sending}
                  </Text>
                )}
              </View>
            )
          }
        />
      )}
      {c && !c.canSend ? (
        <View style={{ padding: 16, paddingBottom: 16 + insets.bottom }}>
          <Notice text={m.messages.readOnly} />
        </View>
      ) : (
        <View style={[styles.composer, { borderColor: colors.line, backgroundColor: colors.surface, paddingBottom: 10 + insets.bottom }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={m.messages.placeholder}
            placeholderTextColor={colors.muted}
            accessibilityLabel={m.messages.placeholder}
            multiline
            maxLength={4000}
            style={[styles.input, { color: colors.ink, borderColor: colors.lineStrong }]}
            testID="message-input"
          />
          <Button title={m.messages.send} disabled={!text.trim()} onPress={submit} testID="message-send" style={{ paddingHorizontal: 16 }} />
        </View>
      )}
      {send.error && !drafts.some((d) => d.failed) ? <Notice tone="danger" text={errorMessage(send.error)} /> : null}
    </KeyboardAvoidingView>
  );
}

/** Opens (or creates) the one conversation with a person or a club (BR-MSG-1) and goes to it. */
export function useOpenConversation() {
  const { errorMessage } = useI18n();
  return useMutation({
    mutationFn: (to: { userId: string } | { clubId: string }) => unwrap(api.POST('/v1/conversations', { body: to })),
    onSuccess: (c) => router.push({ pathname: '/conversation/[conversationId]', params: { conversationId: c.id } }),
    onError: (e) => Alert.alert(errorMessage(e)),
  });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, minHeight: 64 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
