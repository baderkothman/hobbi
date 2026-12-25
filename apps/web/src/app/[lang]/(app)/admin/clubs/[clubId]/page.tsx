'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { StatusBadge } from '@/components/status-badge';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Fact, Section } from '@/features/admin/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
type Club = S['AdminClubView'];
const SUBSCRIPTION: S['SubscriptionStatus'][] = ['inactive', 'active', 'past_due', 'canceled'];

/**
 * AD05: one club, its owner and counts, suspension (BR-CLB-9) or restoration with a reason, and the
 * subscription recorded by hand until billing exists (Q-07); a note is required and audit-logged.
 */
export default function AdminClub() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, locale, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { clubId } };
  const key = apiKey('/v1/admin/clubs/{clubId}', params);
  const club = useQuery({ queryKey: key, queryFn: () => unwrap(api().GET('/v1/admin/clubs/{clubId}', { params })) });
  const onSuccess = (message: string) => async (data: Club) => {
    queryClient.setQueryData(key, data);
    toast.success(message);
    await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/clubs') });
  };
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const suspend = useMutation({
    mutationFn: (reason: string) => unwrap(api().POST('/v1/admin/clubs/{clubId}/suspend', { params, body: { reason } })),
    onSuccess: onSuccess(m.admin.clubSuspended),
    onError,
  });
  const restore = useMutation({
    mutationFn: (reason: string) => unwrap(api().POST('/v1/admin/clubs/{clubId}/restore', { params, body: { reason } })),
    onSuccess: onSuccess(m.admin.clubRestored),
    onError,
  });

  return (
    <Page>
      <QueryView query={club}>
        {(c) => (
          <>
            <PageHeader
              title={<bdi>{c.name}</bdi>}
              lead={f(m.admin.joined, { time: fmt.date(c.createdAt, { dateStyle: 'medium' }) })}
              backHref={`/${locale}/admin/clubs`}
              actions={
                <div className="flex flex-wrap gap-2">
                  <StatusBadge domain="account" status={c.status} />
                  <StatusBadge domain="verification" status={c.verificationStatus} />
                </div>
              }
            />
            <Section title={m.admin.profile} testId="admin-club-profile">
              <dl className="grid gap-3 sm:grid-cols-2">
                <Fact label={m.admin.owner}>
                  {c.owner ? (
                    <Link href={`/${locale}/admin/users/${c.owner.id}`} className="font-medium underline-offset-4 hover:underline">
                      <bdi>{c.owner.displayName}</bdi> · <bdi>{c.owner.email}</bdi>
                    </Link>
                  ) : (
                    m.admin.noOwner
                  )}
                </Fact>
                <Fact label={m.admin.managers}>{fmt.number(c.managerCount)}</Fact>
                <Fact label={m.admin.publishedActivities}>
                  <Link href={`/${locale}/admin/activities?clubId=${c.id}`} className="underline-offset-4 hover:underline">
                    {fmt.number(c.publishedActivityCount)}
                  </Link>
                </Fact>
                <Fact label={m.admin.upcomingSessions}>{fmt.number(c.upcomingSessionCount)}</Fact>
                <Fact label={m.admin.openReports}>{fmt.number(c.openReportsAgainst)}</Fact>
              </dl>
              {c.suspendedAt ? <p className="text-sm text-muted-foreground">{f(m.admin.suspendedOn, { time: fmt.date(c.suspendedAt) })}</p> : null}
              <div className="flex flex-wrap gap-4 text-sm">
                <Link href={`/${locale}/clubs/${c.id}`} className="font-medium underline-offset-4 hover:underline">
                  {m.safety.viewContent}
                </Link>
                <Link href={`/${locale}/admin/campaigns?clubId=${c.id}`} className="font-medium underline-offset-4 hover:underline">
                  {m.admin.campaignsTitle}
                </Link>
                <Link href={`/${locale}/admin/audit-logs?targetId=${c.id}`} className="font-medium underline-offset-4 hover:underline" data-testid="admin-club-audit">
                  {m.admin.viewAudit}
                </Link>
              </div>
            </Section>
            <SubscriptionForm club={c} onSaved={(data) => queryClient.setQueryData(key, data)} />
            {c.status === 'suspended' ? (
              <ConfirmButton
                variant="default"
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button className="self-start" data-testid="admin-club-restore">
                      {m.admin.restore}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.admin.restoreClubTitle}
                body={m.admin.restoreClubBody}
                confirmLabel={m.admin.restore}
                reasonLabel={m.admin.reasonLabel}
                reasonMinLength={3}
                pending={restore.isPending}
                onConfirm={(reason) => restore.mutate(reason)}
              />
            ) : (
              <ConfirmButton
                trigger={
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" className="self-start" data-testid="admin-club-suspend">
                      {m.admin.suspend}
                    </Button>
                  </AlertDialogTrigger>
                }
                title={m.admin.suspendClubTitle}
                body={m.admin.suspendClubBody}
                confirmLabel={m.admin.suspend}
                reasonLabel={m.admin.reasonLabel}
                reasonMinLength={3}
                pending={suspend.isPending}
                onConfirm={(reason) => suspend.mutate(reason)}
              />
            )}
          </>
        )}
      </QueryView>
    </Page>
  );
}


