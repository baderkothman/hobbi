'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Section } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * AD10: a short-lived preview, the owner's appeal when there is one, and the decision. Reject needs
 * a reason (shown to the owner); escalate needs a note. Rejecting an appeal is final (BR-MED-6).
 */
export default function ModerationCase() {
  const { caseId } = useParams<{ caseId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = { path: { caseId } };
  const item = useQuery({ queryKey: apiKey('/v1/admin/moderation-cases/{caseId}', params), queryFn: () => unwrap(api().GET('/v1/admin/moderation-cases/{caseId}', { params })) });
  const done = async (message: string) => {
    toast.success(message);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/moderation-cases') });
    router.push(`/${locale}/admin/moderation`);
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const approve = useMutation({ mutationFn: () => unwrap(api().POST('/v1/admin/moderation-cases/{caseId}/approve', { params })), onSuccess: () => done(m.moderation.approved), onError });
  const reject = useMutation({ mutationFn: (reason: string) => unwrap(api().POST('/v1/admin/moderation-cases/{caseId}/reject', { params, body: { reason } })), onSuccess: () => done(m.moderation.rejected), onError });
  const escalate = useMutation({ mutationFn: (note: string) => unwrap(api().POST('/v1/admin/moderation-cases/{caseId}/escalate', { params, body: { note } })), onSuccess: () => done(m.moderation.escalated), onError });

  return (
    <Page wide>
      <QueryView query={item}>
        {(c) => {
          const decidable = c.status === 'open' || c.status === 'escalated';
          const events = [
            { at: c.createdAt, label: m.moderation.uploadedEvent, body: null },
            c.escalatedAt ? { at: c.escalatedAt, label: m.moderation.escalatedEvent, body: null } : null,
            c.decidedAt ? { at: c.decidedAt, label: `${m.moderation.decidedEvent} · ${m.moderation.statuses[c.status]}`, body: c.decisionReason } : null,
          ].filter((e) => e !== null);
          return (
            <>
              <PageHeader
                title={`${m.moderation.purposes[c.media.purpose]} · ${m.moderation.kinds[c.kind]}`}
                lead={f(m.moderation.submitted, { time: fmt.date(c.createdAt) })}
                backHref={`/${locale}/admin/moderation?kind=${c.kind}`}
                actions={<StatusBadge domain="moderation" status={c.status} />}
              />
              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                <section className="overflow-hidden rounded-[var(--hb-radius-l)] border border-border bg-card">
                  <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm text-muted-foreground" dir="ltr">
                    <FileIcon className="size-4" aria-hidden />
                    <span className="truncate">{c.media.contentType}</span>
                    {c.media.width && c.media.height ? <span>· {c.media.width} × {c.media.height}</span> : null}
                  </div>
                  <div className="grid min-h-72 place-items-center bg-muted/50 p-6">
                    {c.media.url && c.media.kind === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived review link
                      <img src={c.media.url} alt="" className="max-h-[60vh] w-auto max-w-full rounded-[var(--hb-radius-m)] border border-border object-contain" data-testid="moderation-preview" />
                    ) : c.media.url && c.media.kind === 'video' ? (
                      <video src={c.media.url} controls className="max-h-[60vh] w-full rounded-[var(--hb-radius-m)]" />
                    ) : (
                      <p className="text-muted-foreground">{m.moderation.noPreview}</p>
                    )}
                  </div>
                </section>
                <div className="flex flex-col gap-4">
                  <Section title={m.moderation.details}>
                    <dl className="flex flex-col divide-y divide-border text-sm">
                      <div className="flex justify-between gap-3 py-2">
                        <dt className="text-muted-foreground">{m.moderation.columns.type}</dt>
                        <dd className="text-end font-medium">{m.moderation.purposes[c.media.purpose]}</dd>
                      </div>
                      <div className="flex justify-between gap-3 py-2">
                        <dt className="text-muted-foreground">{m.moderation.owner}</dt>
                        <dd>
                          <Link href={`/${locale}/admin/users/${c.media.ownerUserId}`} className="font-medium text-accent-text underline-offset-4 hover:underline">
                            {m.moderation.viewOwner}
                          </Link>
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3 py-2">
                        <dt className="text-muted-foreground">{m.moderation.columns.submitted}</dt>
                        <dd className="text-end">{fmt.date(c.createdAt)}</dd>
                      </div>
                    </dl>
                  </Section>
                  {c.appealStatement ? (
                    <Section title={m.moderation.appealStatement}>
                      <p className="text-sm" dir="auto">
                        {c.appealStatement}
                      </p>
                    </Section>
                  ) : null}
                  <Section title={m.moderation.history}>
                    <ol className="flex flex-col gap-4 border-s border-border ps-4 text-sm">
                      {events.map((e) => (
                        <li key={e.label} className="relative">
                          <span className="absolute -start-[1.3rem] top-1.5 size-2 rounded-full bg-primary" aria-hidden />
                          <div className="flex flex-wrap justify-between gap-x-3">
                            <span className="font-medium">{e.label}</span>
                            <span className="text-muted-foreground">{fmt.date(e.at)}</span>
                          </div>
                          {e.body ? (
                            <p className="text-muted-foreground" dir="auto">
                              {e.body}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </Section>
                </div>
              </div>
              {decidable ? (
                <div className="surface sticky bottom-3 flex flex-wrap items-center justify-end gap-3 rounded-[var(--hb-radius-l)] p-3">
                  {c.status === 'open' ? (
                    <ConfirmButton
                      variant="default"
                      trigger={
                        <AlertDialogTrigger asChild>
                          <Button variant="outline">{m.moderation.escalate}</Button>
                        </AlertDialogTrigger>
                      }
                      title={m.moderation.escalateTitle}
                      body={m.moderation.escalateBody}
                      confirmLabel={m.moderation.escalate}
                      reasonLabel={m.moderation.note}
                      reasonRequired
                      onConfirm={(note) => escalate.mutate(note)}
                    />
                  ) : null}
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive" data-testid="moderation-reject">
                          {m.moderation.reject}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.moderation.rejectTitle}
                    body={m.moderation.rejectBody}
                    confirmLabel={m.moderation.reject}
                    reasonLabel={m.moderation.reason}
                    reasonRequired
                    onConfirm={(reason) => reject.mutate(reason)}
                  />
                  <Button onClick={() => approve.mutate()} disabled={approve.isPending} data-testid="moderation-approve">
                    {m.moderation.approve}
                  </Button>
                </div>
              ) : null}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}
