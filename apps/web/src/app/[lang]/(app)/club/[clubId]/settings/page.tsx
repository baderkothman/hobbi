'use client';

import { apiKey, unwrap, type components } from '@hobbi/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import { Page, PageHeader, QueryView } from '@/components/kit';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Mode = components['schemas']['MembershipMode'];
const MODES: Mode[] = ['open', 'approval'];

/** C26: club settings; today the community's membership mode (`open` joins at once, `approval` goes to C14). Saved on change. */
export default function ClubSettings() {
  const { clubId } = useParams<{ clubId: string }>();
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const params = { path: { clubId } };
  const key = apiKey('/v1/clubs/{clubId}/settings', params);
  const settings = useQuery({ queryKey: key, queryFn: () => unwrap(api().GET('/v1/clubs/{clubId}/settings', { params })) });
  const update = useMutation({
    mutationFn: (membershipMode: Mode) => unwrap(api().PATCH('/v1/clubs/{clubId}/settings', { params, body: { membershipMode } })),
    onSuccess: async (s) => {
      queryClient.setQueryData(key, s);
      toast.success(m.clubManage.settingsSaved);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}', params) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Page>
      <PageHeader title={m.clubManage.settingsTitle} lead={m.clubManage.settingsLead} />
      <QueryView query={settings}>
        {(s) => (
          <fieldset className="flex flex-col gap-3" disabled={update.isPending}>
            <legend className="mb-2 font-semibold">{m.clubManage.membershipMode}</legend>
            {MODES.map((mode) => (
              <label
                key={mode}
                className="flex cursor-pointer items-start gap-3 rounded-[var(--hb-radius-l)] border border-border bg-card p-4 has-[:checked]:border-primary"
                data-testid={`club-mode-${mode}`}
              >
                <input
                  type="radio"
                  name="membershipMode"
                  className="mt-1 size-4 accent-[var(--primary)]"
                  checked={s.membershipMode === mode}
                  onChange={() => update.mutate(mode)}
                />
                <span className="flex flex-col">
                  <span className="font-medium">{m.clubManage.modes[mode].label}</span>
                  <span className="text-sm text-muted-foreground">{m.clubManage.modes[mode].body}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </QueryView>
    </Page>
  );
}
