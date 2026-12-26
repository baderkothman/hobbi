'use client';

import Link from 'next/link';
import { apiKey, flattenPages, nextCursor, unwrap } from '@hobbi/api-client';
import { toast } from 'sonner';
import { categoryName } from '@hobbi/i18n';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { SearchIcon } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { cn } from 'cn';
import { ActivityCard, EmptyBlock, ListSkeleton, LoadMore, Page } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCategories } from '@/features/club/hooks';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type When = 'any' | 'today' | 'weekend' | 'week';

function range(when: When): { from?: string; to?: string } {
  const now = new Date();
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (when === 'today') {
    const end = day(now);
    end.setDate(end.getDate() + 1);
    return { from: now.toISOString(), to: end.toISOString() };
  }
  if (when === 'weekend') {
    const sat = day(now);
    sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7));
    const mon = new Date(sat);
    mon.setDate(mon.getDate() + 2);
    return { from: (sat > now ? sat : now).toISOString(), to: mon.toISOString() };
  }
  if (when === 'week') {
    const end = day(now);
    end.setDate(end.getDate() + 7);
    return { from: now.toISOString(), to: end.toISOString() };
  }
  return {};
}

/**
 * E01 + E02. Categories and a few date chips up front; the rest one step away (UX law 2). Filters
 * live in the URL so back, forward and sharing restore them. Signed-in explorers also get
 * recommendations.
 */
export default function DiscoverPage() {
  const { m, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const me = useMe();
  const categories = useCategories();
  const q = params.get('q') ?? '';
  const categoryId = params.get('category') ?? undefined;
  const when = (['today', 'weekend', 'week'].includes(params.get('when') ?? '') ? params.get('when') : 'any') as When;
  const free = params.get('free') === '1';
  const available = params.get('available') === '1';
  // "Near me": coordinates rounded to ~1 km so a shared link doesn't pinpoint anyone (G-17 interim).
  const nearParam = params.get('near')?.split(',').map(Number);
  const near = nearParam && nearParam.length === 2 && nearParam.every((n) => Number.isFinite(n)) ? { lat: nearParam[0]!, lng: nearParam[1]! } : null;
  const [locating, setLocating] = useState(false);
  const [text, setText] = useState(q);
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    // Back/forward changed the query: show it in the box (state adjusted during render, not in an effect).
    setShownQ(q);
    setText(q);
  }
  const [more, setMore] = useState(free || available || !!near);

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const query = {
    ...(q.length >= 2 ? { q } : {}),
    ...(categoryId ? { categoryId: [categoryId] } : {}),
    ...range(when),
    ...(free ? { free: 'true' } : {}),
    ...(available ? { hasAvailability: 'true' } : {}),
    ...(near ? { lat: near.lat, lng: near.lng, radiusKm: 25 } : {}),
  };
  const results = useInfiniteQuery({
    queryKey: apiKey('/v1/activities', { query }),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/activities', { params: { query: { ...query, cursor: pageParam, limit: 20 } } })),
    getNextPageParam: nextCursor,
  });
  const isExplorer = me.data?.accountType === 'explorer';
  const recommended = useQuery({
    queryKey: apiKey('/v1/activities/recommended'),
    queryFn: () => unwrap(api().GET('/v1/activities/recommended', { params: { query: { limit: 6 } } })),
    enabled: isExplorer,
  });
  const filtered = Boolean(q || categoryId || when !== 'any' || free || available || near);
  const toggleNear = () => {
    if (near) return setParam({ near: null });
    if (!navigator.geolocation) return toast.error(m.discover.locationUnavailable);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setParam({ near: `${p.coords.latitude.toFixed(2)},${p.coords.longitude.toFixed(2)}` });
      },
      () => {
        setLocating(false);
        toast.error(m.discover.locationUnavailable);
      },
      { maximumAge: 300_000, timeout: 15_000 },
    );
  };
  const list = flattenPages(results.data?.pages);

  const chip = (active: boolean, label: string, onClick: () => void, style?: React.CSSProperties) => (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={style}
      className={cn(
        'inline-flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
      )}
    >
      {label}
    </button>
  );

  return (
    <Page wide>
      {!me.data ? (
        <section className="flex flex-col gap-2 pt-2">
          <h1 className="text-3xl font-semibold md:text-4xl">{m.discover.heroTitle}</h1>
          <p className="max-w-[60ch] text-lg text-muted-foreground">{m.discover.heroLead}</p>
        </section>
      ) : (
        <h1 className="text-2xl font-semibold md:text-3xl">{m.discover.title}</h1>
      )}
      <Link href={`/${locale}/clubs`} className="-mt-3 self-start text-sm font-medium underline-offset-4 hover:underline" data-testid="discover-clubs">
        {m.explore.findClubs}
      </Link>
      <form
        role="search"
        className="glass glass-regular flex items-center gap-2 rounded-full p-1.5 ps-4"
        onSubmit={(e) => {
          e.preventDefault();
          setParam({ q: text.trim() || null });
        }}
      >
        <SearchIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <label htmlFor="discover-q" className="sr-only">
          {m.discover.search}
        </label>
        <Input id="discover-q" name="q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={m.discover.searchPlaceholder} className="h-10 flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0" />
        <Button type="submit" size="sm">
          {m.discover.search}
        </Button>
      </form>
      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={m.editor.category}>
        {chip(!categoryId, m.discover.all, () => setParam({ category: null }))}
        {(categories.data?.data ?? []).map((c) =>
          chip(categoryId === c.id, categoryName(locale, c.slug, c.name), () => setParam({ category: categoryId === c.id ? null : c.id })),
        )}
      </div>
      <div className="flex flex-wrap gap-2" role="group">
        {(['today', 'weekend', 'week'] as const).map((w) => chip(when === w, m.discover[w], () => setParam({ when: when === w ? null : w })))}
        {chip(more, m.discover.moreFilters, () => setMore((v) => !v))}
      </div>
      {more ? (
        <div className="flex flex-wrap gap-2">
          {chip(free, m.discover.freeOnly, () => setParam({ free: free ? null : '1' }))}
          {chip(available, m.discover.available, () => setParam({ available: available ? null : '1' }))}
          {chip(!!near, locating ? m.discover.locating : m.discover.near, toggleNear)}
        </div>
      ) : null}

      {isExplorer && !filtered && (recommended.data?.data.length ?? 0) > 0 ? (
        <section className="flex flex-col gap-3" aria-labelledby="for-you">
          <h2 id="for-you" className="text-lg font-semibold">
            {m.discover.forYou}
          </h2>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {recommended.data!.data.map((a) => (
              <ActivityCard key={a.id} activity={a} href={`/${locale}/activities/${a.id}`} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="results">
        <h2 id="results" className="text-lg font-semibold">
          {filtered ? m.discover.title : m.discover.soon}
        </h2>
        {results.isPending ? (
          <ListSkeleton />
        ) : results.isError ? (
          <ErrorState error={results.error} onRetry={() => void results.refetch()} />
        ) : list.length === 0 ? (
          <EmptyBlock
            title={m.discover.empty}
            body={m.discover.emptyBody}
            action={
              filtered ? (
                <Button variant="secondary" onClick={() => router.replace(pathname)}>
                  {m.discover.clear}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {list.map((a) => (
              <ActivityCard key={a.id} activity={a} href={`/${locale}/activities/${a.id}`} />
            ))}
          </div>
        )}
        <LoadMore query={results} />
      </section>
    </Page>
  );
}
