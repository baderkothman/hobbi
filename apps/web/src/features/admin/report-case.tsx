'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, PageHeader, QueryView, useFormat } from '@/components/kit';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Report = components['schemas']['AdminReportView'];

function contentHref(locale: string, r: Report): string | null {
  if (r.targetType === 'post') return `/${locale}/posts/${r.targetId}`;
  if (r.targetType === 'user') return `/${locale}/people/${r.targetId}`;
  if (r.targetType === 'club') return `/${locale}/clubs/${r.targetId}`;
  if (r.targetType === 'activity') return `/${locale}/activities/${r.targetId}`;
  return null;
}

/**
 * AD12: the report, the target as it is now, and the decision. Used on its own page and beside the
 * queue on wide screens (UI-UX plan P4.1). Dismiss takes an optional note;
 * removing needs a reason sent to the affected party. For a person or a club, "remove" suspends
 * them (BR-ACC-7, BR-CLB-9); for content, the author can be suspended too. Only an admin sees the
 * reporter (BR-SAF-4).
 */
export function ReportCase({ reportId, onDone, embedded = false }: { reportId: string; onDone: () => void; embedded?: boolean }) {
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { reportId } };
  const report = useQuery({ queryKey: apiKey('/v1/admin/reports/{reportId}', params), queryFn: () => unwrap(api().GET('/v1/admin/reports/{reportId}', { params })) });
  const done = async (message: string) => {
    toast.success(message);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/reports') });
    onDone();
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const dismiss = useMutation({
    mutationFn: (note: string) => unwrap(api().POST('/v1/admin/reports/{reportId}/dismiss', { params, body: note ? { note } : {} })),
    onSuccess: () => done(m.safety.dismissed),
    onError,
  });
  const remove = useMutation({
    mutationFn: (input: { reason: string; suspendAuthor: boolean }) => unwrap(api().POST('/v1/admin/reports/{reportId}/remove-content', { params, body: input })),
    onSuccess: (_, input) => done(input.suspendAuthor || isAccount(report.data) ? m.safety.suspended : m.safety.removed),
    onError,
  });
  const [reason, setReason] = useState('');
  const [suspendAuthor, setSuspendAuthor] = useState(false);
  const id = useId();

  return (
    <div className="flex flex-col gap-4" data-testid="admin-report-case">
      <QueryView query={report}>
        {(r) => {
          const open = r.status === 'open' || r.status === 'escalated';
          const account = isAccount(r);
          const href = r.target.exists ? contentHref(locale, r) : null;
          return (
            <>
              <PageHeader
                title={f(m.safety.reportedTarget, { target: m.safety.targets[r.targetType] })}
                lead={`${m.safety.reasons[r.reason]} · ${f(m.safety.reportedAt, { time: fmt.date(r.createdAt) })} · ${f(m.adminCase.waiting, { age: reportAge(r.createdAt, locale) })}`}
                backHref={embedded ? undefined : `/${locale}/admin/reports`}
                level={embedded ? 2 : 1}
                actions={<span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold">{m.safety.statuses[r.status]}</span>}
              />
              {r.details ? (
                <p className="whitespace-pre-line" dir="auto">
                  {r.details}
                </p>
              ) : null}
              <p className="text-sm text-muted-foreground" data-testid="admin-report-reporter">
                {f(m.safety.reporter, { name: r.reporter.displayName })}
              </p>
              <section className="flex flex-col gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="admin-report-target">
                {r.target.exists ? (
                  <>
                    {r.target.label ? <bdi className="font-semibold">{r.target.label}</bdi> : null}
                    {r.target.body ? (
                      <p className="whitespace-pre-line" dir="auto">
                        {r.target.body}
                      </p>
                    ) : null}
                    {r.target.status ? <span className="text-sm text-muted-foreground">{f(m.safety.targetStatus, { status: r.target.status })}</span> : null}
                    {href ? (
                      <Link href={href} className="self-start text-sm font-medium underline-offset-4 hover:underline">
                        {m.safety.viewContent}
                      </Link>
                    ) : null}
                  </>
                ) : (
                  <p className="text-muted-foreground">{m.safety.targetGone}</p>
                )}
              </section>
              {r.otherOpenReports > 0 ? <p className="text-sm">{f(m.safety.otherReports, { n: fmt.number(r.otherOpenReports) })}</p> : null}
              {r.resolutionNote ? (
                <Alert>
                  <AlertDescription>{f(m.safety.resolution, { note: r.resolutionNote })}</AlertDescription>
                </Alert>
              ) : null}
              {open ? (
                <div className="glass glass-chrome sticky bottom-3 flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] p-3">
                  <ConfirmButton
                    variant="default"
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="secondary" data-testid="admin-report-dismiss">
                          {m.safety.dismiss}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.safety.dismissTitle}
                    body={m.safety.dismissBody}
                    confirmLabel={m.safety.dismiss}
                    reasonLabel={m.safety.noteOptional}
                    pending={dismiss.isPending}
                    onConfirm={(note) => (note.length > 0 && note.length < 3 ? toast.error(m.safety.note) : dismiss.mutate(note))}
                  />
                  <span className="flex-1" />
                  <AlertDialog
                    onOpenChange={(next) => {
                      if (!next) {
                        setReason('');
                        setSuspendAuthor(false);
                      }
                    }}
                  >
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" disabled={!r.target.exists} data-testid="admin-report-remove">
                        {account ? m.safety.suspend : m.safety.remove}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="glass glass-thick">
                      <AlertDialogHeader>
                        <AlertDialogTitle>{account ? f(m.safety.suspendTitle, { target: m.safety.targets[r.targetType] }) : m.safety.removeTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{account ? m.safety.suspendBody : m.safety.removeBody}</AlertDialogDescription>
                      </AlertDialogHeader>
                      <Field>
                        <FieldLabel htmlFor={`${id}-reason`}>{m.safety.reason}</FieldLabel>
                        <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} data-testid="admin-report-reason" />
                      </Field>
                      {account ? null : (
                        <label className="flex min-h-11 items-center gap-3">
                          <Checkbox checked={suspendAuthor} onCheckedChange={(v) => setSuspendAuthor(v === true)} data-testid="admin-report-suspend-author" />
                          {m.safety.suspendAuthor}
                        </label>
                      )}
                      <AlertDialogFooter>
                        <AlertDialogCancel>{m.common.cancel}</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-coral-soft text-coral-ink hover:bg-coral-soft"
                          disabled={remove.isPending || reason.trim().length < 3}
                          onClick={() => remove.mutate({ reason: reason.trim(), suspendAuthor: !account && suspendAuthor })}
                          data-testid="admin-report-remove-confirm"
                        >
                          {account ? m.safety.suspend : m.safety.remove}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              ) : null}
            </>
          );
        }}
      </QueryView>
    </div>
  );
}

function isAccount(r: Report | undefined): boolean {
  return r?.targetType === 'user' || r?.targetType === 'club';
}

/** How long a report has waited, in the largest whole unit ("3 hours", "2 days"). */
export function reportAge(createdAt: string, locale: string): string {
  const hours = Math.max(0, (Date.now() - Date.parse(createdAt)) / 3_600_000);
  const [value, unit] = hours < 1 ? [Math.round(hours * 60), 'minute'] : hours < 48 ? [Math.floor(hours), 'hour'] : [Math.floor(hours / 24), 'day'];
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
}

/** Older than two days: the queue highlights it. */
export function isOverdue(createdAt: string): boolean {
  return Date.now() - Date.parse(createdAt) > 48 * 3_600_000;
}
