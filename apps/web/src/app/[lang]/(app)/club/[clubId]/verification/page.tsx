'use client';

import { apiKey, unwrap, type components, type MediaView } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileTextIcon, XIcon } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { MediaUpload, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useVerification } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
type DocType = S['VerificationDocumentType'];
type Doc = { mediaId: string; type: DocType; name: string };
const DOC_TYPES: DocType[] = ['business_registration', 'identity', 'proof_of_address', 'other'];

/** C04 (owner only): private documents (BR-CLB-6), one open request at a time, answer info requests. */
export default function VerificationPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, errorMessage } = useI18n();
  const f = useFormat();
  const queryClient = useQueryClient();
  const status = useVerification(clubId);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docType, setDocType] = useState<DocType>('business_registration');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const invalidate = () => Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/verification', { path: { clubId } }) }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/dashboard', { path: { clubId } }) })]);

  const body = () => ({ documents: docs.map(({ mediaId, type }) => ({ mediaId, type })) });
  const submit = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/clubs/{clubId}/verification-requests', { params: { path: { clubId } }, body: { ...body(), notes: notes.trim() || undefined } })),
    onSuccess: async () => {
      setDocs([]);
      setNotes('');
      toast.success(m.verification.submitted);
      await invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const respond = useMutation({
    mutationFn: (requestId: string) =>
      unwrap(api().POST('/v1/verification-requests/{requestId}/responses', { params: { path: { requestId } }, body: { note: notes.trim(), ...(docs.length ? body() : {}) } })),
    onSuccess: async () => {
      setDocs([]);
      setNotes('');
      toast.success(m.verification.responded);
      await invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const uploader = (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="doc-type">{m.verification.docType}</FieldLabel>
        <Select value={docType} onValueChange={(v) => setDocType(v as DocType)}>
          <SelectTrigger id="doc-type" className="h-11 w-full sm:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {DOC_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {m.verification.types[t]}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <MediaUpload
        purpose="verification_document"
        clubId={clubId}
        label={m.verification.addDocument}
        testId="verification-upload"
        onUploaded={(media: MediaView) => setDocs((d) => [...d, { mediaId: media.id, type: docType, name: `${m.verification.types[docType]} (${media.contentType})` }])}
      />
      {docs.length ? (
        <ul className="flex flex-col gap-2" aria-label={m.verification.documents}>
          {docs.map((d) => (
            <li key={d.mediaId} className="flex items-center gap-2 rounded-[var(--hb-radius-m)] border border-border px-3 py-2 text-sm">
              <FileTextIcon className="size-4 text-muted-foreground" aria-hidden />
              <span className="flex-1">{d.name}</span>
              <Button variant="ghost" size="icon-sm" aria-label={m.ui.remove} onClick={() => setDocs((all) => all.filter((x) => x.mediaId !== d.mediaId))}>
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );

  return (
    <Page>
      <PageHeader title={m.verification.title} lead={m.verification.lead} />
      <QueryView query={status}>
        {(v) => {
          const current = v.current;
          const canSubmit = v.status === 'unverified' || v.status === 'rejected';
          const needsInfo = current?.status === 'needs_info';
          return (
            <>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">{m.verification.status}</span>
                <StatusBadge domain="verification" status={v.status} />
              </div>
              {error ? (
                <Alert variant="destructive" role="alert">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}
              {needsInfo && current ? (
                <Card>
                  <CardHeader>
                    <CardTitle>{m.verification.infoRequested}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <Alert>
                      <AlertTitle>{m.verification.infoRequested}</AlertTitle>
                      <AlertDescription dir="auto">{current.infoRequestNote}</AlertDescription>
                    </Alert>
                    <Field>
                      <FieldLabel htmlFor="ver-response">{m.verification.responseNote}</FieldLabel>
                      <Textarea id="ver-response" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
                    </Field>
                    {uploader}
                    <Button disabled={!notes.trim() || respond.isPending} onClick={() => respond.mutate(current.id)}>
                      {m.verification.respond}
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
              {canSubmit ? (
                <Card>
                  <CardHeader>
                    <CardTitle>{m.verification.documents}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {uploader}
                    <Field>
                      <FieldLabel htmlFor="ver-notes">
                        {m.verification.notes} <span className="font-normal text-muted-foreground">({m.ui.optional})</span>
                      </FieldLabel>
                      <Textarea id="ver-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
                    </Field>
                    <Button
                      data-testid="verification-submit"
                      disabled={submit.isPending}
                      onClick={() => (docs.length ? submit.mutate() : setError(m.verification.needOneDoc))}
                    >
                      {m.verification.submit}
                    </Button>
                  </CardContent>
                </Card>
              ) : null}
              {[current, ...v.history].filter((r): r is S['VerificationRequestView'] => !!r).length ? (
                <section className="flex flex-col gap-2">
                  <h2 className="text-lg font-semibold">{m.verification.history}</h2>
                  {[current, ...v.history]
                    .filter((r): r is S['VerificationRequestView'] => !!r)
                    .filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i)
                    .map((r) => (
                      <div key={r.id} className="flex flex-col gap-1 rounded-[var(--hb-radius-m)] border border-border p-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span>{f.date(r.submittedAt)}</span>
                          <StatusBadge domain="verificationRequest" status={r.status} />
                        </div>
                        {r.decisionNote ? (
                          <p className="text-muted-foreground" dir="auto">
                            {m.verification.decision}: {r.decisionNote}
                          </p>
                        ) : null}
                      </div>
                    ))}
                </section>
              ) : null}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}
