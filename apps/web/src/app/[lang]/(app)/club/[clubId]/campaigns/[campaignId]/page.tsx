'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Page, PageHeader, QueryView } from '@/components/kit';
import { CampaignEditor } from '@/features/club/campaign-editor';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** C20: one campaign; editable while a draft. */
export default function CampaignPage() {
  const { clubId, campaignId } = useParams<{ clubId: string; campaignId: string }>();
  const { m, locale } = useI18n();
  const params = { path: { campaignId } };
  const campaign = useQuery({ queryKey: apiKey('/v1/campaigns/{campaignId}', params), queryFn: () => unwrap(api().GET('/v1/campaigns/{campaignId}', { params })) });
  return (
    <Page>
      <PageHeader title={m.clubGrow.editCampaign} backHref={`/${locale}/club/${clubId}/campaigns`} />
      <QueryView query={campaign}>{(c) => <CampaignEditor key={`${c.id}-${c.status}`} clubId={clubId} campaign={c} />}</QueryView>
    </Page>
  );
}
