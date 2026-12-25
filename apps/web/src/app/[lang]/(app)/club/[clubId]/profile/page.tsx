'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { MediaUpload, Page, PageHeader, QueryView } from '@/components/kit';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useClub } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Club = components['schemas']['ClubView'];

/**
 * C05: the club's public profile, contact details, logo and cover. Empty fields are cleared
 * (`null`); new images show publicly once moderation approves them (BR-MED-3).
 */
export default function ClubProfileEditor() {
  const { clubId } = useParams<{ clubId: string }>();
  const club = useClub(clubId);
  const { m, locale } = useI18n();
  return (
    <Page>
      <PageHeader
        title={m.clubManage.profileTitle}
        lead={m.clubManage.profileLead}
        actions={
          <Link href={`/${locale}/clubs/${clubId}`} className="text-sm font-medium underline-offset-4 hover:underline">
            {m.clubManage.viewPublic}
          </Link>
        }
      />
      <QueryView query={club}>{(c) => <ProfileForm key={c.id} club={c} />}</QueryView>
    </Page>
  );
}

function ProfileForm({ club }: { club: Club }) {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: club.name,
    description: club.description ?? '',
    contactEmail: club.contactEmail ?? '',
    contactPhone: club.contactPhone ?? '',
    website: club.website ?? '',
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const params = { path: { clubId: club.id } };
  const onSaved = async (c: Club) => {
    queryClient.setQueryData(apiKey('/v1/clubs/{clubId}', params), c);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/me/clubs') });
  };
  const save = useMutation({
    mutationFn: () => {
      const orNull = (v: string) => (v.trim() ? v.trim() : null);
      return unwrap(
        api().PATCH('/v1/clubs/{clubId}', {
          params,
          body: {
            name: form.name.trim(),
            description: orNull(form.description),
            contactEmail: orNull(form.contactEmail),
            contactPhone: orNull(form.contactPhone.replace(/[\s()-]/g, '')),
            website: orNull(form.website),
          },
        }),
      );
    },
    onSuccess: async (c) => {
      await onSaved(c);
      toast.success(m.clubManage.saved);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const setImage = useMutation({
    mutationFn: (body: { logoMediaId: string } | { coverMediaId: string }) => unwrap(api().PATCH('/v1/clubs/{clubId}', { params, body })),
    onSuccess: async (c) => {
      await onSaved(c);
      toast.success(m.clubManage.saved);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field>
          <FieldLabel htmlFor="club-name">{m.clubManage.name}</FieldLabel>
          <Input id="club-name" value={form.name} onChange={set('name')} minLength={2} maxLength={80} required data-testid="club-profile-name" />
        </Field>
        <Field>
          <FieldLabel htmlFor="club-description">{m.clubManage.description}</FieldLabel>
          <Textarea id="club-description" value={form.description} onChange={set('description')} maxLength={2000} rows={5} dir="auto" data-testid="club-profile-description" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="club-email">{m.clubManage.contactEmail}</FieldLabel>
            <Input id="club-email" type="email" value={form.contactEmail} onChange={set('contactEmail')} dir="ltr" data-testid="club-profile-email" />
          </Field>
          <Field>
            <FieldLabel htmlFor="club-phone">{m.clubManage.contactPhone}</FieldLabel>
            <Input id="club-phone" type="tel" value={form.contactPhone} onChange={set('contactPhone')} dir="ltr" placeholder="+36301234567" data-testid="club-profile-phone" />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="club-website">{m.clubManage.website}</FieldLabel>
          <Input id="club-website" type="url" value={form.website} onChange={set('website')} maxLength={300} dir="ltr" placeholder="https://" data-testid="club-profile-website" />
        </Field>
        <Button type="submit" className="self-start" disabled={save.isPending || form.name.trim().length < 2} data-testid="club-profile-save">
          {m.clubManage.save}
        </Button>
      </form>
      <div className="grid gap-6 sm:grid-cols-2">
        <MediaUpload purpose="club_logo" clubId={club.id} label={m.clubManage.logo} current={club.logo} onUploaded={(media) => setImage.mutate({ logoMediaId: media.id })} testId="club-logo" />
        <MediaUpload purpose="club_cover" clubId={club.id} label={m.clubManage.cover} current={club.cover} onUploaded={(media) => setImage.mutate({ coverMediaId: media.id })} testId="club-cover" />
      </div>
    </div>
  );
}
