import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { QueryState } from '@/components/kit';
import { Button, Notice, Screen, TextField } from '@/components/ui';
import { useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { pickFile, uploadPicked } from '@/lib/upload';

type Club = components['schemas']['ClubView'];

/** C05 on native: name, description, contacts, website, logo and cover. Empty fields are cleared. */
export default function ClubProfile() {
  const clubId = useMyClub().club?.id ?? '';
  const params = { path: { clubId } };
  const club = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}', params), queryFn: () => unwrap(api.GET('/v1/clubs/{clubId}', { params })), enabled: !!clubId });
  return <Screen>{clubId ? <QueryState query={club}>{(c) => <Form key={c.id} club={c} />}</QueryState> : null}</Screen>;
}

function Form({ club }: { club: Club }) {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const params = { path: { clubId: club.id } };
  const [form, setForm] = useState({ name: club.name, description: club.description ?? '', contactEmail: club.contactEmail ?? '', contactPhone: club.contactPhone ?? '', website: club.website ?? '' });
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  const [uploading, setUploading] = useState(false);
  const onSaved = async (c: Club) => {
    queryClient.setQueryData(apiKey('/v1/clubs/{clubId}', params), c);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/clubs') });
  };
  const save = useMutation({
    mutationFn: () => {
      const orNull = (v: string) => (v.trim() ? v.trim() : null);
      return unwrap(
        api.PATCH('/v1/clubs/{clubId}', {
          params,
          body: { name: form.name.trim(), description: orNull(form.description), contactEmail: orNull(form.contactEmail), contactPhone: orNull(form.contactPhone.replace(/[\s()-]/g, '')), website: orNull(form.website) },
        }),
      );
    },
    onSuccess: async (c) => {
      await onSaved(c);
      Alert.alert(m.clubManage.saved);
    },
  });
  async function image(purpose: 'club_logo' | 'club_cover') {
    const picked = await pickFile('photo', purpose);
    if (!picked) return;
    setUploading(true);
    try {
      const media = await uploadPicked(picked, purpose, club.id);
      await onSaved(await unwrap(api.PATCH('/v1/clubs/{clubId}', { params, body: purpose === 'club_logo' ? { logoMediaId: media.id } : { coverMediaId: media.id } })));
    } catch (e) {
      Alert.alert(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }
  return (
    <>
      {save.error ? <Notice tone="danger" text={errorMessage(save.error)} /> : null}
      <TextField label={m.clubManage.name} value={form.name} onChangeText={set('name')} maxLength={80} testID="club-profile-name" />
      <TextField label={m.clubManage.description} value={form.description} onChangeText={set('description')} maxLength={2000} multiline submitBehavior="blurAndSubmit" returnKeyType="done" style={{ minHeight: 100, textAlignVertical: 'top', paddingTop: 12 }} testID="club-profile-description" />
      <TextField label={m.clubManage.contactEmail} value={form.contactEmail} onChangeText={set('contactEmail')} keyboardType="email-address" autoCapitalize="none" ltr testID="club-profile-email" />
      <TextField label={m.clubManage.contactPhone} value={form.contactPhone} onChangeText={set('contactPhone')} keyboardType="phone-pad" ltr testID="club-profile-phone" />
      <TextField label={m.clubManage.website} value={form.website} onChangeText={set('website')} keyboardType="url" autoCapitalize="none" ltr testID="club-profile-website" />
      <Button title={m.clubManage.save} loading={save.isPending} disabled={form.name.trim().length < 2} onPress={() => save.mutate()} testID="club-profile-save" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button variant="secondary" title={m.clubManage.logo} loading={uploading} onPress={() => void image('club_logo')} style={{ flex: 1 }} />
        <Button variant="secondary" title={m.clubManage.cover} loading={uploading} onPress={() => void image('club_cover')} style={{ flex: 1 }} />
      </View>
      <Notice text={m.clubManage.imageInReview} />
    </>
  );
}
