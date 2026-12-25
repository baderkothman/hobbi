'use client';

import { DownloadIcon } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Page, PageHeader } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { DateRange, useDateRange } from '@/features/club/date-range';
import { apiBaseUrl } from '@/lib/env';
import { useI18n } from '@/lib/i18n-context';

type Kind = 'bookings' | 'participants' | 'followers';

/**
 * C23: CSV exports. The API is on its own host with a cookie session (FD-02), so the file is fetched
 * with credentials and saved from a blob rather than opened as a link. Errors keep the API's problem
 * code (a missing permission, a range over 366 days).
 */
export default function Exports() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, catalog, errorMessage } = useI18n();
  const [range, setRange] = useDateRange();
  const [busy, setBusy] = useState<Kind | null>(null);
  const labels: Record<Kind, string> = { bookings: m.clubGrow.exportBookings, participants: m.clubGrow.exportParticipants, followers: m.clubGrow.exportFollowers };

  async function download(kind: Kind) {
    setBusy(kind);
    try {
      const qs = kind === 'followers' ? '' : `?from=${range.from}&to=${range.to}`;
      const res = await fetch(`${apiBaseUrl()}/v1/clubs/${clubId}/exports/${kind}.csv${qs}`, { credentials: 'include' });
      if (!res.ok) {
        const problem = (await res.json().catch(() => null)) as { code?: keyof typeof catalog.errors } | null;
        toast.error(problem?.code && catalog.errors[problem.code] ? catalog.errors[problem.code] : errorMessage(new Error(String(res.status))));
        return;
      }
      const name = /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `${kind}.csv`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(m.clubGrow.downloaded);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page>
      <PageHeader title={m.clubGrow.exportsTitle} lead={m.clubGrow.exportsLead} />
      <DateRange value={range} onChange={setRange} />
      <p className="text-sm text-muted-foreground">{m.clubGrow.exportRange}</p>
      <ul className="flex flex-col gap-2">
        {(['bookings', 'participants', 'followers'] as const).map((kind) => (
          <li key={kind} className="flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4">
            <span className="flex-1 font-medium">{labels[kind]}</span>
            <Button variant="secondary" disabled={busy !== null} onClick={() => void download(kind)} data-testid={`export-${kind}`}>
              <DownloadIcon data-icon="inline-start" aria-hidden />
              {m.clubGrow.download}
            </Button>
          </li>
        ))}
      </ul>
    </Page>
  );
}
