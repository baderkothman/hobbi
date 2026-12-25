'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, LoadMore, Page, PageHeader, useFormat } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Report = components['schemas']['ClubReportView'];
const STATUSES = ['open', 'escalated', 'dismissed', 'actioned'] as const;
const HIDEABLE = new Set<Report['targetType']>(['post', 'comment', 'story']);

/**
 * C16: reports about the club community's posts and comments (Q-40), oldest first. Staff with
 * `community.moderate` hide the content, dismiss the report or escalate it to the admins; an
 * escalated report stays visible, read-only. The reporter is never part of this view (BR-SAF-4).
 */
export default function ClubReports() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const status = STATUSES.find((s) => s === search.get('status')) ?? 'open';
  const params = { path: { clubId } };
  const reports = useInfiniteQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/reports', { ...params, query: { status } }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/clubs/{clubId}/reports', { params: { ...params, query: { status, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/reports') });
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const resolve = useMutation({
    mutationFn: ({ reportId, action, note }: { reportId: string; action: 'hide' | 'dismiss'; note: string }) =>
      unwrap(api().POST('/v1/reports/{reportId}/resolve', { params: { path: { reportId } }, body: { action, ...(note ? { note } : {}) } })),
    onSuccess: async () => {
      toast.success(m.safety.handled);
      await refresh();
    },
    onError,
  });
  const escalate = useMutation({
    mutationFn: ({ reportId, note }: { reportId: string; note: string }) => unwrap(api().POST('/v1/reports/{reportId}/escalate', { params: { path: { reportId } }, body: note ? { note } : {} })),
    onSuccess: async () => {
      toast.success(m.safety.statuses.escalated);
      await refresh();
    },
    onError,
  });
  const list = flattenPages(reports.data?.pages);
  // A note is optional, but when given it must be at least 3 characters (the API's rule).
  const noteOk = (note: string) => note.length === 0 || note.length >= 3;

  return (
    <Page>
      <PageHeader title={m.safety.clubReportsTitle} lead={m.safety.clubReportsLead} />
      <Tabs value={status} onValueChange={(v) => router.replace(`${pathname}?status=${v}`)}>
        <TabsList>
          {STATUSES.map((s) => (
            <TabsTrigger key={s} value={s} className="min-h-10 px-4">
              {m.safety.statuses[s]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {reports.isPending ? (
        <ListSkeleton />
      ) : reports.isError ? (
        <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
      ) : list.length === 0 ? (
        <EmptyBlock title={m.safety.clubReportsEmpty} body={m.safety.clubReportsEmptyBody} />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="club-report">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{f(m.safety.reportedTarget, { target: m.safety.targets[r.targetType] })}</span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.safety.reasons[r.reason]}</span>
                <span className="ms-auto text-sm text-muted-foreground">{f(m.safety.reportedAt, { time: fmt.date(r.createdAt) })}</span>
              </div>
              {r.details ? (
                <p className="whitespace-pre-line" dir="auto" data-testid="club-report-details">
                  {r.details}
                </p>
              ) : null}
              {r.resolutionNote ? <p className="text-sm text-muted-foreground">{f(m.safety.resolution, { note: r.resolutionNote })}</p> : null}
              {r.targetType === 'post' ? (
                <Link href={`/${locale}/posts/${r.targetId}`} className="self-start text-sm font-medium underline-offset-4 hover:underline" data-testid="club-report-content">
                  {m.safety.viewContent}
                </Link>
              ) : null}
              {r.status === 'escalated' ? <p className="text-sm text-muted-foreground">{m.safety.escalatedReadOnly}</p> : null}
              {r.status === 'open' ? (
                <div className="flex flex-wrap gap-2">
                  {HIDEABLE.has(r.targetType) ? (
                    <ConfirmButton
                      trigger={
                        <AlertDialogTrigger asChild>
                          <Button variant="destructive" data-testid="club-report-hide">
                            {m.safety.hide}
                          </Button>
                        </AlertDialogTrigger>
                      }
                      title={m.safety.hideTitle}
                      body={m.safety.hideBody}
                      confirmLabel={m.safety.hide}
                      reasonLabel={m.safety.noteOptional}
                      pending={resolve.isPending}
                      onConfirm={(note) => (noteOk(note) ? resolve.mutate({ reportId: r.id, action: 'hide', note }) : toast.error(m.safety.note))}
                    />
                  ) : null}
                  <ConfirmButton
                    variant="default"
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="secondary" data-testid="club-report-dismiss">
                          {m.safety.dismiss}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.safety.dismissTitle}
                    body={m.safety.dismissBody}
                    confirmLabel={m.safety.dismiss}
                    reasonLabel={m.safety.noteOptional}
                    pending={resolve.isPending}
                    onConfirm={(note) => (noteOk(note) ? resolve.mutate({ reportId: r.id, action: 'dismiss', note }) : toast.error(m.safety.note))}
                  />
                  <ConfirmButton
                    variant="default"
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" data-testid="club-report-escalate">
                          {m.safety.escalate}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.safety.escalateTitle}
                    body={m.safety.escalateBody}
                    confirmLabel={m.safety.escalate}
                    reasonLabel={m.safety.noteOptional}
                    pending={escalate.isPending}
                    onConfirm={(note) => (noteOk(note) ? escalate.mutate({ reportId: r.id, note }) : toast.error(m.safety.note))}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <LoadMore query={reports} />
    </Page>
  );
}
