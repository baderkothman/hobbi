'use client';

import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLinkIcon, FileTextIcon, LockIcon, ShieldCheckIcon } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmButton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/** AD08: short-lived document links, every view audit-logged (BR-ADM-4). Reject sits apart from Approve. */
export default function AdminVerificationReview() {
  const { requestId } = useParams<{ requestId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = { path: { requestId } };
  const request = useQuery({
    queryKey: apiKey('/v1/admin/verification-requests/{requestId}', params),
    queryFn: () => unwrap(api().GET('/v1/admin/verification-requests/{requestId}', { params })),
  });
  const done = async (message: string) => {
    toast.success(message);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/verification-requests') });
    router.push(`/${locale}/admin/verification`);
  };
  const approve = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/admin/verification-requests/{requestId}/approve', { params })),
    onSuccess: () => done(m.adminVerification.approved),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reject = useMutation({
    mutationFn: (reason: string) => unwrap(api().POST('/v1/admin/verification-requests/{requestId}/reject', { params, body: { reason } })),
    onSuccess: () => done(m.adminVerification.rejected),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const requestInfo = useMutation({
    mutationFn: (note: string) => unwrap(api().POST('/v1/admin/verification-requests/{requestId}/request-info', { params, body: { note } })),
    onSuccess: () => done(m.adminVerification.infoRequested),
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Page>
      <QueryView query={request}>
        {(r) => {
          const open = r.status === 'submitted';
          return (
            <>
              <PageHeader title={<bdi>{r.club.name}</bdi>} lead={f(m.adminVerification.submitted, { time: fmt.date(r.submittedAt) })} backHref={`/${locale}/admin/verification`} actions={<StatusBadge domain="verificationRequest" status={r.status} />} />
              <Alert>
                <LockIcon aria-hidden />
                <AlertDescription>{m.adminVerification.lead}</AlertDescription>
              </Alert>
              {r.notes ? (
                <p className="rounded-[var(--hb-radius-m)] bg-muted p-3 text-sm" dir="auto">
                  {r.notes}
                </p>
              ) : null}
              {r.responseNote ? (
                <p className="rounded-[var(--hb-radius-m)] bg-muted p-3 text-sm" dir="auto">
                  {r.responseNote}
                </p>
              ) : null}
              <Card>
                <CardHeader>
                  <CardTitle>{m.verification.documents}</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="flex flex-col gap-2">
                    {r.documents.map((d) => (
                      <li key={d.mediaId} className="flex items-center gap-3 rounded-[var(--hb-radius-m)] border border-border p-3">
                        <FileTextIcon className="size-5 text-muted-foreground" aria-hidden />
                        <span className="flex-1">{m.verification.types[d.type]}</span>
                        {d.url ? (
                          <a href={d.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent-text">
                            {m.adminVerification.viewDocument}
                            <ExternalLinkIcon className="size-4" aria-hidden />
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
              {open ? (
                <div className="glass glass-chrome sticky bottom-3 flex flex-wrap items-center gap-3 rounded-[var(--hb-radius-l)] p-3">
                  <Button onClick={() => approve.mutate()} disabled={approve.isPending} data-testid="verification-approve">
                    <ShieldCheckIcon data-icon="inline-start" aria-hidden />
                    {m.adminVerification.approve}
                  </Button>
                  <ConfirmButton
                    variant="default"
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="secondary">{m.adminVerification.requestInfo}</Button>
                      </AlertDialogTrigger>
                    }
                    title={m.adminVerification.requestInfo}
                    body={m.adminVerification.infoNote}
                    confirmLabel={m.adminVerification.requestInfo}
                    reasonLabel={m.adminVerification.infoNote}
                    reasonRequired
                    onConfirm={(note) => requestInfo.mutate(note)}
                  />
                  <span className="flex-1" />
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive">{m.adminVerification.reject}</Button>
                      </AlertDialogTrigger>
                    }
                    title={m.adminVerification.rejectTitle}
                    body={m.adminVerification.rejectBody}
                    confirmLabel={m.adminVerification.reject}
                    reasonLabel={m.adminVerification.reason}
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
