'use client';

import { useParams, useRouter } from 'next/navigation';
import { Page } from '@/components/kit';
import { ReportCase } from '@/features/admin/report-case';
import { useI18n } from '@/lib/i18n-context';

/** AD12 on its own page; on wide screens the queue shows the same case beside the list. */
export default function AdminReport() {
  const { reportId } = useParams<{ reportId: string }>();
  const { locale } = useI18n();
  const router = useRouter();
  return (
    <Page>
      <ReportCase reportId={reportId} onDone={() => router.push(`/${locale}/admin/reports`)} />
    </Page>
  );
}
