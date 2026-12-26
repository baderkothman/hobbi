import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { QueryState } from '@/components/kit';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { Avatar } from '@/features/social';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';
import { pickFile, uploadPicked } from '@/lib/upload';

type Me = components['schemas']['MeResponse'];

/**
 * E23 on native: name, username, bio, phone, city and the avatar. Empty optional fields are cleared
 * (`null`); a new avatar shows publicly once approved (BR-MED-3). No map location picker yet.
 */
export default function EditProfile() {
  const me = useMe();
  return (
    <Screen>
      <QueryState query={me}>{(u) => <ProfileForm key={u.id} me={u} />}</QueryState>
    </Screen>
  );
}

function ProfileForm({ me }: { me: Me }) {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ displayName: me.displayName, username: me.username ?? '', bio: me.bio ?? '', phone: me.phone ?? '', city: me.city ?? '' });
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  const [uploading, setUploading] = useState(false);
  const onSaved = async (u: Me) => {
    queryClient.setQueryData(apiKey('/v1/me'), u);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}') });
  };
  const save = useMutation({
    mutationFn: () => {
      const orNull = (v: string) => (v.trim() ? v.trim() : null);
      return unwrap(
        api.PATCH('/v1/me', {
          body: {
            displayName: form.displayName.trim(),
            username: orNull(form.username.replace(/^@/, '')),
            bio: orNull(form.bio),
            phone: orNull(form.phone.replace(/[\s()-]/g, '')),
            city: orNull(form.city),
          },
        }),
      );
    },
    onSuccess: async (u) => {
      await onSaved(u);
      router.back();
    },
  });
  const avatar = useMutation({
    mutationFn: (avatarMediaId: string | null) => unwrap(api.PATCH('/v1/me', { body: { avatarMediaId } })),
    onSuccess: onSaved,
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  async function choosePhoto() {
    const picked = await pickFile('photo', 'avatar');
    if (!picked) return;
    setUploading(true);
    try {
      const media = await uploadPicked(picked, 'avatar');
      avatar.mutate(media.id);
    } catch (e) {
      Alert.alert(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }
  return (
    <>
      <Text tone="muted">{m.explore.editLead}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Avatar name={form.displayName || '?'} url={me.avatar?.url} size={72} />
        <View style={{ flex: 1, gap: 8 }}>
          <Button variant="secondary" title={m.explore.changeAvatar} loading={uploading || avatar.isPending} onPress={() => void choosePhoto()} testID="avatar-pick" />
          {me.avatar ? <Button variant="ghost" title={m.explore.removeAvatar} onPress={() => avatar.mutate(null)} testID="avatar-remove" /> : null}
        </View>
      </View>
      {me.avatar?.status === 'pending_moderation' ? (
        <View testID="avatar-in-review">
          <Notice text={m.explore.avatarInReview} />
        </View>
      ) : null}
      {save.error ? <Notice tone="danger" text={errorMessage(save.error)} /> : null}
      <TextField label={m.explore.displayName} value={form.displayName} onChangeText={set('displayName')} maxLength={60} testID="profile-name" />
      <TextField label={m.explore.username} value={form.username} onChangeText={set('username')} maxLength={30} autoCapitalize="none" autoCorrect={false} ltr testID="profile-username" />
      <TextField label={m.explore.bio} value={form.bio} onChangeText={set('bio')} maxLength={500} multiline submitBehavior="blurAndSubmit" returnKeyType="done" style={{ minHeight: 100, textAlignVertical: 'top', paddingTop: 12 }} testID="profile-bio" />
      <TextField label={m.explore.phone} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="+36301234567" ltr testID="profile-phone" />
      <TextField label={m.explore.city} value={form.city} onChangeText={set('city')} maxLength={100} testID="profile-city" />
      <Button title={m.explore.save} loading={save.isPending} disabled={!form.displayName.trim()} onPress={() => save.mutate()} testID="profile-save" />
    </>
  );
}
