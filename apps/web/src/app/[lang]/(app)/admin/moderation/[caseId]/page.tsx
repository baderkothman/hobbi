'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
    <Page>
      <QueryView query={item}>
        {(c) => {
          const decidable = c.status === 'open' || c.status === 'escalated';
          return (
            <>
              <PageHeader
                title={`${m.moderation.purposes[c.media.purpose]} · ${m.moderation.kinds[c.kind]}`}
                lead={f(m.moderation.submitted, { time: fmt.date(c.createdAt) })}
                backHref={`/${locale}/admin/moderation?kind=${c.kind}`}
                actions={<span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold">{m.moderation.statuses[c.status]}</span>}
              />
              {c.media.url && c.media.kind === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived review link
                <img src={c.media.url} alt="" className="max-h-[60vh] w-full rounded-[var(--hb-radius-l)] bg-muted object-contain" data-testid="moderation-preview" />
              ) : c.media.url && c.media.kind === 'video' ? (
                <video src={c.media.url} controls className="max-h-[60vh] w-full rounded-[var(--hb-radius-l)] bg-muted" />
              ) : (
                <p className="text-muted-foreground">{m.moderation.noPreview}</p>
              )}
              {c.appealStatement ? (
                <Alert>
                  <AlertTitle>{m.moderation.appealStatement}</AlertTitle>
                  <AlertDescription dir="auto">{c.appealStatement}</AlertDescription>
                </Alert>
              ) : null}
              {c.decisionReason ? <p className="text-sm">{f(m.moderation.decision, { reason: c.decisionReason })}</p> : null}
              {decidable ? (
                <div className="glass glass-chrome sticky bottom-3 flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] p-3">
                  <Button onClick={() => approve.mutate()} disabled={approve.isPending} data-testid="moderation-approve">
                    {m.moderation.approve}
                  </Button>
                  {c.status === 'open' ? (
                    <ConfirmButton
                      variant="default"
                      trigger={
                        <AlertDialogTrigger asChild>
                          <Button variant="secondary">{m.moderation.escalate}</Button>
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
                  <span className="flex-1" />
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
                </div>
              ) : null}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}
