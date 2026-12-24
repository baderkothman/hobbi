import { Suspense } from 'react';
import { PublicGate } from '@/components/shell/public-gate';
import { PageSkeleton } from '@/components/states';

/** Pages anyone may open: discovery and activity pages. Suspense as in the (app) layout. */
export default function PublicLayout({ children }: LayoutProps<'/[lang]'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PublicGate>{children}</PublicGate>
    </Suspense>
  );
}
