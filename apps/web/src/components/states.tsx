'use client';

import { ApiError } from '@hobbi/api-client';
import { WifiOffIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/lib/i18n-context';

/** The brand arch, used as the empty-state illustration. */
export function ArchArt() {
  return (
    <svg viewBox="0 0 120 120" aria-hidden className="size-20">
      <rect width="120" height="120" rx="30" fill="var(--hb-teal-soft)" />
      <path
        d="M41 30V90M41 67a19.5 19.5 0 0 1 39 0V90"
        fill="none"
        stroke="var(--hb-accent-text)"
        strokeOpacity=".55"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="81.5" cy="31" r="8" fill="var(--hb-yellow)" />
    </svg>
  );
}

/** A localized error state with a retry and the request id behind "Details". */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { m, errorMessage } = useI18n();
  const requestId = error instanceof ApiError && 'problem' in error.failure ? error.failure.problem?.requestId : undefined;
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <WifiOffIcon />
        </EmptyMedia>
        <EmptyTitle>{m.states.errorTitle}</EmptyTitle>
        <EmptyDescription>{errorMessage(error)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {onRetry ? <Button onClick={onRetry}>{m.common.retry}</Button> : null}
        {requestId ? (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">{m.common.details}</summary>
            {m.common.requestId}: <span dir="ltr">{requestId}</span>
          </details>
        ) : null}
      </EmptyContent>
    </Empty>
  );
}

/** A full-page skeleton shaped like a shell page, so nothing shifts when content arrives. */
export function PageSkeleton() {
  const { m } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={m.common.loading} className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 md:p-8">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-28 w-full rounded-[var(--hb-radius-l)]" />
      <Skeleton className="h-28 w-full rounded-[var(--hb-radius-l)]" />
      <Skeleton className="h-28 w-full rounded-[var(--hb-radius-l)]" />
    </div>
  );
}

/** A chrome-glass banner while the browser is offline. */
export function OfflineBanner() {
  const { m } = useI18n();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="glass glass-chrome sticky top-0 z-[var(--hb-z-overlay)] flex items-center justify-center gap-2 px-4 py-2 text-sm">
      <WifiOffIcon className="size-4" aria-hidden />
      {m.session.offline}
    </div>
  );
}
