'use client';

import { unwrap, type components } from '@hobbi/api-client';
import { utcToZonedLocal, zonedToUtc } from '@hobbi/i18n';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Session = components['schemas']['ActivitySessionView'];

/**
 * C09: edit one future session's time and capacity, in the venue's time zone. Capacity can't drop
 * below the seats already held; a session from a series is then left alone by later series edits.
 */
export function SessionEdit({ session, onSaved }: { session: Session; onSaved: () => Promise<unknown> }) {
  const { m, errorMessage } = useI18n();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ start: '', end: '', capacity: '' });
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api().PATCH('/v1/sessions/{sessionId}', {
          params: { path: { sessionId: session.id } },
          body: { startsAt: zonedToUtc(form.start, session.timezone), endsAt: zonedToUtc(form.end, session.timezone), capacity: Number(form.capacity) },
        }),
      ),
    onSuccess: async () => {
      setOpen(false);
      toast.success(m.schedule.sessionUpdated);
      await onSaved();
    },
  });
  const held = session.capacity - (session.availableSeats ?? 0);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          save.reset();
          setForm({ start: utcToZonedLocal(session.startsAt, session.timezone), end: utcToZonedLocal(session.endsAt, session.timezone), capacity: String(session.capacity) });
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" data-testid="session-edit">
          {m.schedule.editSession}
        </Button>
      </DialogTrigger>
      <DialogContent className="surface surface-raised sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{m.schedule.editSession}</DialogTitle>
          <DialogDescription>{m.schedule.editSessionBody.replace('{tz}', session.timezone)}</DialogDescription>
        </DialogHeader>
        {save.error ? (
          <Alert variant="destructive" role="alert" data-testid="session-edit-error">
            <AlertDescription>{errorMessage(save.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Field>
          <FieldLabel htmlFor="se-start">{m.schedule.startsAt}</FieldLabel>
          <Input id="se-start" type="datetime-local" value={form.start} onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))} data-testid="session-edit-start" />
        </Field>
        <Field>
          <FieldLabel htmlFor="se-end">{m.schedule.endsAt}</FieldLabel>
          <Input id="se-end" type="datetime-local" value={form.end} onChange={(e) => setForm((f) => ({ ...f, end: e.target.value }))} data-testid="session-edit-end" />
        </Field>
        <Field>
          <FieldLabel htmlFor="se-cap">{m.schedule.capacity}</FieldLabel>
          <Input id="se-cap" type="number" min={Math.max(1, held)} value={form.capacity} onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))} data-testid="session-edit-capacity" />
          <FieldDescription>{m.schedule.capacityHeld.replace('{n}', String(held))}</FieldDescription>
        </Field>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !form.start || !form.end || Number(form.capacity) < 1} data-testid="session-edit-save">
            {m.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Series = components['schemas']['SeriesView'];
const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;

/**
 * C09: edit a weekly series. Future sessions without bookings or hand edits are regenerated from the
 * new rule; booked or hand-edited ones keep their time and settings (the API's rule).
 */
export function SeriesEdit({ series, onSaved }: { series: Series; onSaved: () => Promise<unknown> }) {
  const { m, errorMessage } = useI18n();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ days: [] as number[], time: '', duration: '', until: '' });
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api().PATCH('/v1/series/{seriesId}', {
          params: { path: { seriesId: series.id } },
          body: { byWeekday: [...form.days].sort((a, b) => a - b), localStartTime: form.time, durationMinutes: Number(form.duration), endsOn: form.until || null },
        }),
      ),
    onSuccess: async () => {
      setOpen(false);
      toast.success(m.schedule.seriesUpdated);
      await onSaved();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          save.reset();
          setForm({ days: [...series.byWeekday], time: series.localStartTime.slice(0, 5), duration: String(series.durationMinutes), until: series.endsOn ?? '' });
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" data-testid="series-edit">
          {m.schedule.editSession}
        </Button>
      </DialogTrigger>
      <DialogContent className="surface surface-raised sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{m.schedule.editSeries}</DialogTitle>
          <DialogDescription>{m.schedule.editSeriesBody}</DialogDescription>
        </DialogHeader>
        {save.error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{errorMessage(save.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Field>
          <FieldLabel>{m.schedule.weekdays}</FieldLabel>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={m.schedule.weekdays}>
            {DAYS.map((d, i) => {
              const on = form.days.includes(i + 1);
              return (
                <Button
                  key={d}
                  type="button"
                  size="sm"
                  variant={on ? 'default' : 'secondary'}
                  aria-pressed={on}
                  onClick={() => setForm((f) => ({ ...f, days: on ? f.days.filter((x) => x !== i + 1) : [...f.days, i + 1] }))}
                  data-testid={`series-edit-day-${d}`}
                >
                  {m.schedule.days[d]}
                </Button>
              );
            })}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="sr-time">{m.schedule.startTime}</FieldLabel>
            <Input id="sr-time" type="time" value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} data-testid="series-edit-time" />
          </Field>
          <Field>
            <FieldLabel htmlFor="sr-dur">{m.schedule.duration}</FieldLabel>
            <Input id="sr-dur" type="number" min={15} step={15} value={form.duration} onChange={(e) => setForm((f) => ({ ...f, duration: e.target.value }))} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="sr-until">{m.schedule.endsOn}</FieldLabel>
          <Input id="sr-until" type="date" value={form.until} onChange={(e) => setForm((f) => ({ ...f, until: e.target.value }))} />
        </Field>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={save.isPending || form.days.length === 0 || !form.time || Number(form.duration) < 1} data-testid="series-edit-save">
            {m.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
