'use client';

import { MessagesSquareIcon } from 'lucide-react';
import { cn } from 'cn';
import { useI18n } from '@/lib/i18n-context';
import { Inbox } from './inbox';
import { Thread } from './thread';

/**
 * E18/E19 and C18 (Stitch): on wide screens the inbox and the open thread sit side by side in one
 * card that fills the viewport below the top bar; on phones each route shows one of them.
 */
export function MessagesSplit({ base, asClubId, conversationId }: { base: string; asClubId?: string; conversationId?: string }) {
  const { m } = useI18n();
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col px-4 py-6 md:px-6 md:py-8 lg:h-[calc(100dvh-4rem)] lg:py-6">
      <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[320px_minmax(0,1fr)] lg:overflow-hidden lg:rounded-[var(--hb-radius-xl)] lg:border lg:border-border lg:bg-card">
        <div className={cn('lg:min-h-0 lg:border-e lg:border-border', conversationId && 'max-lg:hidden')}>
          <Inbox asClubId={asClubId} hrefFor={(id) => `${base}/${id}`} activeId={conversationId} />
        </div>
        {conversationId ? (
          <Thread key={conversationId} conversationId={conversationId} backHref={base} />
        ) : (
          <div className="hidden place-items-center p-8 text-center text-muted-foreground lg:grid">
            <span className="flex flex-col items-center gap-2">
              <MessagesSquareIcon className="size-8" aria-hidden />
              {m.messages.pick}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
