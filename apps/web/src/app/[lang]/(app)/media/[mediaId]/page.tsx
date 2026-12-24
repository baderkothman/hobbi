'use client';

import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, Page, PageHeader } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

/**
 * E29: an upload's status for its owner. Rejected media can be appealed once (BR-MED-6) or
 * deleted; the appeal's status shows until it is decided, and that decision is final.
 */
export default function MediaStatus() {
  const { mediaId } = useParams<{ mediaId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = { path: { mediaId } };
  const media = useQuery({ queryKey: apiKey('/v1/media/{mediaId}', params), queryFn: () => unwrap(api().GET('/v1/media/{mediaId}', { params })) });
  const [statement, setStatement] = useState('');
  const appeal = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/media/{mediaId}/appeals', { params, body: { statement: statement.trim() } })),
    onSuccess: async () => {
      setStatement('');
      toast.success(m.mediaStatus.appealSent);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/media/{mediaId}', params) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api().DELETE('/v1/media/{mediaId}', { params })),
    onSuccess: () => {
      toast.success(m.mediaStatus.deleted);
      router.push(`/${locale}/notifications`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (media.isPending)
    return (
      <Page>
        <ListSkeleton rows={2} />
      </Page>
    );
  if (media.isError)
    return (
      <Page>
        {media.error instanceof ApiError && media.error.failure.kind === 'not_found' ? <EmptyBlock title={m.mediaStatus.gone} /> : <ErrorState error={media.error} onRetry={() => void media.refetch()} />}
      </Page>
    );
  const x = media.data;
  const label = m.mediaStatus.statuses[x.status as keyof typeof m.mediaStatus.statuses] ?? x.status;
  const body =
    x.status === 'pending_moderation'
      ? m.mediaStatus.pendingBody
      : x.status === 'approved'
        ? m.mediaStatus.approvedBody
        : x.status === 'rejected'
          ? m.mediaStatus.rejectedBody
          : x.status === 'failed'
            ? f(m.mediaStatus.failedBody, { reason: x.failureReason ?? '' })
            : null;
  return (
    <Page>
      <PageHeader title={m.mediaStatus.title} lead={m.moderation.purposes[x.purpose]} actions={<span className="rounded-full bg-muted px-3 py-1 text-sm font-semibold" data-testid="media-status">{label}</span>} />
      {x.url && x.kind === 'image' ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URL, owner only
        <img src={x.url} alt="" className="max-h-80 w-full rounded-[var(--hb-radius-l)] bg-muted object-contain" />
      ) : null}
      {body ? <p>{body}</p> : null}
      {x.status === 'rejected' && !x.appealStatus ? (
        <section className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="appeal-form">
          <h2 className="text-lg font-semibold">{m.mediaStatus.appealTitle}</h2>
          <Field>
            <FieldLabel htmlFor="appeal-statement">{m.mediaStatus.appealLabel}</FieldLabel>
            <Textarea id="appeal-statement" value={statement} maxLength={1000} onChange={(e) => setStatement(e.target.value)} dir="auto" />
          </Field>
          <Button className="self-start" disabled={statement.trim().length < 3 || appeal.isPending} onClick={() => appeal.mutate()} data-testid="appeal-send">
            {m.mediaStatus.appealSend}
          </Button>
        </section>
      ) : null}
      {x.appealStatus === 'open' || x.appealStatus === 'escalated' ? (
        <Alert data-testid="appeal-open">
          <AlertDescription>{m.mediaStatus.appealOpen}</AlertDescription>
        </Alert>
      ) : x.appealStatus === 'rejected' ? (
        <Alert>
          <AlertDescription>{m.mediaStatus.appealRejected}</AlertDescription>
        </Alert>
      ) : null}
      {x.status === 'rejected' || x.status === 'failed' ? (
        <ConfirmButton
          trigger={
            <AlertDialogTrigger asChild>
              <Button variant="ghost" className="self-start text-destructive">
                {m.mediaStatus.delete}
              </Button>
            </AlertDialogTrigger>
          }
          title={m.mediaStatus.deleteTitle}
          body={m.mediaStatus.deleteBody}
          confirmLabel={m.mediaStatus.delete}
          onConfirm={() => remove.mutate()}
        />
      ) : null}
    </Page>
  );
}
