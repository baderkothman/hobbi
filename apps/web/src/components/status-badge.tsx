'use client';

import { statusTone, type StatusTone } from '@hobbi/design-tokens';
import type { Catalog } from '@hobbi/i18n';
import { CalendarClockIcon, CheckIcon, CircleDotIcon, ClockIcon, FlagIcon, MinusIcon, XIcon, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/lib/i18n-context';

type Domain = keyof Omit<Catalog['status'], 'attended'>;

const TONE_VARIANT: Record<StatusTone, 'waiting' | 'positive' | 'negative' | 'neutral' | 'tone_outline' | 'info'> = {
  waiting: 'waiting',
  positive: 'positive',
  negative: 'negative',
  neutral: 'neutral',
  outline: 'tone_outline',
  info: 'info',
};
/** Status is never shown by colour alone: each tone also has its own icon shape. */
const TONE_ICON: Record<StatusTone, LucideIcon> = {
  waiting: ClockIcon,
  positive: CheckIcon,
  negative: XIcon,
  neutral: MinusIcon,
  outline: FlagIcon,
  info: CalendarClockIcon,
};

/**
 * The one badge for a status, used everywhere (UX law 11): explorer, club, admin and message previews.
 * `domain` picks the label set; the tone comes from @hobbi/design-tokens.
 */
export function StatusBadge<D extends Domain>({ domain, status }: { domain: D; status: keyof Catalog['status'][D] & string }) {
  const { catalog } = useI18n();
  const label = (catalog.status[domain] as Record<string, string>)[status] ?? status;
  const tone: StatusTone = (statusTone as Record<string, StatusTone>)[status] ?? 'neutral';
  const Icon = TONE_ICON[tone] ?? CircleDotIcon;
  return (
    <Badge variant={TONE_VARIANT[tone]} className="h-6 gap-1 px-2 text-xs" data-status={status}>
      <Icon data-icon="inline-start" aria-hidden />
      {label}
    </Badge>
  );
}

/** "Attended" comes from attendance data, not a booking status (FD-12). */
export function AttendedBadge() {
  const { catalog } = useI18n();
  return (
    <Badge variant="tone_outline" className="h-6 gap-1 px-2 text-xs">
      <CheckIcon data-icon="inline-start" aria-hidden />
      {catalog.status.attended}
    </Badge>
  );
}
