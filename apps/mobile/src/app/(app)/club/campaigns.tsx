import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable } from 'react-native';
import { Empty, LoadMore } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** C19 on native: the club's campaigns, newest first; each opens C20. */
export default function Campaigns() {
  const { m, catalog, errorMessage } = useI18n();
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const campaigns = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/campaigns', { ...params, query: {} }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET('/v1/clubs/{clubId}/campaigns', { params: { ...params, query: { cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
    enabled: !!clubId,
  });
  const list = flattenPages(campaigns.data?.pages);
  return (
    <Screen>
      <Button title={m.clubManage.newCampaign} onPress={() => router.push({ pathname: '/club/campaign/[campaignId]', params: { campaignId: 'new' } })} testID="campaign-new" />
      {campaigns.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : campaigns.isError ? (
        <Notice tone="danger" text={errorMessage(campaigns.error)} />
      ) : list.length === 0 ? (
        <Empty title={m.clubManage.campaignsEmpty} />
      ) : (
        list.map((c) => (
          <Pressable key={c.id} accessibilityRole="link" onPress={() => router.push({ pathname: '/club/campaign/[campaignId]', params: { campaignId: c.id } })} testID="campaign">
            <Card style={{ gap: 4 }}>
              <Text weight="semibold">{c.title}</Text>
              <StatusBadge domain="campaign" status={c.status} />
              <Text size="s" tone="muted">{`${catalog.campaignTypes[c.type]} · ${catalog.campaignAudiences[c.audience]}`}</Text>
            </Card>
          </Pressable>
        ))
      )}
      <LoadMore query={campaigns} />
    </Screen>
  );
}
