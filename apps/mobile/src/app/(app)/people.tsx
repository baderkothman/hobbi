import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Notice, Screen, Text } from '@/components/ui';
import { PersonRow, SocialAction, SocialIcon } from '@/features/social';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

/** E15 on native: people by name or username, from 2 characters (blocked people never appear, BR-SAF-1). */
export default function People() {
  const { m, f, errorMessage, rtl } = useI18n();
  const { colors } = useTheme();
  const fmt = useFormat();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  const people = useInfiniteQuery({
    queryKey: apiKey('/v1/users', { query: { q } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/users', { params: { query: { q, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: q.length >= 2,
  });
  const list = flattenPages(people.data?.pages);
  return (
    <Screen contentStyle={{ paddingHorizontal: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingStart: 12, paddingEnd: 4, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, borderRadius: 12 }}>
        <SocialIcon name="search" color={colors.muted} />
        <TextInput
          accessibilityLabel={m.explore.searchPeople}
          placeholder={m.explore.searchPeople}
          placeholderTextColor={colors.muted}
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{ flex: 1, minHeight: 48, fontSize: 16, color: colors.ink, writingDirection: rtl ? 'rtl' : 'ltr' }}
          testID="people-search"
        />
        {text ? <SocialAction icon="close" label={m.explore.clearPeopleSearch} onPress={() => { setText(''); setQ(''); }} /> : null}
      </View>
      {q.length < 2 ? (
        <Text size="s" tone="muted">
          {m.explore.peopleHint}
        </Text>
      ) : people.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : people.isError ? (
        <Notice tone="danger" text={errorMessage(people.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.explore.peopleEmpty} />
      ) : (
        <View>
          {!people.hasNextPage ? <Text size="s" tone="muted">{f(m.explore.peopleResultCount, { n: fmt.number(list.length) })}</Text> : null}
          {list.map((p) => <PersonRow key={p.id} person={p} testID="person-result" />)}
        </View>
      )}
      <LoadMore query={people} />
    </Screen>
  );
}
