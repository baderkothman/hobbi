'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Wordmark } from '@/components/brand/logo';
import { useSessionState } from '@/components/providers';
import { OfflineBanner } from '@/components/states';
import { buttonVariants } from '@/components/ui/button';
import { useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { RealtimeProvider } from '@/lib/realtime';
import { AdminShell, ClubShell, ExplorerShell } from './shells';

/**
 * Pages anyone may see (discovery, activity and club pages). Signed-in people get their own shell;
 * visitors get a light header with sign-in. Never redirects, and a 401 here is not an expiry.
 */
export function PublicGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const { markSignedIn } = useSessionState();
  useEffect(() => {
    if (me.data && me.data.status === 'active') markSignedIn();
  }, [me.data, markSignedIn]);

  if (me.data && me.data.status === 'active') {
    const Shell = me.data.accountType === 'admin' ? AdminShell : me.data.accountType === 'club' ? ClubShell : ExplorerShell;
    return (
      <RealtimeProvider>
        <Shell me={me.data}>{children}</Shell>
      </RealtimeProvider>
    );
  }
  return <VisitorShell>{children}</VisitorShell>;
}

function VisitorShell({ children }: { children: ReactNode }) {
  const { m, locale } = useI18n();
  const pathname = usePathname();
  return (
    <div className="flex min-h-dvh flex-col">
      <OfflineBanner />
      <header className="sticky top-0 z-[var(--hb-z-nav)] border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-4 px-4 md:px-6">
          <Link href={`/${locale}/discover`} aria-label={m.common.appName} className="text-foreground">
            <Wordmark />
          </Link>
          <Link href={`/${locale}/sign-in?next=${encodeURIComponent(pathname)}`} className={buttonVariants({ size: 'sm', className: 'ms-auto' })} data-testid="visitor-sign-in">
            {m.common.signIn}
          </Link>
        </div>
      </header>
      <main id="main" className="flex-1 pb-8">
        {children}
      </main>
    </div>
  );
}
