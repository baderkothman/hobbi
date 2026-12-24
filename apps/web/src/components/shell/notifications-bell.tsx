'use client';

import { useQuery } from '@tanstack/react-query';
import { BellIcon } from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n-context';
import { unreadKey, type UnreadCounts } from '@/lib/realtime';

/** Opens E20. The count comes from the realtime `unread.counts` event (no polling). */
export function NotificationsBell() {
  const { m, f, locale } = useI18n();
  const unread = useQuery<UnreadCounts | null>({ queryKey: unreadKey, queryFn: () => null, enabled: false, initialData: null }).data?.notifications ?? 0;
  const label = unread > 0 ? `${m.notifications.open}, ${f(m.notifications.unread, { n: String(unread) })}` : m.notifications.open;
  return (
    <Link href={`/${locale}/notifications`} aria-label={label} className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'relative rounded-full' })} data-testid="notifications-bell">
      <BellIcon aria-hidden />
      {unread > 0 ? (
        <span className="absolute -end-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-bold leading-5 text-primary-foreground" aria-hidden data-testid="notifications-count">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Link>
  );
}