function SubscriptionForm({ club, onSaved }: { club: Club; onSaved: (c: Club) => void }) {
  const { m, catalog, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<S['SubscriptionStatus']>(club.subscriptionStatus ?? 'inactive');
  // `AdminClubView` doesn't carry the period end or the cancel flag, so they start untouched
  // (`undefined`) and are sent only when changed: the API keeps a field that is left out.
  const [periodEnd, setPeriodEnd] = useState<string | undefined>(undefined);
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState<boolean | undefined>(undefined);
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api().PUT('/v1/admin/clubs/{clubId}/subscription', {
          params: { path: { clubId: club.id } },
          body: {
            status,
            note: note.trim(),
            ...(cancelAtPeriodEnd !== undefined ? { cancelAtPeriodEnd } : {}),
            ...(periodEnd !== undefined ? { currentPeriodEnd: periodEnd ? new Date(periodEnd).toISOString() : null } : {}),
          },
        }),
      ),
    onSuccess: async (sub) => {
      onSaved({ ...club, subscriptionStatus: sub.status });
      setNote('');
      setPeriodEnd(undefined);
      setCancelAtPeriodEnd(undefined);
      toast.success(m.admin.subscriptionSaved);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/admin/subscriptions') });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Section title={m.admin.subscription} testId="admin-club-subscription">
      <p className="text-sm text-muted-foreground">{m.admin.subscriptionLead}</p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="flex flex-wrap gap-3">
          <Field className="w-52">
            <FieldLabel htmlFor="sub-status">{m.admin.subscriptionStatus}</FieldLabel>
            <Select value={status} onValueChange={(v) => setStatus(v as S['SubscriptionStatus'])}>
              <SelectTrigger id="sub-status" className="min-h-10" data-testid="admin-sub-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SUBSCRIPTION.map((s) => (
                  <SelectItem key={s} value={s}>
                    {catalog.status.subscription[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field className="w-60">
            <FieldLabel htmlFor="sub-end">{m.admin.periodEnd}</FieldLabel>
            <Input id="sub-end" type="datetime-local" value={periodEnd ?? ''} onChange={(e) => setPeriodEnd(e.target.value)} data-testid="admin-sub-end" />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={cancelAtPeriodEnd ?? false} onCheckedChange={(v) => setCancelAtPeriodEnd(v === true)} />
          {m.admin.cancelAtPeriodEnd}
        </label>
        <Field>
          <FieldLabel htmlFor="sub-note">{m.admin.note}</FieldLabel>
          <Textarea id="sub-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} data-testid="admin-sub-note" />
        </Field>
        <Button type="submit" className="self-start" disabled={save.isPending || note.trim().length < 3} data-testid="admin-sub-save">
          {m.admin.saveSubscription}
        </Button>
      </form>
    </Section>
  );
}
