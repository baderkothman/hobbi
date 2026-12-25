'use client';

import { unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ListSkeleton, Page, PageHeader } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { useCategories } from '@/features/club/hooks';
import { api, meKey, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const MAX = 20;

/**
 * A06: interests, up to 20 categories (BR-ACC-10), replaced as a set. Shown after an explorer
 * registers and from E22; it can be skipped. `next` is an in-app path to continue to.
 */
export default function Interests() {
  const { m, f, locale, errorMessage } = useI18n();
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const me = useMe();
  const categories = useCategories();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(me.data?.interests.map((c) => c.id) ?? []);
  const nextParam = search.get('next');
  const next = nextParam && nextParam.startsWith(`/${locale}/`) && !nextParam.startsWith('//') ? nextParam : `/${locale}/discover`;
  const save = useMutation({
    mutationFn: () => unwrap(api().PUT('/v1/me/interests', { body: { categoryIds: [...selected] } })),
    onSuccess: async () => {
      toast.success(m.explore.interestsSaved);
      await queryClient.invalidateQueries({ queryKey: meKey });
      router.replace(next);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const toggle = (id: string) => {
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else if (s.size < MAX) s.add(id);
    else return toast.error(m.explore.tooMany);
    setPicked(s);
  };
  return (
    <Page>
      <PageHeader title={m.explore.interestsTitle} lead={m.explore.interestsLead} />
      {categories.isPending || me.isPending ? (
        <ListSkeleton rows={3} />
      ) : categories.isError ? (
        <ErrorState error={categories.error} onRetry={() => void categories.refetch()} />
      ) : (
        <>
          <ul className="flex flex-wrap gap-2" aria-label={m.explore.interests}>
            {(categories.data?.data ?? []).map((c) => {
              const on = selected.has(c.id);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(c.id)}
                    className={`flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}
                    data-testid={`interest-${c.slug}`}
                  >
                    {on ? <CheckIcon className="size-4" aria-hidden /> : null}
                    {categoryName(locale, c.slug, c.name)}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {f(m.explore.selected, { n: String(selected.size) })}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => save.mutate()} disabled={save.isPending} data-testid="interests-save">
              {m.explore.continue}
            </Button>
            <Button variant="ghost" onClick={() => router.replace(next)} data-testid="interests-skip">
              {m.explore.skip}
            </Button>
          </div>
        </>
      )}
    </Page>
  );
}
