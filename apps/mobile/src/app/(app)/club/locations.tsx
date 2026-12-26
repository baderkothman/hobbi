import { ApiError, apiKey, unwrap } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Empty, QueryState } from '@/components/kit';
import { Button, Card, Notice, Screen, Text, TextField } from '@/components/ui';
import { useLocations, useMyClub } from '@/features/club';
import { useI18n } from '@/lib/i18n';
import { currentPoint } from '@/lib/location';
import { api } from '@/lib/session';

const EMPTY = { name: '', addressLine1: '', city: '', postalCode: '', countryCode: '', lat: '', lng: '' };
type Key = keyof typeof EMPTY;

/**
 * C06 on native: list, add, edit and archive venues. Coordinates are typed or taken from the device
 * ("Use my current position"); there is no geocoding yet (G-17).
 */
export default function Locations() {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const clubId = useMyClub().club?.id;
  const locations = useLocations(clubId);
  const [open, setOpen] = useState(false);
  // The location being edited, or null when adding.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/locations') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/dashboard') })]);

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
        ? unwrap(api.PATCH('/v1/clubs/{clubId}/locations/{locationId}', { params: { path: { clubId: clubId!, locationId: editing } }, body: { ...body, postalCode: form.postalCode.trim() || null } }))
        : unwrap(api.POST('/v1/clubs/{clubId}/locations', { params: { path: { clubId: clubId! } }, body: { ...body, ...(form.postalCode.trim() ? { postalCode: form.postalCode.trim() } : {}) } }));
    },
    onSuccess: async () => {
      setForm(EMPTY);
      setOpen(false);
      setEditing(null);
      await refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.failure.kind === 'validation') setErrors(e.failure.fields);
      else Alert.alert(errorMessage(e));
    },
  });
  const archive = useMutation({
    mutationFn: (locationId: string) => unwrap(api.DELETE('/v1/clubs/{clubId}/locations/{locationId}', { params: { path: { clubId: clubId!, locationId } } })),
    onSuccess: refresh,
    onError: (e) => Alert.alert(errorMessage(e)),
  });

  function save() {
    const next: Partial<Record<string, string>> = {};
    for (const k of ['name', 'addressLine1', 'city', 'countryCode', 'lat', 'lng'] as const) if (!form[k].trim()) next[k] = m.ui.required;
    if (form.lat && (Number.isNaN(Number(form.lat)) || Math.abs(Number(form.lat)) > 90)) next.lat = m.ui.required;
    if (form.lng && (Number.isNaN(Number(form.lng)) || Math.abs(Number(form.lng)) > 180)) next.lng = m.ui.required;
    setErrors(next);
    if (Object.keys(next).length === 0) create.mutate();
  }

  const field = (k: Key, label: string, opts: { ltr?: boolean; numeric?: boolean; hint?: string } = {}) => (
    <TextField
      key={k}
      label={label}
      value={form[k]}
      onChangeText={(v) => setForm((f) => ({ ...f, [k]: v }))}
      ltr={opts.ltr}
      keyboardType={opts.numeric ? 'numbers-and-punctuation' : 'default'}
      autoCapitalize={k === 'countryCode' ? 'characters' : 'sentences'}
      maxLength={k === 'countryCode' ? 2 : 120}
      placeholder={opts.hint}
      error={errors[k === 'lat' ? 'location.lat' : k === 'lng' ? 'location.lng' : k] ?? errors[k]}
      testID={`loc-${k}`}
    />
  );

  return (
    <Screen>
      <Text tone="muted">{m.locations.lead}</Text>
      <QueryState query={locations}>
        {(list) => {
          const active = list.data;
          return active.length === 0 && !open ? (
            <Empty title={m.locations.empty} body={m.locations.emptyBody} />
          ) : (
            <View style={{ gap: 8 }}>
              {active.map((l) => (
                <Card key={l.id} style={{ gap: 4 }} testID="location">
                  <Text weight="semibold">{l.name}</Text>
                  <Text size="s">{`${l.addressLine1}, ${l.city}`}</Text>
                  <Button
                    variant="secondary"
                    title={m.locations.edit}
                    testID="location-edit"
                    onPress={() => {
                      setEditing(l.id);
                      setErrors({});
                      setForm({ name: l.name, addressLine1: l.addressLine1, city: l.city, postalCode: l.postalCode ?? '', countryCode: l.countryCode, lat: String(l.location.lat), lng: String(l.location.lng) });
                      setOpen(true);
                    }}
                  />
                  <Button
                    variant="ghost"
                    title={m.locations.archive}
                    onPress={() =>
                      Alert.alert(m.locations.archiveTitle, m.locations.archiveBody, [
                        { text: m.common.cancel, style: 'cancel' },
                        { text: m.locations.archive, style: 'destructive', onPress: () => archive.mutate(l.id) },
                      ])
                    }
                  />
                </Card>
              ))}
            </View>
          );
        }}
      </QueryState>
      {open ? (
        <Card>
          <Text weight="semibold" size="l">
            {editing ? m.locations.edit : m.locations.add}
          </Text>
          {field('name', m.locations.name)}
          {field('addressLine1', m.locations.address1)}
          {field('city', m.locations.city)}
          {field('postalCode', m.locations.postalCode)}
          {field('countryCode', m.locations.country, { ltr: true, hint: m.locations.countryHint })}
          {field('lat', m.locations.lat, { ltr: true, numeric: true })}
          {field('lng', m.locations.lng, { ltr: true, numeric: true })}
          <Notice text={m.locations.coordsHint} />
          <Button
            variant="secondary"
            title={m.locations.useCurrent}
            testID="location-use-current"
            onPress={async () => {
              const point = await currentPoint(6);
              if (point) setForm((f) => ({ ...f, lat: String(point.lat), lng: String(point.lng) }));
              else Alert.alert(m.discover.locationUnavailable);
            }}
          />
          <Button title={m.native.save} loading={create.isPending} onPress={save} testID="location-save" />
          <Button
            variant="ghost"
            title={m.common.cancel}
            onPress={() => {
              setOpen(false);
              setEditing(null);
            }}
          />
        </Card>
      ) : (
        <Button
          title={m.locations.add}
          onPress={() => {
            setEditing(null);
            setForm(EMPTY);
            setOpen(true);
          }}
          testID="location-add"
        />
      )}
    </Screen>
  );
}
