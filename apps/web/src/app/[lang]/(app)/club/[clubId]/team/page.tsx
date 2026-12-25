'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, EmptyBlock, ListSkeleton, Page, PageHeader, QueryView, useFormat } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type S = components['schemas'];
type Permission = S['ClubPermission'];
const PERMISSIONS: Permission[] = ['club.profile', 'activities.manage', 'bookings.manage', 'community.moderate', 'messaging', 'campaigns.manage', 'analytics.view', 'exports.download'];

/** Permission checkboxes; a manager needs at least one. */
function PermissionPicker({ value, onChange, testId }: { value: Permission[]; onChange: (v: Permission[]) => void; testId: string }) {
  const { catalog } = useI18n();
  const id = useId();
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid={testId}>
      {PERMISSIONS.map((p) => (
        <label key={p} htmlFor={`${id}-${p}`} className="flex min-h-10 items-center gap-2 text-sm">
          <Checkbox
            id={`${id}-${p}`}
            checked={value.includes(p)}
            onCheckedChange={(on) => onChange(on === true ? [...value, p] : value.filter((x) => x !== p))}
            data-testid={`permission-${p}`}
          />
          {catalog.permissions[p]}
        </label>
      ))}
    </div>
  );
}

/**
 * C24: the owner's team page. Managers with their permissions (replaced as a set, Q-18; effective on
 * their next request), removal, and invitations by email (BR-CLB-3: single-use, 7 days, one pending
 * per address), which can be revoked while pending.
 */
