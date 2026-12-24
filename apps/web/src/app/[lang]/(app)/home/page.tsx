'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { CLUB_STORAGE } from '@/components/shell/shells';
import { ErrorState, PageSkeleton } from '@/components/states';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

function rememberedClub(): string | null {
  try {
    return localStorage.getItem(CLUB_STORAGE);
  } catch {
    return null;
  }
}

/**
 * Each account type's home: explorers discover, admins start at the verification queue, and club
 * accounts open their remembered (or first) club, or create one.
 */
export default function HomeRedirect() {
  const router = useRouter();
  const { locale } = useI18n();
  const me = useMe();
  const type = me.data?.accountType;
  const clubs = useQuery({ queryKey: apiKey('/v1/me/clubs'), queryFn: () => unwrap(api().GET('/v1/me/clubs')), enabled: type === 'club' });

  useEffect(() => {
    if (type === 'explorer') router.replace(`/${locale}/discover`);
    else if (type === 'admin') router.replace(`/${locale}/admin/verification`);
    else if (type === 'club' && clubs.data) {
      const list = clubs.data.data;
      const remembered = rememberedClub();
      const club = list.find((c) => c.id === remembered) ?? list[0];
      router.replace(club ? `/${locale}/club/${club.id}` : `/${locale}/club/new`);
    }
  }, [type, clubs.data, router, locale]);

  if (clubs.isError) return <ErrorState error={clubs.error} onRetry={() => void clubs.refetch()} />;
  return <PageSkeleton />;
}
