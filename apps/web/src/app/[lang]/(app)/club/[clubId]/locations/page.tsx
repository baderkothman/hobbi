'use client';

import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LocateFixedIcon, MapPinIcon, PlusIcon } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, Page, PageHeader, QueryView } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useLocations } from '@/features/club/hooks';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Form = { name: string; addressLine1: string; city: string; postalCode: string; countryCode: string; lat: string; lng: string };
const EMPTY: Form = { name: '', addressLine1: '', city: '', postalCode: '', countryCode: '', lat: '', lng: '' };

/** C06: add, edit and archive. No geocoding exists in the API (G-17), so coordinates are entered or taken from the device. */
export default function LocationsPage() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const locations = useLocations(clubId);
  const [open, setOpen] = useState(false);
  // The location being edited, or null when adding a new one.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const invalidate = () => queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/locations', { path: { clubId } }) });

  const create = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name.trim(),
        addressLine1: form.addressLine1.trim(),
        city: form.city.trim(),
        countryCode: form.countryCode.trim().toUpperCase(),
        location: { lat: Number(form.lat), lng: Number(form.lng) },
      };
      return editing
        ? unwrap(api().PATCH('/v1/clubs/{clubId}/locations/{locationId}', { params: { path: { clubId, locationId: editing } }, body: { ...body, postalCode: form.postalCode.trim() || null } }))
        : unwrap(api().POST('/v1/clubs/{clubId}/locations', { params: { path: { clubId } }, body: { ...body, postalCode: form.postalCode.trim() || undefined } }));
    },
    onSuccess: async () => {
      toast.success(editing ? m.locations.updated : m.locations.created);
      setForm(EMPTY);
      setOpen(false);
      setEditing(null);
      await invalidate();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields);
      else toast.error(errorMessage(e));
    },
  });
  const archive = useMutation({
    mutationFn: (locationId: string) => unwrap(api().DELETE('/v1/clubs/{clubId}/locations/{locationId}', { params: { path: { clubId, locationId } } })),
    onSuccess: async () => {
      toast.success(m.locations.archived);
      await invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    for (const k of ['name', 'addressLine1', 'city', 'countryCode', 'lat', 'lng'] as const) if (!form[k].trim()) next[k] = m.ui.required;
    if (form.lat && (Number.isNaN(Number(form.lat)) || Math.abs(Number(form.lat)) > 90)) next.lat = m.ui.required;
    if (form.lng && (Number.isNaN(Number(form.lng)) || Math.abs(Number(form.lng)) > 180)) next.lng = m.ui.required;
    setErrors(next);
    if (Object.keys(next).length === 0) create.mutate();
  }

  const input = (k: keyof Form, label: string, opts: { hint?: string; ltr?: boolean; inputMode?: 'decimal' } = {}) => (
    <Field data-invalid={errors[k === 'lat' ? 'location.lat' : k === 'lng' ? 'location.lng' : k] || errors[k] ? true : undefined}>
      <FieldLabel htmlFor={`loc-${k}`}>{label}</FieldLabel>
      <Input
        id={`loc-${k}`}
        className="h-11"
        dir={opts.ltr ? 'ltr' : undefined}
        inputMode={opts.inputMode}
        value={form[k]}
        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
      />
      {errors[k] ? <FieldError>{errors[k]}</FieldError> : opts.hint ? <FieldDescription>{opts.hint}</FieldDescription> : null}
    </Field>
  );

  return (
    <Page>
      <PageHeader
        title={m.locations.title}
        lead={m.locations.lead}
        actions={
          !open ? (
            <Button
              onClick={() => {
                setEditing(null);
                setForm(EMPTY);
                setOpen(true);
              }}
              data-testid="location-add"
            >
              <PlusIcon data-icon="inline-start" aria-hidden />
              {m.locations.add}
            </Button>
          ) : null
        }
      />
      {open ? (
        <Card>
          <CardHeader>
            <CardTitle>{editing ? m.locations.edit : m.locations.add}</CardTitle>
          </CardHeader>
          <CardContent>
            <form noValidate onSubmit={submit} className="flex flex-col gap-4">
              <FieldGroup>
                {input('name', m.locations.name)}
                {input('addressLine1', m.locations.address1)}
                <div className="grid gap-4 sm:grid-cols-3">
                  {input('city', m.locations.city)}
                  {input('postalCode', m.locations.postalCode)}
                  {input('countryCode', m.locations.country, { hint: m.locations.countryHint, ltr: true })}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {input('lat', m.locations.lat, { ltr: true, inputMode: 'decimal' })}
                  {input('lng', m.locations.lng, { ltr: true, inputMode: 'decimal' })}
                </div>
                <p className="text-sm text-muted-foreground">{m.locations.coordsHint}</p>
                <Button
                  type="button"
                  variant="secondary"
                  className="self-start"
                  onClick={() =>
                    navigator.geolocation?.getCurrentPosition((p) =>
                      setForm((f) => ({ ...f, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
                    )
                  }
                >
                  <LocateFixedIcon data-icon="inline-start" aria-hidden />
                  {m.locations.useCurrent}
                </Button>
              </FieldGroup>
              <div className="flex gap-2">
                <Button type="submit" disabled={create.isPending} data-testid="location-save">
                  {m.common.save}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setOpen(false);
                    setEditing(null);
                  }}
                >
                  {m.common.cancel}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
      <QueryView query={locations}>
        {(list) =>
          list.data.length === 0 ? (
            <EmptyBlock title={m.locations.empty} body={m.locations.emptyBody} />
          ) : (
            <ul className="flex flex-col gap-2">
              {list.data.map((l) => (
                <li key={l.id} className="flex items-center gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-3" data-testid="location">
                  <MapPinIcon className="size-5 text-accent-text" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <bdi className="block font-semibold">{l.name}</bdi>
                    <bdi className="block truncate text-sm text-muted-foreground">
                      {l.addressLine1}, {l.city} {l.countryCode}
                    </bdi>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditing(l.id);
                      setErrors({});
                      setForm({
                        name: l.name,
                        addressLine1: l.addressLine1,
                        city: l.city,
                        postalCode: l.postalCode ?? '',
                        countryCode: l.countryCode,
                        lat: String(l.location.lat),
                        lng: String(l.location.lng),
                      });
                      setOpen(true);
                    }}
                    data-testid="location-edit"
                  >
                    {m.locations.edit}
                  </Button>
                  <ConfirmButton
                    trigger={
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm">
                          {m.locations.archive}
                        </Button>
                      </AlertDialogTrigger>
                    }
                    title={m.locations.archiveTitle}
                    body={m.locations.archiveBody}
                    confirmLabel={m.locations.archive}
                    onConfirm={() => archive.mutate(l.id)}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </Page>
  );
}