export default function Team() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, f, catalog, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const params = { path: { clubId } };
  const managers = useQuery({ queryKey: apiKey('/v1/clubs/{clubId}/managers', params), queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/managers', { params })) });
  const invitations = useQuery({
    queryKey: apiKey('/v1/clubs/{clubId}/manager-invitations', params),
    queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/manager-invitations', { params })),
  });
  const onError = (e: unknown) => toast.error(errorMessage(e));
  const remove = useMutation({
    mutationFn: (userId: string) => unwrap(api().DELETE('/v1/clubs/{clubId}/managers/{userId}', { params: { path: { clubId, userId } } })),
    onSuccess: async () => {
      toast.success(m.clubManage.removed);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/managers') });
    },
    onError,
  });
  const revoke = useMutation({
    mutationFn: (invitationId: string) => unwrap(api().DELETE('/v1/clubs/{clubId}/manager-invitations/{invitationId}', { params: { path: { clubId, invitationId } } })),
    onSuccess: async () => {
      toast.success(m.clubManage.revoked);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/manager-invitations') });
    },
    onError,
  });

  return (
    <Page>
      <PageHeader title={m.clubManage.teamTitle} lead={m.clubManage.teamLead} />
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{m.clubManage.managers}</h2>
        <QueryView query={managers} skeleton={<ListSkeleton rows={2} />}>
          {(list) => (
            <ul className="flex flex-col gap-3">
              {list.data.map((person) => (
                <li key={person.userId} className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="team-member">
                  <div className="flex flex-wrap items-center gap-2">
                    <bdi className="font-semibold">{person.displayName}</bdi>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm">{m.admin.roles[person.role]}</span>
                    <span className="ms-auto text-sm text-muted-foreground">{f(m.clubManage.since, { time: fmt.date(person.since, { dateStyle: 'medium' }) })}</span>
                  </div>
                  {person.role === 'manager' ? (
                    <>
                      <ManagerPermissions clubId={clubId} userId={person.userId} name={person.displayName} initial={person.permissions} />
                      <ConfirmButton
                        trigger={
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm" className="self-start text-coral-ink" data-testid="team-remove">
                              {m.clubManage.remove}
                            </Button>
                          </AlertDialogTrigger>
                        }
                        title={f(m.clubManage.removeTitle, { name: person.displayName })}
                        body={m.clubManage.removeBody}
                        confirmLabel={m.clubManage.remove}
                        pending={remove.isPending}
                        onConfirm={() => remove.mutate(person.userId)}
                      />
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </section>
      <InviteForm clubId={clubId} />
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{m.clubManage.invitations}</h2>
        <QueryView query={invitations} skeleton={<ListSkeleton rows={2} />}>
          {(list) =>
            list.data.length === 0 ? (
              <EmptyBlock title={m.clubManage.invitationsEmpty} />
            ) : (
              <ul className="flex flex-col gap-2">
                {list.data.map((inv) => (
                  <li key={inv.id} className="flex flex-wrap items-center gap-2 rounded-[var(--hb-radius-l)] border border-border bg-card p-4" data-testid="team-invitation">
                    <bdi className="font-medium">{inv.email}</bdi>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm" data-testid="team-invitation-status">
                      {m.clubManage.invitationStatus[inv.status]}
                    </span>
                    <span className="basis-full text-sm text-muted-foreground">{inv.permissions.map((p) => catalog.permissions[p]).join(' · ')}</span>
                    {inv.status === 'pending' ? (
                      <>
                        <span className="ms-auto text-sm text-muted-foreground">{f(m.clubManage.expires, { time: fmt.date(inv.expiresAt) })}</span>
                        <ConfirmButton
                          trigger={
                            <AlertDialogTrigger asChild>
                              <Button variant="ghost" size="sm" data-testid="team-revoke">
                                {m.clubManage.revoke}
                              </Button>
                            </AlertDialogTrigger>
                          }
                          title={m.clubManage.revokeTitle}
                          body={m.clubManage.revokeBody}
                          confirmLabel={m.clubManage.revoke}
                          pending={revoke.isPending}
                          onConfirm={() => revoke.mutate(inv.id)}
                        />
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </section>
    </Page>
  );
}

function ManagerPermissions({ clubId, userId, name, initial }: { clubId: string; userId: string; name: string; initial: Permission[] }) {
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(initial);
  const changed = value.length !== initial.length || value.some((p) => !initial.includes(p));
  const save = useMutation({
    mutationFn: () => unwrap(api().PATCH('/v1/clubs/{clubId}/managers/{userId}', { params: { path: { clubId, userId } }, body: { permissions: value } })),
    onSuccess: (list) => {
      queryClient.setQueryData(apiKey('/v1/clubs/{clubId}/managers', { path: { clubId } }), list);
      toast.success(m.clubManage.permissionsSaved);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm text-muted-foreground">{f(m.clubManage.permissionsFor, { name })}</legend>
      <PermissionPicker value={value} onChange={setValue} testId="team-permissions" />
      {changed ? (
        <Button size="sm" className="self-start" disabled={save.isPending || value.length === 0} onClick={() => save.mutate()} data-testid="team-permissions-save">
          {m.clubManage.savePermissions}
        </Button>
      ) : null}
    </fieldset>
  );
}

function InviteForm({ clubId }: { clubId: string }) {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [permissions, setPermissions] = useState<Permission[]>(['bookings.manage', 'messaging']);
  const invite = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/clubs/{clubId}/manager-invitations', { params: { path: { clubId } }, body: { email: email.trim(), permissions } })),
    onSuccess: async () => {
      setEmail('');
      toast.success(m.clubManage.invited);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/manager-invitations') });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <section className="flex flex-col gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4">
      <h2 className="text-lg font-semibold">{m.clubManage.invite}</h2>
      <p className="text-sm text-muted-foreground">{m.clubManage.inviteLead}</p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          invite.mutate();
        }}
      >
        <Field>
          <FieldLabel htmlFor="invite-email">{m.clubManage.inviteEmail}</FieldLabel>
          <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" data-testid="team-invite-email" />
        </Field>
        <PermissionPicker value={permissions} onChange={setPermissions} testId="team-invite-permissions" />
        {permissions.length === 0 ? <p className="text-sm text-coral-ink">{m.clubManage.pickPermission}</p> : null}
        <Button type="submit" className="self-start" disabled={invite.isPending || permissions.length === 0 || !email.includes('@')} data-testid="team-invite-send">
          {m.clubManage.sendInvite}
        </Button>
      </form>
    </section>
  );
}
