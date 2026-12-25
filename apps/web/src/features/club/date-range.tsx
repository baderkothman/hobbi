'use client';

import { useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n-context';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const utcDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** Whole UTC days, `to` included; the API allows at most 366 days (Q-58). Defaults to the last 30 days. */
export function useDateRange(days = 30) {
  const [range, setRange] = useState({ from: utcDay(-(days - 1)), to: utcDay(0) });
  return [range, setRange] as const;
}

export function DateRange({ value, onChange }: { value: { from: string; to: string }; onChange: (v: { from: string; to: string }) => void }) {
  const { m } = useI18n();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field className="w-44">
        <FieldLabel htmlFor="range-from">{m.admin.from}</FieldLabel>
        <Input id="range-from" type="date" value={value.from} max={value.to} onChange={(e) => DATE.test(e.target.value) && onChange({ ...value, from: e.target.value })} data-testid="range-from" />
      </Field>
      <Field className="w-44">
        <FieldLabel htmlFor="range-to">{m.admin.to}</FieldLabel>
        <Input id="range-to" type="date" value={value.to} min={value.from} onChange={(e) => DATE.test(e.target.value) && onChange({ ...value, to: e.target.value })} data-testid="range-to" />
      </Field>
      <span className="pb-2 text-sm text-muted-foreground">{m.admin.range}</span>
    </div>
  );
}
