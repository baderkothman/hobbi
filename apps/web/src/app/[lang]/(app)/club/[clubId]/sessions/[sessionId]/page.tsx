'use client';

import { apiKey, flattenPages, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScanLineIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button, buttonVariants } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { cn } from 'cn';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useParticipants } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Attendance = components['schemas']['AttendanceStatus'];

/** C11: approved participants, attendance (present, absent, excused), check-in by ticket code and announcements (BR-ATT-3). */
export default function RosterPage() {
  const { clubId, sessionId } = useParams<{ clubId: string; sessionId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const participants = useParticipants(sessionId);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const key = apiKey('/v1/sessions/{sessionId}/participants', { path: { sessionId } });

  const record = useMutation({
    mutationFn: ({ bookingId, status }: { bookingId: string; status: Attendance }) =>
      unwrap(api().PUT('/v1/bookings/{bookingId}/attendance', { params: { path: { bookingId } }, body: { status } })),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const checkIn = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/sessions/{sessionId}/check-ins', { params: { path: { sessionId } }, body: { ticketCode: code.trim() } })),
    onSuccess: async (r) => {
      setCode('');
      toast.success(f(r.alreadyCheckedIn ? m.roster.alreadyCheckedIn : m.roster.checkedIn, { name: r.explorer.displayName }));
      await queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (code.trim()) checkIn.mutate();
  }

  const announce = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/sessions/{sessionId}/announcements', { params: { path: { sessionId } }, body: { message: message.trim() } })),
    onSuccess: () => {
      setMessage('');
      toast.success(m.roster.announced);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const list = flattenPages(participants.data?.pages);
  const present = list.filter((p) => p.attendance?.status === 'present').length;
  const tally = { present, absent: 0, excused: 0, none: 0 };
  for (const p of list) if (p.attendance?.status !== 'present') tally[p.attendance?.status ?? 'none'] += 1;
  const [search, setSearch] = useState('');
  const needle = search.trim().toLocaleLowerCase();
  const shown = needle ? list.filter((p) => p.explorer.displayName.toLocaleLowerCase().includes(needle)) : list;

  return (
    <Page>
      <PageHeader
        title={m.roster.title}
        backHref={`/${locale}/club/${clubId}/activities`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={`/${locale}/club/${clubId}/bookings?status=all&session=${sessionId}`} className={buttonVariants({ variant: 'secondary' })} data-testid="roster-requests">
              {m.roster.requests}
            </Link>
            <Link href={`/${locale}/club/${clubId}/sessions/${sessionId}/waitlist`} className={buttonVariants({ variant: 'secondary' })} data-testid="roster-waitlist">
              {m.roster.waitlist}
            </Link>
          </div>
        }
      />
      <form onSubmit={submit} className="surface flex gap-2 rounded-[var(--hb-radius-l)] p-2">
        <label htmlFor="ticket-code" className="sr-only">
          {m.roster.checkin}
        </label>
        <Input id="ticket-code" dir="ltr" className="h-11 flex-1 font-mono" placeholder={m.roster.checkin} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <Button type="submit" disabled={!code.trim() || checkIn.isPending} data-testid="checkin-submit">
          <ScanLineIcon data-icon="inline-start" aria-hidden />
          {m.roster.checkinButton}
        </Button>
      </form>
      {/* The attendance tally (FD-16): four counts in words, not colour alone. */}
      <div data-testid="checkin-count">
        <span className="sr-only" aria-live="polite">
          {f(m.roster.count, { n: fmt.number(present), total: `${fmt.number(list.length)}${participants.hasNextPage ? '+' : ''}` })}
        </span>
        <dl className="grid grid-cols-2 overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-surface sm:grid-cols-4">
          {(
            [
              [m.roster.present, tally.present, 'text-accent-text'],
              [m.roster.absent, tally.absent, ''],
              [m.roster.excused, tally.excused, ''],
              [m.roster.notMarked, tally.none, 'text-muted-foreground'],
            ] as const
          ).map(([label, n, tone], i) => (
            <div key={label} className={cn('flex flex-col gap-0.5 p-4', i > 0 && 'border-s border-border', i === 2 && 'max-sm:border-s-0 max-sm:border-t', i === 3 && 'max-sm:border-t')}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className={cn('font-heading text-2xl font-bold tabular-nums', tone)}>{fmt.number(n)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{m.roster.participants}</h2>
        <div className="w-full sm:w-64">
          <label htmlFor="roster-search" className="sr-only">
            {m.roster.findName}
          </label>
          <Input id="roster-search" type="search" placeholder={m.roster.findName} value={search} onChange={(e) => setSearch(e.target.value)} className="h-10" data-testid="roster-search" />
        </div>
      </div>
      {participants.isPending ? (
        <ListSkeleton />
      ) : participants.isError ? (
        <ErrorState error={participants.error} onRetry={() => void participants.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.roster.empty} />
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground">{m.roster.noMatch}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-[var(--hb-radius-l)] border border-border bg-card">
          {shown.map((p) => (
            <li key={p.bookingId} className="flex flex-wrap items-center gap-3 p-3" data-testid="participant">
              <bdi className="min-w-0 flex-1 font-medium">{p.explorer.displayName}</bdi>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={record.isPending && record.variables?.bookingId === p.bookingId ? record.variables.status : (p.attendance?.status ?? '')}
                onValueChange={(v) => v && record.mutate({ bookingId: p.bookingId, status: v as Attendance })}
                aria-label={p.explorer.displayName}
              >
                {(['present', 'absent', 'excused'] as const).map((s) => (
                  <ToggleGroupItem key={s} value={s} className="min-h-10 px-3">
                    {m.roster[s]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={participants} />
      <section aria-labelledby="announce" className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4">
        <h2 id="announce" className="text-lg font-semibold">
          {m.roster.announce}
        </h2>
        <p className="text-sm">{m.roster.announceLead}</p>
        <label htmlFor="announce-message" className="text-sm font-medium">
          {m.roster.announceMessage}
        </label>
        <Textarea id="announce-message" value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} dir="auto" />
        <Button className="self-start" disabled={!message.trim() || announce.isPending} onClick={() => announce.mutate()} data-testid="announce-send">
          {m.roster.announceSend}
        </Button>
      </section>
    </Page>
  );
}
