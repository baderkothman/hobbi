import { Suspense } from 'react';
import { AppGate } from '@/components/shell/app-gate';
import { PageSkeleton } from '@/components/states';

/**
 * Every signed-in page. Authenticated data loads in the browser (FD-02). Suspense lets routes with
 * dynamic segments (`/club/[clubId]`, `/bookings/[bookingId]`) stream the gate once the URL is known.
 */
export default function AppLayout({ children }: LayoutProps<'/[lang]'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AppGate>{children}</AppGate>
    </Suspense>
  );
}
