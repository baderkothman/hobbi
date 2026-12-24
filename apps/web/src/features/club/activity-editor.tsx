'use client';

import { ApiError, apiKey, unwrap, type components } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, MediaUpload, Page, PageHeader } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { useCategories, useLocations } from './hooks';

type S = components['schemas'];

type Form = { title: string; description: string; categoryId: string; locationId: string; price: string; currency: string; capacity: string; coverMediaId: string | null };

/**
 * C08: create or edit an activity draft. Price is information only (payment happens with the club).
 * Publishing happens on the schedule screen, where the API's CLUB_NOT_VERIFIED / ACTIVITY_INCOMPLETE
 * rules are explained.
 */
export function ActivityEditor({ clubId, activity }: { clubId: string; activity?: S['ActivityView'] }) {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const categories = useCategories();
  const locations = useLocations(clubId);
  const [form, setForm] = useState<Form>({
    title: activity?.title ?? '',
    description: activity?.description ?? '',
    categoryId: activity?.category.id ?? '',
    locationId: activity?.location?.id ?? '',
    price: activity?.price ? String(activity.price.amountMinor / 100) : '0',
    currency: activity?.price?.currency ?? 'EUR',
    capacity: activity?.defaultCapacity ? String(activity.defaultCapacity) : '10',
    coverMediaId: activity?.cover?.mediaId ?? null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const base = `/${locale}/club/${clubId}/activities`;
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const payload = () => ({
    title: form.title.trim(),
    description: form.description.trim() || undefined,
    categoryId: form.categoryId,
    locationId: form.locationId || undefined,
    price: { amountMinor: Math.round(Number(form.price || '0') * 100), currency: form.currency.trim().toUpperCase() },
    defaultCapacity: Number(form.capacity),
    coverMediaId: form.coverMediaId ?? undefined,
  });

  const save = useMutation({
    mutationFn: () =>
      activity
        ? unwrap(api().PATCH('/v1/activities/{activityId}', { params: { path: { activityId: activity.id } }, body: payload() }))
        : unwrap(api().POST('/v1/clubs/{clubId}/activities', { params: { path: { clubId } }, body: payload() })),
    onSuccess: async (saved) => {
      toast.success(m.editor.saved);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/activities') });
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/activities/{activityId}', { path: { activityId: saved.id } }) });
      router.push(`${base}/${saved.id}/schedule`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields);
    },
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api().DELETE('/v1/activities/{activityId}', { params: { path: { activityId: activity!.id } } })),
    onSuccess: async () => {
      toast.success(m.editor.deleted);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/activities') });
      router.push(base);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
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
  const activeLocations = locations.data?.data ?? [];

  return (
    <Page>
      <PageHeader title={activity ? m.editor.editTitle : m.editor.newTitle} backHref={base} />
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        {generic ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{errorMessage(save.error)}</AlertDescription>
          </Alert>
        ) : null}
        <MediaUpload
          purpose="activity_cover"
          clubId={clubId}
          label={m.editor.cover}
          current={activity?.cover}
          testId="activity-cover"
          onUploaded={(media) => setForm((f) => ({ ...f, coverMediaId: media.id }))}
        />
        <FieldGroup>
          <Field data-invalid={errors.title ? true : undefined}>
            <FieldLabel htmlFor="act-title">{m.editor.title}</FieldLabel>
            <Input id="act-title" className="h-11" value={form.title} maxLength={120} onChange={(e) => set('title')(e.target.value)} aria-invalid={errors.title ? true : undefined} />
            {errors.title ? <FieldError>{errors.title}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="act-desc">{m.editor.description}</FieldLabel>
            <Textarea id="act-desc" rows={5} value={form.description} maxLength={5000} onChange={(e) => set('description')(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={errors.categoryId ? true : undefined}>
              <FieldLabel htmlFor="act-cat">{m.editor.category}</FieldLabel>
              <Select value={form.categoryId} onValueChange={set('categoryId')}>
                <SelectTrigger id="act-cat" className="h-11 w-full" data-testid="activity-category">
                  <SelectValue placeholder={m.editor.category} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {(categories.data?.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {categoryName(locale, c.slug, c.name)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {errors.categoryId ? <FieldError>{errors.categoryId}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="act-loc">{m.editor.location}</FieldLabel>
              <Select value={form.locationId} onValueChange={set('locationId')} disabled={activeLocations.length === 0}>
                <SelectTrigger id="act-loc" className="h-11 w-full" data-testid="activity-location">
                  <SelectValue placeholder={activeLocations.length ? m.editor.location : m.editor.noLocations} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {activeLocations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field data-invalid={errors['price.amountMinor'] ? true : undefined}>
              <FieldLabel htmlFor="act-price">{m.editor.price}</FieldLabel>
              <Input id="act-price" className="h-11" inputMode="decimal" dir="ltr" value={form.price} onChange={(e) => set('price')(e.target.value)} />
            </Field>
            <Field data-invalid={errors['price.currency'] ? true : undefined}>
              <FieldLabel htmlFor="act-cur">{m.editor.currency}</FieldLabel>
              <Input id="act-cur" className="h-11" dir="ltr" maxLength={3} value={form.currency} onChange={(e) => set('currency')(e.target.value)} />
            </Field>
            <Field data-invalid={errors.defaultCapacity ? true : undefined}>
              <FieldLabel htmlFor="act-cap">{m.editor.capacity}</FieldLabel>
              <Input id="act-cap" className="h-11" inputMode="numeric" dir="ltr" value={form.capacity} onChange={(e) => set('capacity')(e.target.value)} />
            </Field>
          </div>
          <FieldDescription>{m.editor.priceHint}</FieldDescription>
        </FieldGroup>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="lg" disabled={save.isPending} data-testid="activity-save">
            {activity ? m.editor.save : m.editor.toSchedule}
          </Button>
          {activity?.status === 'draft' ? (
            <ConfirmButton
              trigger={
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="destructive" size="lg">
                    {m.editor.deleteDraft}
                  </Button>
                </AlertDialogTrigger>
              }
              title={m.editor.deleteTitle}
              body={m.editor.deleteBody}
              confirmLabel={m.editor.deleteDraft}
              onConfirm={() => remove.mutate()}
            />
          ) : null}
        </div>
      </form>
    </Page>
  );
}
