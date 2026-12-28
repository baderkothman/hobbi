import { apiKey, unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { Button, Notice, Text } from '@/components/ui';
import { useCategories } from '@/features/club';
import { AccountForm } from '@/features/explorer-account-ui';
import { useTheme } from '@/lib/theme';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { api, useMe } from '@/lib/session';

const MAX = 20;

/** A06 on native: interests, up to 20 categories (BR-ACC-10), replaced as a set. Opened from Profile. */
export default function Interests() {
  const { m, f, locale, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const fmt = useFormat();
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
    <AccountForm
      actions={<Button title={m.explore.saveInterests} disabled={categories.isPending || me.isPending || categories.isError || me.isError} loading={save.isPending} onPress={() => save.mutate()} testID="interests-save" />}
    >
      <Text tone="muted">{m.explore.interestsLead}</Text>
      {categories.isPending || me.isPending ? (
        <ActivityIndicator accessibilityLabel={m.common.loading} />
      ) : categories.isError || me.isError ? (
        <>
          <Notice tone="danger" text={errorMessage(categories.error ?? me.error)} />
          <Button variant="secondary" title={m.common.retry} onPress={() => void Promise.all([categories.refetch(), me.refetch()])} />
        </>
      ) : (
        <>
          <Text size="s" tone="accent" weight="semibold" accessibilityLiveRegion="polite">
            {f(m.explore.selected, { n: fmt.number(selected.size) })}
          </Text>
          <View style={styles.choices}>
            {(categories.data?.data ?? []).map((c) => {
              const checked = selected.has(c.id);
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  onPress={() => toggle(c.id)}
                  testID={`interest-${c.slug}`}
                  style={({ pressed }) => [
                    styles.choice,
                    { backgroundColor: checked ? colors.tealSoft : colors.surface, borderColor: checked ? colors.primary : colors.lineStrong, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  {checked ? <Text aria-hidden tone="accent">✓</Text> : null}
                  <Text weight={checked ? 'semibold' : 'medium'} style={{ flexShrink: 1 }}>{categoryName(locale, c.slug, c.name)}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </AccountForm>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, borderRadius: 12, borderWidth: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, maxWidth: '100%' },
});
