import { ApiError, apiKey, unwrap, type components } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Chip } from '@/components/kit';
import { Button, Notice, Screen, Text, TextField } from '@/components/ui';
import { useCategories, useLocations } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/session';
import { useTheme } from '@/lib/theme';

type S = components['schemas'];

/**
 * C08 on native, matching the web editor: title, description, category, location, price shown as
 * information only (payment happens with the club, never in Hobbi), and seats per session. Saving
 * goes on to the schedule (C09), where publishing happens. Stitch layout: the fields in titled
 * groups (Basics, Where, Who, Price), seats with a stepper.
 */
export function ActivityEditor({ clubId, activity }: { clubId: string; activity?: S['ActivityView'] }) {
  const { m, locale, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const locations = useLocations(clubId);
  const [form, setForm] = useState({
    title: activity?.title ?? '',
    description: activity?.description ?? '',
    categoryId: activity?.category.id ?? '',
    locationId: activity?.location?.id ?? '',
    price: activity?.price ? String(activity.price.amountMinor / 100) : '0',
    currency: activity?.price?.currency ?? 'EUR',
    capacity: activity?.defaultCapacity ? String(activity.defaultCapacity) : '10',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const seats = Number(form.capacity);
  const step = (by: number) => set('capacity')(String(Math.max(1, (Number.isInteger(seats) ? seats : 0) + by)));

  const payload = () => ({
    title: form.title.trim(),
    description: form.description.trim() || undefined,
    categoryId: form.categoryId,
    locationId: form.locationId || undefined,
    price: { amountMinor: Math.round(Number(form.price || '0') * 100), currency: form.currency.trim().toUpperCase() },
    defaultCapacity: Number(form.capacity),
  });
  const save = useMutation({
    mutationFn: () =>
      activity
        ? unwrap(api.PATCH('/v1/activities/{activityId}', { params: { path: { activityId: activity.id } }, body: payload() }))
        : unwrap(api.POST('/v1/clubs/{clubId}/activities', { params: { path: { clubId } }, body: payload() })),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/activities') });
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}') });
      router.replace({ pathname: '/club/activity/[activityId]/schedule', params: { activityId: saved.id } });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields);
    },
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/v1/activities/{activityId}', { params: { path: { activityId: activity!.id } } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/activities') });
      router.back();
    },
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  function submit() {
    const next: Record<string, string> = {};
    if (form.title.trim().length < 3) next.title = m.ui.required;
    if (!form.categoryId) next.categoryId = m.ui.required;
    if (!Number.isFinite(Number(form.price)) || Number(form.price) < 0) next['price.amountMinor'] = m.ui.required;
    if (!/^[A-Za-z]{3}$/.test(form.currency.trim())) next['price.currency'] = m.ui.required;
    if (!Number.isInteger(Number(form.capacity)) || Number(form.capacity) < 1) next.defaultCapacity = m.ui.required;
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  }

  const generic = save.error && !(save.error instanceof ApiError && save.error.failure.kind === 'validation');
  const venues = locations.data?.data ?? [];
  return (
    <Screen>
      {generic ? <Notice tone="danger" text={errorMessage(save.error)} /> : null}
      <Group title={m.editor.groups.basics}>
        <TextField label={m.editor.title} value={form.title} onChangeText={set('title')} maxLength={120} error={errors.title} testID="act-title" />
        <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={m.editor.category}>
          <Text weight="semibold" size="s">
            {m.editor.category}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {(categories.data?.data ?? []).map((c) => (
              <Chip key={c.id} label={categoryName(locale, c.slug, c.name)} active={form.categoryId === c.id} onPress={() => set('categoryId')(c.id)} testID={`act-cat-${c.slug}`} />
            ))}
          </ScrollView>
          {errors.categoryId ? (
            <Text size="s" tone="danger">
              {errors.categoryId}
            </Text>
          ) : null}
        </View>
        <TextField
          label={m.editor.description}
          value={form.description}
          onChangeText={set('description')}
          maxLength={5000}
          multiline
          style={{ minHeight: 110, textAlignVertical: 'top', paddingTop: 12 }}
          testID="act-desc"
        />
      </Group>
      <Group title={m.editor.groups.where}>
        <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={m.editor.location}>
          <Text weight="semibold" size="s">
            {m.editor.location}
          </Text>
          {venues.length === 0 ? (
            <Text size="s" tone="muted">
              {m.editor.noLocations}
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {venues.map((l) => (
                <Chip key={l.id} label={l.name} active={form.locationId === l.id} onPress={() => set('locationId')(l.id)} testID="act-location" />
              ))}
            </View>
          )}
        </View>
      </Group>
      <Group title={m.editor.groups.who}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text weight="medium" style={{ flex: 1 }}>
            {m.editor.capacity}
          </Text>
          <Step label={m.editor.fewerSeats} d="M5 12h14" disabled={!(seats > 1)} onPress={() => step(-1)} />
          <View style={{ width: 64 }}>
            <TextField label={m.editor.capacity} hideLabel value={form.capacity} onChangeText={set('capacity')} ltr keyboardType="number-pad" style={{ textAlign: 'center', paddingHorizontal: 4 }} testID="act-cap" />
          </View>
          <Step label={m.editor.moreSeats} d="M12 5v14M5 12h14" onPress={() => step(1)} />
        </View>
        {errors.defaultCapacity ? (
          <Text size="s" tone="danger">
            {errors.defaultCapacity}
          </Text>
        ) : null}
      </Group>
      <Group title={m.editor.price}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 2 }}>
            <TextField label={m.editor.amount} value={form.price} onChangeText={set('price')} ltr keyboardType="decimal-pad" error={errors['price.amountMinor']} testID="act-price" />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label={m.editor.currency} value={form.currency} onChangeText={set('currency')} ltr autoCapitalize="characters" maxLength={3} error={errors['price.currency']} testID="act-cur" />
          </View>
        </View>
        <Text size="s" tone="muted">
          {m.editor.priceHint}
        </Text>
      </Group>
      <Button title={!activity ? m.editor.toSchedule : activity.status === 'draft' ? m.editor.save : m.native.save} loading={save.isPending} onPress={submit} testID="activity-save" />
      {activity?.status === 'draft' ? (
        <Button
          variant="destructive"
          title={m.editor.deleteDraft}
          loading={remove.isPending}
          onPress={() =>
            Alert.alert(m.editor.deleteTitle, m.editor.deleteBody, [
              { text: m.common.cancel, style: 'cancel' },
              { text: m.editor.deleteDraft, style: 'destructive', onPress: () => remove.mutate() },
            ])
          }
        />
      ) : null}
    </Screen>
  );
}

/** A titled group of fields on one card (Stitch). */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text size="s" weight="semibold" tone="muted" accessibilityRole="header">
        {title}
      </Text>
      <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>
    </View>
  );
}

function Step({ label, d, disabled, onPress }: { label: string; d: string; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, { borderColor: colors.lineStrong, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2} strokeLinecap="round">
        <Path d={d} />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: 12, borderWidth: 1, padding: 16, gap: 16 },
  step: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
