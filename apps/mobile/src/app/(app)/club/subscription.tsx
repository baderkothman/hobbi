import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { QueryState } from '@/components/kit';
import { Card, Screen, StatusBadge, Text } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** C25 on native: the subscription, read-only (Q-07). */
export default function ClubSubscription() {
  const { m, f } = useI18n();
  const fmt = useFormat();
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const sub = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/subscription', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}/subscription', { params })), enabled: !!clubId });
  return (
    <Screen>
      <Text tone="muted">{m.clubManage.subscriptionLead}</Text>
      <QueryState query={sub}>
        {(s) => (
          <Card testID="club-subscription">
            <StatusBadge domain="subscription" status={s.status} />
            {s.currentPeriodEnd ? <Text>{f(m.clubManage.periodEnd, { time: fmt.date(s.currentPeriodEnd, { dateStyle: 'long' }) })}</Text> : null}
            {s.cancelAtPeriodEnd ? <Text>{m.clubManage.cancelsAtEnd}</Text> : null}
          </Card>
        )}
      </QueryState>
    </Screen>
  );
}
