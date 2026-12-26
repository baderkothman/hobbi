'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { MediaUpload, Page, PageHeader, QueryView } from '@/components/kit';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, meKey, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Me = components['schemas']['MeResponse'];

/**
 * E23: display name, username, bio, phone, city and avatar. Empty optional fields are cleared
 * (`null`). The avatar shows publicly once approved; until then only you see it (BR-MED-3).
 * Location comes from the browser ("Use my current location", rounded to ~100 m) or is removed; no map picker.
 */
export default function EditProfile() {
  const { m, locale } = useI18n();
  const me = useMe();
  return (
    <Page>
      <PageHeader title={m.explore.editTitle} lead={m.explore.editLead} backHref={`/${locale}/me`} />
      <QueryView query={me}>{(u) => <ProfileForm key={u.id} me={u} />}</QueryView>
    </Page>
  );
}

function ProfileForm({ me }: { me: Me }) {
  const { m, locale, errorMessage } = useI18n();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ displayName: me.displayName, username: me.username ?? '', bio: me.bio ?? '', phone: me.phone ?? '', city: me.city ?? '' });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const onSaved = (u: Me) => {
    queryClient.setQueryData(meKey, u);
    void queryClient.invalidateQueries({ queryKey: apiKey('/v1/users/{userId}') });
  };
  const save = useMutation({
    mutationFn: () => {
      const orNull = (v: string) => (v.trim() ? v.trim() : null);
      return unwrap(
        api().PATCH('/v1/me', {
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
    onSuccess: (u) => {
      onSaved(u);
      toast.success(m.explore.saved);
      router.push(`/${locale}/me`);
    },
  });
  const avatar = useMutation({
    mutationFn: (avatarMediaId: string | null) => unwrap(api().PATCH('/v1/me', { body: { avatarMediaId } })),
    onSuccess: (u) => {
      onSaved(u);
      toast.success(m.explore.saved);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  // Rounded to ~100 m: enough for "near me" suggestions, without storing an exact address.
  const location = useMutation({
    mutationFn: (point: { lat: number; lng: number } | null) => unwrap(api().PATCH('/v1/me', { body: { location: point } })),
    onSuccess: (u) => {
      onSaved(u);
      toast.success(m.explore.saved);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const [locating, setLocating] = useState(false);
  const setFromDevice = () => {
    if (!navigator.geolocation) return toast.error(m.discover.locationUnavailable);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        location.mutate({ lat: Math.round(p.coords.latitude * 1000) / 1000, lng: Math.round(p.coords.longitude * 1000) / 1000 });
      },
      () => {
        setLocating(false);
        toast.error(m.discover.locationUnavailable);
      },
      { maximumAge: 300_000, timeout: 15_000 },
    );
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <MediaUpload purpose="avatar" label={m.explore.avatar} current={me.avatar} onUploaded={(media) => avatar.mutate(media.id)} testId="avatar-upload" />
        {me.avatar ? (
          <Button variant="ghost" size="sm" className="self-start" disabled={avatar.isPending} onClick={() => avatar.mutate(null)} data-testid="avatar-remove">
            {m.explore.removeAvatar}
          </Button>
        ) : null}
      </div>
      <section className="flex flex-col gap-2" data-testid="profile-location">
        <span className="text-sm font-medium">{m.explore.location}</span>
        <p className="text-sm text-muted-foreground">{me.location ? m.explore.locationSet : m.explore.locationNone}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={avatar.isPending || locating} onClick={setFromDevice} data-testid="profile-location-use">
            {locating ? m.discover.locating : m.explore.useLocation}
          </Button>
          {me.location ? (
            <Button variant="ghost" size="sm" disabled={avatar.isPending} onClick={() => location.mutate(null)} data-testid="profile-location-clear">
              {m.explore.clearLocation}
            </Button>
          ) : null}
        </div>
      </section>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error ? (
          <Alert variant="destructive" role="alert" data-testid="profile-error">
            <AlertDescription>{errorMessage(save.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Field>
          <FieldLabel htmlFor="p-name">{m.explore.displayName}</FieldLabel>
          <Input id="p-name" value={form.displayName} onChange={set('displayName')} maxLength={60} required dir="auto" data-testid="profile-name" />
        </Field>
        <Field>
          <FieldLabel htmlFor="p-username">{m.explore.username}</FieldLabel>
          <Input id="p-username" value={form.username} onChange={set('username')} maxLength={30} dir="ltr" autoCapitalize="none" data-testid="profile-username" />
          <FieldDescription>{m.explore.usernameHint}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="p-bio">{m.explore.bio}</FieldLabel>
          <Textarea id="p-bio" value={form.bio} onChange={set('bio')} maxLength={500} rows={4} dir="auto" data-testid="profile-bio" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="p-phone">{m.explore.phone}</FieldLabel>
            <Input id="p-phone" type="tel" value={form.phone} onChange={set('phone')} dir="ltr" placeholder="+36301234567" data-testid="profile-phone" />
          </Field>
          <Field>
            <FieldLabel htmlFor="p-city">{m.explore.city}</FieldLabel>
            <Input id="p-city" value={form.city} onChange={set('city')} maxLength={100} dir="auto" data-testid="profile-city" />
          </Field>
        </div>
        <Button type="submit" className="self-start" disabled={save.isPending || !form.displayName.trim()} data-testid="profile-save">
          {m.explore.save}
        </Button>
      </form>
    </div>
  );
}
