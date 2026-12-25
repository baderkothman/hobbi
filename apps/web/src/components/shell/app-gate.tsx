'use client';

import { ApiError } from '@hobbi/api-client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useSessionState } from '@/components/providers';
import { ErrorState, PageSkeleton } from '@/components/states';
import { useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { RealtimeProvider } from '@/lib/realtime';
import { AdminShell, ClubShell, ExplorerShell } from './shells';

/**
 * Loads the account and picks the role shell (NAVIGATION §1). This guard is for the experience only:
 * the API enforces every permission. Signed-out visitors go to sign-in with a `next` link; accounts
 * awaiting deletion go to their restricted page.
 */
export function AppGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const { locale } = useI18n();
  const { markSignedIn, expired } = useSessionState();

  const unauthenticated = me.error instanceof ApiError && me.error.failure.kind === 'unauthenticated';
  const pendingDeletion =
    me.data?.status === 'pending_deletion' || (me.error instanceof ApiError && me.error.code === 'ACCOUNT_PENDING_DELETION');

  useEffect(() => {
    if (me.data && me.data.status !== 'pending_deletion') markSignedIn();
  }, [me.data, markSignedIn]);

  useEffect(() => {
    // Keep the query (an invitation link's token, A07) so sign-in returns to the same link.
    if (unauthenticated && !expired) router.replace(`/${locale}/sign-in?next=${encodeURIComponent(pathname + window.location.search)}`);
    else if (pendingDeletion) router.replace(`/${locale}/account/pending-deletion`);
  }, [unauthenticated, expired, pendingDeletion, router, locale, pathname]);

  if (me.isPending || (unauthenticated && !expired) || pendingDeletion) return <PageSkeleton />;
  if (me.isError && !me.data) {
    return (
      <main id="main" className="mx-auto flex min-h-dvh max-w-md items-center p-6">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </main>
    );
  }
  const account = me.data;
  const Shell = account.accountType === 'admin' ? AdminShell : account.accountType === 'club' ? ClubShell : ExplorerShell;
  return (
    <RealtimeProvider>
      <Shell me={account}>{children}</Shell>
    </RealtimeProvider>
  );
}
