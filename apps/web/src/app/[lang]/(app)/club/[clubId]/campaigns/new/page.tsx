'use client';

import { useParams } from 'next/navigation';
import { Page, PageHeader } from '@/components/kit';
import { CampaignEditor } from '@/features/club/campaign-editor';
import { useI18n } from '@/lib/i18n-context';

/** C20, new: saved as a draft first; sending happens from the draft. */
export default function NewCampaign() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, locale } = useI18n();
  return (
    <Page>
      <PageHeader title={m.clubGrow.newCampaign} backHref={`/${locale}/club/${clubId}/campaigns`} />
      <CampaignEditor clubId={clubId} />
    </Page>
  );
}
