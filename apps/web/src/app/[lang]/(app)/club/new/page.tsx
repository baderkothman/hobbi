'use client';

import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Page, PageHeader } from '@/components/kit';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { CLUB_STORAGE } from '@/components/shell/shells';

type Fields = { name: string; slug: string; description: string; contactEmail: string; contactPhone: string; website: string };

/** C01: a club account registers a club and becomes its owner (BR-CLB-1). */
export default function NewClubPage() {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Fields>({ name: '', slug: '', description: '', contactEmail: '', contactPhone: '', website: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const register = useMutation({
    mutationFn: () => {
      const optional = (v: string) => (v.trim() ? v.trim() : undefined);
      return unwrap(
        api().POST('/v1/clubs', {
          body: {
            name: form.name.trim(),
            slug: optional(form.slug),
            description: optional(form.description),
            contactEmail: optional(form.contactEmail),
            contactPhone: optional(form.contactPhone),
            website: optional(form.website),
          },
        }),
      );
    },
    onSuccess: async (club) => {
      try {
        localStorage.setItem(CLUB_STORAGE, club.id);
      } catch {
        /* storage unavailable */
      }
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/clubs') });
      toast.success(m.clubNew.created);
      router.push(`/${locale}/club/${club.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields as typeof errors);
      if (e instanceof ApiError && e.code === 'CLUB_SLUG_TAKEN') setErrors({ slug: errorMessage(e) });
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setErrors({ name: m.ui.required });
    setErrors({});
    register.mutate();
  }

  const generic = register.error && !(register.error instanceof ApiError && ['validation'].includes(register.error.failure.kind)) && !(register.error instanceof ApiError && register.error.code === 'CLUB_SLUG_TAKEN');

  const field = (k: keyof Fields, label: string, opts: { type?: string; hint?: string; ltr?: boolean; area?: boolean; optional?: boolean } = {}) => (
    <Field data-invalid={errors[k] ? true : undefined}>
      <FieldLabel htmlFor={`club-${k}`}>
        {label}
        {opts.optional ? <span className="font-normal text-muted-foreground"> ({m.ui.optional})</span> : null}
      </FieldLabel>
      {opts.area ? (
        <Textarea id={`club-${k}`} value={form[k]} onChange={set(k)} maxLength={2000} />
      ) : (
        <Input id={`club-${k}`} type={opts.type ?? 'text'} dir={opts.ltr ? 'ltr' : undefined} value={form[k]} onChange={set(k)} aria-invalid={errors[k] ? true : undefined} className="h-11" />
      )}
      {errors[k] ? <FieldError>{errors[k]}</FieldError> : opts.hint ? <FieldDescription>{opts.hint}</FieldDescription> : null}
    </Field>
  );

  return (
    <Page>
      <PageHeader title={m.clubNew.title} lead={m.clubNew.lead} />
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        {generic ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(register.error)}</AlertDescription>
          </Alert>
        ) : null}
        <FieldGroup>
          {field('name', m.clubNew.name)}
          {field('slug', m.clubNew.slug, { hint: m.clubNew.slugHint, ltr: true, optional: true })}
          {field('description', m.clubNew.description, { area: true, optional: true })}
          {field('contactEmail', m.clubNew.contactEmail, { type: 'email', ltr: true, optional: true })}
          {field('contactPhone', m.clubNew.contactPhone, { type: 'tel', ltr: true, optional: true })}
          {field('website', m.clubNew.website, { type: 'url', ltr: true, optional: true })}
        </FieldGroup>
        <Button type="submit" size="lg" disabled={register.isPending} data-testid="club-register-submit">
          {m.clubNew.submit}
        </Button>
      </form>
    </Page>
  );
}
