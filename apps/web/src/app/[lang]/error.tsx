'use client';

import { ErrorState } from '@/components/states';

/** X02: route-level error boundary with a localized message and retry. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto flex min-h-[60dvh] max-w-md items-center p-6">
      <ErrorState error={error} onRetry={reset} />
    </main>
  );
}
