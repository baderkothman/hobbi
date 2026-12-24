import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Chip, QueryState } from '@/components/kit';
import { Button, Card, Notice, Screen, StatusBadge, Text, TextField } from '@/components/ui';
import { useMyClub, useVerification } from '@/features/club';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { pickFile, uploadPicked, type PickSource } from '@/lib/upload';

type S = components['schemas'];
type DocType = S['VerificationDocumentType'];
type Doc = { mediaId: string; type: DocType; name: string };
const DOC_TYPES: DocType[] = ['business_registration', 'identity', 'proof_of_address', 'other'];

/**
 * C04 on native (owner): private documents (BR-CLB-6) from the photo library or as a PDF, submitted
 * for review; when Hobbi asks for more information, the note shows here with a response form.
 */
export default function Verification() {
  const { m, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id;
  const status = useVerification(clubId);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docType, setDocType] = useState<DocType>('business_registration');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/verification') }),
      queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/dashboard') }),
    ]);
  const body = () => ({ documents: docs.map(({ mediaId, type }) => ({ mediaId, type })) });
  const submit = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/clubs/{clubId}/verification-requests', { params: { path: { clubId: clubId! } }, body: { ...body(), notes: notes.trim() || undefined } })),
    onSuccess: async () => {
      setDocs([]);
      setNotes('');
      Alert.alert(m.verification.submitted);
      await invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const respond = useMutation({
    mutationFn: (requestId: string) =>
      unwrap(api.POST('/v1/verification-requests/{requestId}/responses', { params: { path: { requestId } }, body: { note: notes.trim(), ...(docs.length ? body() : {}) } })),
    onSuccess: async () => {
      setDocs([]);
      setNotes('');
      Alert.alert(m.verification.responded);
      await invalidate();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  async function add(source: PickSource) {
    setError(null);
    try {
      const picked = await pickFile(source, 'verification_document');
      if (!picked) return;
      setUploading(0);
      const media = await uploadPicked(picked, 'verification_document', clubId, setUploading);
      if (media.status === 'failed') throw new Error(m.ui.rejectedMedia);
      setDocs((d) => [...d, { mediaId: media.id, type: docType, name: `${m.verification.types[docType]} · ${picked.name}` }]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(null);
    }
  }

  const uploader = (
    <View style={{ gap: 10 }}>
      <Text weight="semibold" size="s">
        {m.verification.docType}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {DOC_TYPES.map((t) => (
          <Chip key={t} label={m.verification.types[t]} active={docType === t} onPress={() => setDocType(t)} />
        ))}
      </View>
      <Text size="s" tone="muted">
        {m.ui.privateDoc}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button variant="secondary" title={m.native.choosePhoto} disabled={uploading !== null} onPress={() => void add('photo')} style={{ flex: 1 }} testID="verification-add-photo" />
        <Button variant="secondary" title={m.native.choosePdf} disabled={uploading !== null} onPress={() => void add('document')} style={{ flex: 1 }} testID="verification-add-pdf" />
      </View>
      {uploading !== null ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <ActivityIndicator />
          <Text size="s">{`${m.ui.uploading} ${Math.round(uploading * 100)}%`}</Text>
        </View>
      ) : null}
      {docs.length ? (
        <View accessibilityLabel={m.verification.documents} style={{ gap: 6 }}>
          {docs.map((d) => (
            <View key={d.mediaId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} testID="verification-doc">
              <Text style={{ flex: 1 }} size="s">
                {d.name}
              </Text>
              <Button variant="ghost" title="✕" accessibilityLabel={m.ui.remove} onPress={() => setDocs((all) => all.filter((x) => x.mediaId !== d.mediaId))} style={{ paddingHorizontal: 12 }} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <Text tone="muted">{m.verification.lead}</Text>
      <QueryState query={status}>
        {(v) => {
          const current = v.current;
          const canSubmit = v.status === 'unverified' || v.status === 'rejected';
          const needsInfo = current?.status === 'needs_info';
          const history = [current, ...v.history].filter((r): r is S['VerificationRequestView'] => !!r).filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i);
          return (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text tone="muted">{m.verification.status}</Text>
                <View testID="verification-status">
                  <StatusBadge domain="verification" status={v.status} />
                </View>
              </View>
              {error ? <Notice tone="danger" text={error} /> : null}
              {needsInfo && current ? (
                <Card testID="verification-needs-info">
                  <Text weight="semibold" size="l">
                    {m.verification.infoRequested}
                  </Text>
                  {current.infoRequestNote ? <Notice text={current.infoRequestNote} /> : null}
                  <TextField label={m.verification.responseNote} value={notes} onChangeText={setNotes} maxLength={2000} multiline style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }} testID="verification-response" />
                  {uploader}
                  <Button title={m.verification.respond} disabled={!notes.trim()} loading={respond.isPending} onPress={() => respond.mutate(current.id)} testID="verification-respond" />
                </Card>
              ) : null}
              {canSubmit ? (
                <Card>
                  <Text weight="semibold" size="l">
                    {m.verification.documents}
                  </Text>
                  {uploader}
                  <TextField label={`${m.verification.notes} (${m.ui.optional})`} value={notes} onChangeText={setNotes} maxLength={2000} multiline style={{ minHeight: 80, textAlignVertical: 'top', paddingTop: 12 }} />
                  <Button
                    title={m.verification.submit}
                    loading={submit.isPending}
                    disabled={uploading !== null}
                    onPress={() => (docs.length ? submit.mutate() : setError(m.verification.needOneDoc))}
                    testID="verification-submit"
                  />
                </Card>
              ) : null}
              {history.length ? (
                <View style={{ gap: 8 }}>
                  <Text weight="semibold" size="l" accessibilityRole="header">
                    {m.verification.history}
                  </Text>
                  {history.map((r) => (
                    <Card key={r.id} style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                        <Text size="s">{fmt.date(r.submittedAt)}</Text>
                        <StatusBadge domain="verificationRequest" status={r.status} />
                      </View>
                      {r.decisionNote ? <Text size="s">{`${m.verification.decision}: ${r.decisionNote}`}</Text> : null}
                    </Card>
                  ))}
                </View>
              ) : null}
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}
