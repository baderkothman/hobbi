import { apiKey, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { Chip } from '@/components/kit';
import { Button, Screen, Text } from '@/components/ui';
import { useCategories } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';

const MAX = 20;

/** A06 on native: interests, up to 20 categories (BR-ACC-10), replaced as a set. Opened from Profile. */
export default function Interests() {
  const { m, f, locale, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const me = useMe();
  const categories = useCategories();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(me.data?.interests.map((c) => c.id) ?? []);
  const save = useMutation({
    mutationFn: () => unwrap(api.PUT('/v1/me/interests', { body: { categoryIds: [...selected] } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me') });
      router.back();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });
  const toggle = (id: string) => {
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else if (s.size < MAX) s.add(id);
    else return Alert.alert(m.explore.tooMany);
    setPicked(s);
  };
  return (
    <Screen>
      <Text tone="muted">{m.explore.interestsLead}</Text>
      {categories.isPending || me.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(categories.data?.data ?? []).map((c) => (
            <Chip key={c.id} label={categoryName(locale, c.slug, c.name)} active={selected.has(c.id)} onPress={() => toggle(c.id)} testID={`interest-${c.slug}`} />
          ))}
        </View>
      )}
      <Text size="s" tone="muted" accessibilityLiveRegion="polite">
        {f(m.explore.selected, { n: String(selected.size) })}
      </Text>
      <Button title={m.explore.saveInterests} loading={save.isPending} onPress={() => save.mutate()} testID="interests-save" />
    </Screen>
  );
}
