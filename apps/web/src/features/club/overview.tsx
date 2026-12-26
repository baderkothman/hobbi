'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useFormat } from '@/components/kit';
import { Stat } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** C03: the last 30 days at a glance (G-04 interim: totals from `analytics.getClubOverview`), linking to C22. */
export function ClubOverview({ clubId }: { clubId: string }) {
  const { m, locale } = useI18n();
  const fmt = useFormat();
  const [range] = useState(() => ({ from: day(-29), to: day(0) }));
  const params = { path: { clubId }, query: range };
  const overview = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/analytics/overview', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/analytics/overview', { params })) });
  const pct = (r: number | null | undefined) => (r == null ? '–' : `${Math.round(r * 100)}%`);
  if (!overview.data) return null;
  const o = overview.data;
  return (
    <section className="flex flex-col gap-2" data-testid="club-overview">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">{m.clubHome.last30}</h2>
        <Link href={`/${locale}/club/${clubId}/analytics`} className="text-sm font-medium underline-offset-4 hover:underline">
          {m.clubGrow.analyticsTitle}
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={m.clubGrow.requested} value={fmt.number(o.bookings.requested)} testId="overview-requested" />
        <Stat label={m.clubGrow.fillRate} value={pct(o.sessions.fillRate)} />
        <Stat label={m.clubGrow.participants} value={fmt.number(o.participants.unique)} />
        <Stat label={m.clubGrow.followers} value={fmt.number(o.followers.total)} testId="overview-followers" />
      </div>
    </section>
  );
}
