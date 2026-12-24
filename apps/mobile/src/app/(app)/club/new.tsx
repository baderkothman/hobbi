import { apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';

/** C01 on native: a name is enough to start; the rest can be added later on the web profile (C05). */
export default function NewClub() {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/clubs', { body: { name: name.trim() } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/clubs') });
      router.back();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Screen>
      <Text tone="muted">{m.clubNew.lead}</Text>
      {error ? <Notice tone="danger" text={error} /> : null}
      <TextField label={m.clubNew.name} value={name} onChangeText={setName} maxLength={80} error={error && !name.trim() ? m.ui.required : undefined} testID="club-name" />
      <Button title={m.clubNew.submit} loading={create.isPending} disabled={!name.trim()} onPress={() => create.mutate()} testID="club-register-submit" />
    </Screen>
  );
}
