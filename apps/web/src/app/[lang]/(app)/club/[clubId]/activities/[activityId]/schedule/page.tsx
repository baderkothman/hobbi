'use client';

import { ApiError, apiKey, flattenPages, unwrap } from '@hobbi/api-client';
import { deviceTimeZone, zonedToUtc } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardListIcon, PlusIcon, RepeatIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useActivity, useSeries, useSessions } from '@/features/club/hooks';
import { SeriesEdit, SessionEdit } from '@/features/club/session-edit';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

/** C09: one-off sessions and weekly series (add, edit, end), cancellations, publish and unpublish. */
export default function SchedulePage() {
  const { clubId, activityId } = useParams<{ clubId: string; activityId: string }>();
  const { m, locale, errorMessage } = useI18n();
  const f = useFormat();
  const queryClient = useQueryClient();
  const activity = useActivity(activityId);
  const [now] = useState(() => new Date().toISOString());
  const sessions = useSessions(activityId, { from: now });
  const series = useSeries(activityId);
  const [tz, setTz] = useState(deviceTimeZone);
  const [one, setOne] = useState({ start: '', end: '', capacity: '' });
  const [rep, setRep] = useState({ days: ['TU', 'TH'] as string[], time: '18:30', duration: '90', from: '', until: '' });
  const [publishError, setPublishError] = useState<ApiError | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/sessions') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}/series') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}', { path: { activityId } }) }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/activities') }),
    ]);
  const onError = (e: unknown) => toast.error(errorMessage(e));

  const addSession = useMutation({
    mutationFn: () =>
      unwrap(
        api().POST('/v1/activities/{activityId}/sessions', {
          params: { path: { activityId } },
          body: { startsAt: zonedToUtc(one.start, tz), endsAt: zonedToUtc(one.end, tz), timezone: tz, ...(one.capacity ? { capacity: Number(one.capacity) } : {}) },
        }),
      ),
    onSuccess: async () => {
      toast.success(m.schedule.sessionAdded);
      setOne({ start: '', end: '', capacity: '' });
      await refresh();
    },
    onError,
  });
  const addSeries = useMutation({
    mutationFn: () =>
      unwrap(
        api().POST('/v1/activities/{activityId}/series', {
          params: { path: { activityId } },
          body: {
            frequency: 'weekly',
            interval: 1,
            byWeekday: rep.days.map((d) => DAYS.indexOf(d as (typeof DAYS)[number]) + 1).sort((x, y) => x - y),
            startsOn: rep.from,
            ...(rep.until ? { endsOn: rep.until } : {}),
            timezone: tz,
            localStartTime: rep.time,
            durationMinutes: Number(rep.duration),
          },
        }),
      ),
    onSuccess: async () => {
      toast.success(m.schedule.seriesAdded);
      await refresh();
    },
    onError,
  });
  const endSeries = useMutation({
    mutationFn: (seriesId: string) => unwrap(api().POST('/v1/series/{seriesId}/end', { params: { path: { seriesId } } })),
    onSuccess: async () => {
      toast.success(m.schedule.seriesEnded);
      await refresh();
    },
    onError,
  });
  const cancelSession = useMutation({
    mutationFn: ({ sessionId, reason }: { sessionId: string; reason: string }) =>
      unwrap(api().POST('/v1/sessions/{sessionId}/cancel', { params: { path: { sessionId } }, body: { reason } })),
    onSuccess: async () => {
      toast.success(m.schedule.cancelled);
      await refresh();
    },
    onError,
  });
  const publish = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/activities/{activityId}/publish', { params: { path: { activityId } } })),
    onSuccess: async () => {
      setPublishError(null);
      toast.success(m.schedule.published);
      await refresh();
    },
    onError: (e) => (e instanceof ApiError ? setPublishError(e) : onError(e)),
  });
  const unpublish = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/activities/{activityId}/unpublish', { params: { path: { activityId } } })),
    onSuccess: async () => {
      toast.success(m.schedule.unpublished);
      await refresh();
    },
    onError,
  });

  const list = flattenPages(sessions.data?.pages).filter((s) => s.status === 'scheduled');

  return (
    <Page wide>
      <QueryView query={activity} skeleton={<ListSkeleton rows={2} />}>
        {(a) => (
          <>
            <PageHeader
              title={<bdi>{a.title}</bdi>}
              lead={m.schedule.title}
              backHref={`/${locale}/club/${clubId}/activities?status=${a.status}`}
              actions={
                <div className="flex items-center gap-2">
                  <StatusBadge domain="activity" status={a.status} />
                  {a.status === 'published' ? (
                    <Link href={`/${locale}/club/${clubId}/broadcast?activityId=${a.id}`} className={buttonVariants({ variant: 'ghost' })} data-testid="activity-broadcast">
                      {m.clubGrow.messageParticipants}
                    </Link>
                  ) : null}
                  {a.status === 'published' ? (
                    <ConfirmButton
                      trigger={
                        <AlertDialogTrigger asChild>
                          <Button variant="secondary">{m.schedule.unpublish}</Button>
                        </AlertDialogTrigger>
                      }
                      title={m.schedule.unpublishTitle}
                      body={m.schedule.unpublishBody}
                      confirmLabel={m.schedule.unpublish}
                      onConfirm={() => unpublish.mutate()}
                    />
                  ) : (
                    <Button onClick={() => publish.mutate()} disabled={publish.isPending || !!a.management?.unpublishedByAdmin} data-testid="activity-publish">
                      {m.schedule.publish}
                    </Button>
                  )}
                </div>
              }
            />
            {publishError ? (
              <Alert variant="destructive" role="alert" data-testid="publish-error">
                <AlertDescription>
                  {errorMessage(publishError)}{' '}
                  {publishError.code === 'CLUB_NOT_VERIFIED' ? (
                    <Link className="font-semibold underline" href={`/${locale}/club/${clubId}/verification`}>
                      {m.clubHome.stepVerify}
                    </Link>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}
          </>
        )}
      </QueryView>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section className="flex flex-col gap-3" aria-labelledby="sessions-heading">
          <h2 id="sessions-heading" className="text-lg font-semibold">
            {m.schedule.sessions}
          </h2>
          {sessions.isPending ? (
            <ListSkeleton />
          ) : list.length === 0 ? (
            <EmptyBlock title={m.schedule.noSessions} />
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-3" data-testid="club-session">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-semibold">
                      {f.sessionTime(s.startsAt, s.timezone)} – {f.sessionTime(s.endsAt, s.timezone, { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {m.schedule.held.replace('{taken}', f.number(s.capacity - (s.availableSeats ?? 0))).replace('{capacity}', f.number(s.capacity))}
                      {s.seriesId ? <RepeatIcon className="ms-2 inline size-3.5" aria-label={m.schedule.series} /> : null}
                    </span>
                  </div>
                  <SessionEdit session={s} onSaved={refresh} />
                  <Link href={`/${locale}/club/${clubId}/sessions/${s.id}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                    <ClipboardListIcon data-icon="inline-start" aria-hidden />
                    {m.schedule.roster}
                  </Link>
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm">
                          {m.schedule.cancelSession}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.schedule.cancelTitle}
                    body={m.schedule.cancelBody}
                    confirmLabel={m.schedule.cancelSession}
                    reasonLabel={m.schedule.cancelReason}
                    reasonRequired
                    onConfirm={(reason) => cancelSession.mutate({ sessionId: s.id, reason })}
                  />
                </li>
              ))}
            </ul>
          )}
          <LoadMore query={sessions} />
        </section>

        <aside className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="tz">{m.schedule.timezone}</FieldLabel>
            <Input id="tz" className="h-11" dir="ltr" value={tz} onChange={(e) => setTz(e.target.value)} />
            <FieldDescription>{m.schedule.tzHint}</FieldDescription>
          </Field>
          <Card>
            <CardHeader>
              <CardTitle>{m.schedule.addSession}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Field>
                <FieldLabel htmlFor="one-start">{m.schedule.startsAt}</FieldLabel>
                <Input id="one-start" type="datetime-local" className="h-11" value={one.start} onChange={(e) => setOne((o) => ({ ...o, start: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="one-end">{m.schedule.endsAt}</FieldLabel>
                <Input id="one-end" type="datetime-local" className="h-11" value={one.end} onChange={(e) => setOne((o) => ({ ...o, end: e.target.value }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="one-cap">
                  {m.schedule.capacity} <span className="font-normal text-muted-foreground">({m.ui.optional})</span>
                </FieldLabel>
                <Input id="one-cap" className="h-11" inputMode="numeric" dir="ltr" value={one.capacity} onChange={(e) => setOne((o) => ({ ...o, capacity: e.target.value }))} />
              </Field>
              <Button disabled={!one.start || !one.end || addSession.isPending} onClick={() => addSession.mutate()} data-testid="session-add">
                <PlusIcon data-icon="inline-start" aria-hidden />
                {m.schedule.addSession}
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{m.schedule.addSeries}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Field>
                <FieldLabel>{m.schedule.weekdays}</FieldLabel>
                <ToggleGroup type="multiple" variant="outline" value={rep.days} onValueChange={(days) => setRep((r) => ({ ...r, days }))} className="flex-wrap">
                  {DAYS.map((d) => (
                    <ToggleGroupItem key={d} value={d} className="min-h-10 px-3">
                      {m.schedule.days[d]}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="rep-time">{m.schedule.startTime}</FieldLabel>
                  <Input id="rep-time" type="time" className="h-11" value={rep.time} onChange={(e) => setRep((r) => ({ ...r, time: e.target.value }))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="rep-dur">{m.schedule.duration}</FieldLabel>
                  <Input id="rep-dur" className="h-11" inputMode="numeric" dir="ltr" value={rep.duration} onChange={(e) => setRep((r) => ({ ...r, duration: e.target.value }))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="rep-from">{m.schedule.startsOn}</FieldLabel>
                  <Input id="rep-from" type="date" className="h-11" value={rep.from} onChange={(e) => setRep((r) => ({ ...r, from: e.target.value }))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="rep-until">{m.schedule.endsOn}</FieldLabel>
                  <Input id="rep-until" type="date" className="h-11" value={rep.until} onChange={(e) => setRep((r) => ({ ...r, until: e.target.value }))} />
                </Field>
              </div>
              <Button variant="secondary" disabled={!rep.from || rep.days.length === 0 || addSeries.isPending} onClick={() => addSeries.mutate()}>
                <RepeatIcon data-icon="inline-start" aria-hidden />
                {m.schedule.addSeries}
              </Button>
              {(series.data?.data ?? [])
                .filter((s) => s.status === 'active')
                .map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 rounded-[var(--hb-radius-m)] border border-border p-2 text-sm">
                    <span>
                      {s.byWeekday.map((d) => m.schedule.days[DAYS[d - 1] ?? 'MO']).join(', ')} · {s.localStartTime}
                    </span>
                    <span className="flex gap-1">
                      <SeriesEdit series={s} onSaved={refresh} />
                      <Button variant="ghost" size="sm" onClick={() => endSeries.mutate(s.id)}>
                        {m.schedule.endSeries}
                      </Button>
                    </span>
                  </div>
                ))}
            </CardContent>
          </Card>
        </aside>
      </div>
    </Page>
  );
}
