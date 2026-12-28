import { apiKey, flattenPages, idempotencyKey, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, LoadMore, VerifiedMark } from '@/components/kit';
import { NotificationsButton } from '@/components/notifications-button';
import { Button, Notice, Screen, Segmented, Text, TextField } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { addMessage, conversationKey, messagesKey } from './message-cache';
import { openReport } from './safety';
import { Avatar, SocialAction } from './social';

type Message = components['schemas']['MessageView'];
type Conversation = components['schemas']['ConversationView'];
type InboxFilter = 'all' | 'unread' | 'clubs';
type Draft = { clientMessageId: string; body: string; failed: boolean };

export function counterpartName(c: Conversation, unknown: string): string {
  return c.counterpart.type === 'club' ? (c.counterpart.club?.name ?? unknown) : (c.counterpart.person?.displayName ?? unknown);
}

/** E18, and C18 with `asClubId`: most recent first, unread counts, the last message. */
export function Inbox({ asClubId }: { asClubId?: string }) {
  const { m, f, locale } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const query = asClubId ? { asClubId } : {};
  const list = useInfiniteQuery({
    queryKey: apiKey('/v1/conversations', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/conversations', { params: { query: { ...query, cursor: pageParam, limit: 30 } } })),
    getNextPageParam: nextCursor,
  });
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const items = flattenPages(list.data?.pages);
  const searchTerm = search.trim().toLocaleLowerCase(locale);
  const visible = asClubId
    ? items
    : items.filter((c) => {
        if (filter === 'unread' && c.unreadCount === 0) return false;
        if (filter === 'clubs' && c.counterpart.type !== 'club') return false;
        return !searchTerm || counterpartName(c, m.messages.unknownPerson).toLocaleLowerCase(locale).includes(searchTerm);
      });
  const toggleSearch = () => {
    setSearching(!searching);
    if (searching) setSearch('');
  };
  if (list.isPending) return <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />;
  return (
    <Screen edges={[]} contentStyle={asClubId ? undefined : { paddingHorizontal: 20 }}>
      {!asClubId ? (
        <>
          <Stack.Screen
            options={{
              headerRight: () => (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <SocialAction icon={searching ? 'close' : 'search'} label={searching ? m.messages.closeSearch : m.messages.search} onPress={toggleSearch} />
                  <NotificationsButton />
                </View>
              ),
            }}
          />
          {searching ? <TextField label={m.messages.search} value={search} onChangeText={setSearch} returnKeyType="search" autoFocus /> : null}
          <Segmented<InboxFilter>
            label={m.messages.title}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: m.messages.all },
              { value: 'unread', label: m.messages.unreadOnly },
              { value: 'clubs', label: m.explore.clubs },
            ]}
          />
        </>
      ) : null}
      {list.isError ? (
        <Notice tone="danger" text={m.common.retry} />
      ) : items.length === 0 ? (
        <Empty title={asClubId ? m.messages.clubEmpty : m.messages.empty} body={asClubId ? m.messages.clubEmptyBody : m.messages.emptyBody} />
      ) : visible.length === 0 ? (
        <Empty title={m.messages.noMatches} />
      ) : (
        <View style={asClubId ? { gap: 16 } : undefined}>
          {visible.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="link"
              onPress={() => router.push({ pathname: '/conversation/[conversationId]', params: { conversationId: c.id } })}
              testID="conversation"
              style={({ pressed }) => [
                styles.row,
                !asClubId && styles.explorerRow,
                { backgroundColor: asClubId || c.unreadCount ? colors.surface : colors.bg, borderColor: colors.line, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              {!asClubId ? <Avatar name={counterpartName(c, m.messages.unknownPerson)} url={c.counterpart.person?.avatar?.url} size={48} /> : null}
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                  <Text weight={c.unreadCount ? 'bold' : 'medium'} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {counterpartName(c, m.messages.unknownPerson)}
                  </Text>
                  {!asClubId && c.counterpart.club?.verified ? <VerifiedMark /> : null}
                </View>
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
          ))}
        </View>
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
  const { m, f, errorMessage, rtl } = useI18n();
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

  const mute = useMutation({
    mutationFn: (muted: boolean) => muted
      ? unwrap(api.DELETE('/v1/conversations/{conversationId}/mute', { params }))
      : unwrap(api.PUT('/v1/conversations/{conversationId}/mute', { params })),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: conversationKey(conversationId) }),
        queryClient.invalidateQueries({ queryKey: apiKey('/v1/conversations') }),
      ]);
    },
    onError: (error) => Alert.alert(errorMessage(error)),
  });
  const c = conversation.data;
  const title = c ? counterpartName(c, m.messages.unknownPerson) : m.messages.title;
  const openThreadActions = () => {
    if (!c || mute.isPending) return;
    const club = c.counterpart.club;
    const person = c.counterpart.person;
    Alert.alert(title, undefined, [
      { text: m.common.cancel, style: 'cancel' },
      { text: c.muted ? m.messages.unmute : m.messages.mute, onPress: () => mute.mutate(c.muted) },
      ...(club ? [{ text: m.messages.viewProfile, onPress: () => router.push({ pathname: '/clubs/[clubId]', params: { clubId: club.id } }) }] : []),
      ...(person ? [{ text: m.messages.viewProfile, onPress: () => router.push({ pathname: '/person/[userId]', params: { userId: person.id } }) }] : []),
    ]);
  };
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
      <Stack.Screen options={{
        title,
        ...(c && !c.asClubId ? {
          headerTitle: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Avatar name={title} url={c.counterpart.person?.avatar?.url} size={32} />
              <Text weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</Text>
              {c.counterpart.club?.verified ? <VerifiedMark /> : null}
            </View>
          ),
          headerRight: () => <SocialAction icon="more" label={m.messages.actions} onPress={openThreadActions} />,
        } : {}),
      }} />
      {messages.isPending ? (
        <ActivityIndicator style={{ marginTop: 120 }} accessibilityLabel={m.common.loading} />
      ) : (
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => (r.kind === 'message' ? r.message.id : r.draft.clientMessageId)}
          contentContainerStyle={{ padding: 20, gap: 14 }}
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
                  <Pressable accessibilityRole="button" onPress={() => (setDrafts((all) => all.map((x) => (x.clientMessageId === item.draft.clientMessageId ? { ...x, failed: false } : x))), send.mutate(item.draft))} style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' }}>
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
            style={[styles.input, { color: colors.ink, borderColor: colors.lineStrong, writingDirection: rtl ? 'rtl' : 'ltr' }]}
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
  explorerRow: { minHeight: 76, paddingHorizontal: 8, borderWidth: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 0 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '80%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 9 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
