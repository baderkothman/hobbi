'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** P01 is for visitors: a signed-in account goes to its own home (`/home` routes by role). */
export function SignedInHome() {
  const me = useMe();
  const router = useRouter();
  const { locale } = useI18n();
  useEffect(() => {
    if (me.data && me.data.status === 'active') router.replace(`/${locale}/home`);
  }, [me.data, router, locale]);
  return null;
}
