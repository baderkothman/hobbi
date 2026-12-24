'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { PageSkeleton } from '@/components/states';
import { useI18n } from '@/lib/i18n-context';
import { homePath } from '@/lib/session';

/** Sends a signed-in account to its home screen (Settings until each role's home ships in Phase 4). */
export default function HomeRedirect() {
  const router = useRouter();
  const { locale } = useI18n();
  useEffect(() => router.replace(homePath(locale)), [router, locale]);
  return <PageSkeleton />;
}
