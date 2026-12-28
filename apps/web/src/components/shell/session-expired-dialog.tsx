'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useI18n } from '@/lib/i18n-context';

/**
 * A08: shown when a signed-in session gets a 401. The page underneath stays mounted, so unsaved
 * form input survives until the person signs in again (in another tab or after returning).
 */
export function SessionExpiredDialog({ open }: { open: boolean }) {
  const { m, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  return (
    <AlertDialog open={open}>
      <AlertDialogContent className="surface surface-raised">
        <AlertDialogHeader>
          <AlertDialogTitle>{m.session.expiredTitle}</AlertDialogTitle>
          <AlertDialogDescription>{m.session.expiredBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={() => router.push(`/${locale}/sign-in?reason=expired&next=${encodeURIComponent(pathname)}`)}>
            {m.common.signIn}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
