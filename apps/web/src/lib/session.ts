'use client';

import { unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useSessionState } from '@/components/providers';
import { api } from './api';
import { useI18n } from './i18n-context';

/** Signs out of this browser: ends the cookie session, clears every cached query, returns to sign-in. */
export function useSignOut() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { markSignedOut } = useSessionState();
  const { locale } = useI18n();
  return useMutation({
    mutationFn: () => unwrap(api().POST('/v1/auth/logout', { body: {} })),
    onSettled: () => {
      markSignedOut();
      queryClient.clear();
      router.replace(`/${locale}/sign-in?reason=logout`);
    },
  });
}

/** Where each account type lands after sign-in. Phase 4 replaces Settings with each role's home screen. */
export function homePath(locale: string): string {
  return `/${locale}/settings`;
}

/** Keeps a `next` redirect inside this app (no open redirects). */
export function safeNext(next: string | null, locale: string): string {
  if (next && next.startsWith(`/${locale}/`) && !next.startsWith('//')) return next;
  return homePath(locale);
}
