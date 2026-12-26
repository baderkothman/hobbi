'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useQuery } from '@tanstack/react-query';
import { MegaphoneIcon } from 'lucide-react';
import { useFormat } from '@/components/kit';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * E08: the club's announcements for this session (G-10 interim: there's no list endpoint, so they come
 * from the person's latest 100 notifications whose `data.sessionId` matches).
 */
export function SessionAnnouncements({ sessionId }: { sessionId: string }) {
  const { m } = useI18n();
  const fmt = useFormat();
  const notes = useQuery({ queryKey: apiKey('/v1/notifications', { query: { limit: 100 } }), queryFn: () => unwrap(api().GET('/v1/notifications', { params: { query: { limit: 100 } } })) });
  const list = (notes.data?.data ?? []).filter((n) => n.type === 'announcement' && n.data?.sessionId === sessionId);
  if (list.length === 0) return null;
  return (
    <section aria-labelledby="announcements" className="flex flex-col gap-2" data-testid="session-announcements">
      <h2 id="announcements" className="text-lg font-semibold">
        {m.booking.announcements}
      </h2>
      <ul className="flex flex-col gap-2">
        {list.map((n) => (
          <li key={n.id} className="flex gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-3" data-testid="session-announcement">
            <MegaphoneIcon className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
            <div className="flex flex-col gap-0.5">
              <p className="whitespace-pre-line" dir="auto">
                {n.body}
              </p>
              <span className="text-xs text-muted-foreground">{fmt.date(n.createdAt)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
