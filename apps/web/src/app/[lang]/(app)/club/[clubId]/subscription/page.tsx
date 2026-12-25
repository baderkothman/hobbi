'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** C25: the owner's read-only view of the subscription, which the Hobbi team records until billing exists (Q-07). */
export default function Subscription() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f } = useI18n();
  const fmt = useFormat();
  const params = { path: { clubId } };
  const sub = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/subscription', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/subscription', { params })) });
  return (
    <Page>
      <PageHeader title={m.clubManage.subscriptionTitle} lead={m.clubManage.subscriptionLead} />
      <QueryView query={sub}>
        {(s) => (
          <section className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="club-subscription">
            <div className="flex items-center gap-2">
              <StatusBadge domain="subscription" status={s.status} />
            </div>
            {s.currentPeriodEnd ? <p>{f(m.clubManage.periodEnd, { time: fmt.date(s.currentPeriodEnd, { dateStyle: 'long' }) })}</p> : null}
            {s.cancelAtPeriodEnd ? <p>{m.clubManage.cancelsAtEnd}</p> : null}
            <p className="text-sm text-muted-foreground">{f(m.clubManage.updatedAt, { time: fmt.date(s.updatedAt) })}</p>
            <p className="text-sm">{m.clubManage.contactSupport}</p>
          </section>
        )}
      </QueryView>
    </Page>
  );
}
