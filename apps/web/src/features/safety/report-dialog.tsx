'use client';

import { unwrap, type components } from '@hobbi/api-client';
import { useMutation } from '@tanstack/react-query';
import { FlagIcon } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type TargetType = components['schemas']['ReportTargetType'];
type Reason = components['schemas']['ReportReason'];

const REASONS: Reason[] = ['spam', 'harassment', 'hate', 'violence', 'sexual_content', 'scam', 'impersonation', 'other'];

/**
 * E27: report a person or content with a reason. Details are required for `other` (the API enforces
 * it too). The receipt never names the reporter to anyone else (BR-SAF-4); one open report per target.
 */
export function ReportButton({
  targetType,
  targetId,
  size = 'default',
  testId,
}: {
  targetType: TargetType;
  targetId: string;
  /** `icon` keeps long lists (messages, comments) quiet: a flag with an accessible name. */
  size?: 'default' | 'sm' | 'icon';
  testId?: string;
}) {
  const { m, f, errorMessage } = useI18n();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState('');
  const id = useId();
  const report = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/reports', { body: { targetType, targetId, reason: reason!, ...(details.trim() ? { details: details.trim() } : {}) } })),
    onSuccess: () => {
      toast.success(m.safety.sent);
      setOpen(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const ready = reason !== null && (reason !== 'other' || details.trim().length > 0);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready && !report.isPending) report.mutate();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setReason(null);
          setDetails('');
        }
      }}
    >
      <DialogTrigger asChild>
        {size === 'icon' ? (
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={f(m.safety.reportTitle, { target: m.safety.targets[targetType] })} data-testid={testId ?? 'report'}>
            <FlagIcon aria-hidden />
          </Button>
        ) : (
          <Button variant="ghost" size={size} className="text-muted-foreground" data-testid={testId ?? 'report'}>
            <FlagIcon data-icon="inline-start" aria-hidden />
            {m.safety.report}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="surface surface-raised">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{f(m.safety.reportTitle, { target: m.safety.targets[targetType] })}</DialogTitle>
            <DialogDescription>{m.safety.reportLead}</DialogDescription>
          </DialogHeader>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-2 text-sm font-semibold">{m.safety.reasonLabel}</legend>
            {REASONS.map((r) => (
              <label key={r} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[var(--hb-radius-m)] px-2 hover:bg-muted/50">
                <input type="radio" name={`${id}-reason`} value={r} checked={reason === r} onChange={() => setReason(r)} className="size-4 accent-primary" data-testid={`report-reason-${r}`} />
                {m.safety.reasons[r]}
              </label>
            ))}
          </fieldset>
          <Field>
            <FieldLabel htmlFor={`${id}-details`}>{reason === 'other' ? m.safety.details : m.safety.detailsOptional}</FieldLabel>
            <Textarea id={`${id}-details`} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3} dir="auto" data-testid="report-details" />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!ready || report.isPending} data-testid="report-send">
              {m.safety.send}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
