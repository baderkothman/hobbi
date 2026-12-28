'use client';

import Link from 'next/link';
import { apiKey, flattenPages, nextCursor, participationAction, unwrap } from '@hobbi/api-client';
import { areaName, categoryName, searchArea, searchAreas } from '@hobbi/i18n';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ChevronRightIcon, MapPinIcon, NavigationIcon, SearchIcon, SlidersHorizontalIcon, UsersIcon, XIcon } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { cn } from 'cn';
import { ActivityCard, EmptyBlock, ListSkeleton, LoadMore, Page } from '@/components/kit';
import { ErrorState } from '@/components/states';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useCategories } from '@/features/club/hooks';
import { ParticipationBadge, useParticipation } from '@/features/participation';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type When = 'any' | 'today' | 'weekend' | 'week';
type Summary = { id: string; nextSession: { id: string; availableSeats: number } | null };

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
 * E01 + E02. Search first; filters in a rail on wide screens and a sheet on narrow ones, with every
 * applied filter shown as a removable chip (UI-UX plan P1.3). Filters live in the URL so back,
 * forward and sharing restore them. "Near me" asks for the position only when tapped; if it isn't
 * available, the person picks their profile area or a city instead (P1.2, no geocoder: G-17).
 */
export default function DiscoverPage() {
  const { m, f, locale, dir } = useI18n();
  const d = m.discover;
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
  // Coordinates rounded to ~1 km so a shared link doesn't pinpoint anyone (G-17 interim).
  const nearParam = params.get('near')?.split(',').map(Number);
  const near = nearParam && nearParam.length === 2 && nearParam.every((n) => Number.isFinite(n)) ? { lat: nearParam[0]!, lng: nearParam[1]! } : null;
  const areaParam = params.get('area');
  const city = searchArea(areaParam);
  const point = near ?? (city ? { lat: city.lat, lng: city.lng } : null);
  const sort: 'distance' | 'soonest' = point && params.get('sort') === 'distance' ? 'distance' : 'soonest';
  const [locating, setLocating] = useState(false);
  const [locationOff, setLocationOff] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [text, setText] = useState(q);
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    // Back/forward changed the query: show it in the box (state adjusted during render, not in an effect).
    setShownQ(q);
    setText(q);
  }

  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const s = next.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const query = {
    ...(q.length >= 2 ? { q } : {}),
    ...(categoryId ? { categoryId: [categoryId] } : {}),
    ...range(when),
    ...(free ? { free: 'true' } : {}),
    ...(available ? { hasAvailability: 'true' } : {}),
    ...(point ? { lat: point.lat, lng: point.lng, radiusKm: 25, sort } : {}),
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
  const list = flattenPages(results.data?.pages);
  const picks = recommended.data?.data ?? [];
  // Picks and the paginated results are separate groups, so "Load more" only adds a batch.
  const nextIds = (xs: readonly { nextSession?: { id: string } | null }[]) => xs.flatMap((a) => (a.nextSession ? [a.nextSession.id] : []));
  const mine = useParticipation(nextIds(picks), nextIds(list));
  const status = (a: Summary) => {
    if (!a.nextSession) return undefined;
    const s = participationAction({ availableSeats: a.nextSession.availableSeats }, mine.get(a.nextSession.id));
    return s.badge ? <ParticipationBadge state={s} /> : undefined;
  };

  const profileArea = me.data?.location ? { lat: Math.round(me.data.location.lat * 100) / 100, lng: Math.round(me.data.location.lng * 100) / 100 } : null;
  const toggleNear = () => {
    if (near && !areaParam) return setParam({ near: null, sort: null });
    if (!navigator.geolocation) return setLocationOff(true);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setLocationOff(false);
        setParam({ near: `${p.coords.latitude.toFixed(2)},${p.coords.longitude.toFixed(2)}`, area: null });
      },
      () => {
        setLocating(false);
        setLocationOff(true);
      },
      { maximumAge: 300_000, timeout: 15_000 },
    );
  };
  const pickArea = (value: string) => {
    setLocationOff(false);
    if (value === 'mine' && profileArea) return setParam({ near: `${profileArea.lat.toFixed(2)},${profileArea.lng.toFixed(2)}`, area: 'mine' });
    if (value === 'any') return setParam({ near: null, area: null, sort: null });
    setParam({ near: null, area: value });
  };
  const areaValue = areaParam === 'mine' && near ? 'mine' : city ? city.id : near ? 'near' : 'any';
  const myAreaLabel = me.data?.city ? f(d.myAreaCity, { city: me.data.city }) : d.myArea;
  const areaLabel = areaValue === 'mine' ? myAreaLabel : city ? areaName(locale, city) : null;

  const categoryLabel = (id: string) => {
    const c = categories.data?.data.find((x) => x.id === id);
    return c ? categoryName(locale, c.slug, c.name) : '…';
  };
  const applied: { key: string; label: string; clear: Record<string, null> }[] = [
    ...(q ? [{ key: 'q', label: f(d.query, { q }), clear: { q: null } }] : []),
    ...(categoryId ? [{ key: 'category', label: categoryLabel(categoryId), clear: { category: null } }] : []),
    ...(when !== 'any' ? [{ key: 'when', label: d[when], clear: { when: null } }] : []),
    ...(free ? [{ key: 'free', label: d.freeOnly, clear: { free: null } }] : []),
    ...(available ? [{ key: 'available', label: d.available, clear: { available: null } }] : []),
    ...(point ? [{ key: 'area', label: areaLabel ? f(d.nearArea, { area: areaLabel }) : d.near, clear: { near: null, area: null, sort: null } }] : []),
  ];
  const filterCount = applied.filter((a) => a.key !== 'q').length;

  const chip = (active: boolean, label: string, onClick: () => void, testId?: string) => (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
      )}
    >
      {label}
    </button>
  );
  const group = (label: string, children: React.ReactNode) => (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );

  const areaPicker = (id: string) => (
    <Select value={areaValue === 'near' ? 'any' : areaValue} onValueChange={pickArea}>
      <SelectTrigger id={id} className="min-h-10 w-full" aria-label={d.chooseCity} data-testid="discover-area">
        <SelectValue placeholder={d.chooseCity} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="any">{d.anywhere}</SelectItem>
          {profileArea ? <SelectItem value="mine">{myAreaLabel}</SelectItem> : null}
          {searchAreas.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {areaName(locale, a)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const filters = (where: 'rail' | 'sheet') => (
    <div className="flex flex-col gap-5">
      {group(
        d.when,
        (['any', 'today', 'weekend', 'week'] as const).map((w) => (
          <span key={w}>{chip(when === w, w === 'any' ? d.anyTime : d[w], () => setParam({ when: w === 'any' ? null : w }))}</span>
        )),
      )}
      {group(
        d.area,
        <>
          {chip(!!near && !areaParam, locating ? d.locating : d.near, toggleNear)}
          <div className="w-full">{areaPicker(`discover-area-${where}`)}</div>
        </>,
      )}
      {group(d.price, chip(free, d.freeOnly, () => setParam({ free: free ? null : '1' })))}
      {group(d.availability, chip(available, d.available, () => setParam({ available: available ? null : '1' })))}
      {group(
        d.category,
        <>
          {chip(!categoryId, d.all, () => setParam({ category: null }))}
          {(categories.data?.data ?? []).map((c) => (
            <span key={c.id}>{chip(categoryId === c.id, categoryName(locale, c.slug, c.name), () => setParam({ category: categoryId === c.id ? null : c.id }))}</span>
          ))}
        </>,
      )}
    </div>
  );

  const filtered = applied.length > 0;
  return (
    <Page wide>
      {!me.data ? (
        <section className="flex flex-col gap-2 pt-2">
          <h1 className="text-3xl font-semibold md:text-4xl">{d.heroTitle}</h1>
          <p className="max-w-[60ch] text-lg text-muted-foreground">{d.heroLead}</p>
        </section>
      ) : (
        <h1 className="text-2xl font-semibold md:text-3xl">{d.title}</h1>
      )}
      <form
        role="search"
        className="flex items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setParam({ q: text.trim() || null });
        }}
      >
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <label htmlFor="discover-q" className="sr-only">
            {d.search}
          </label>
          <Input id="discover-q" name="q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={d.searchPlaceholder} className="h-12 bg-surface ps-12" />
        </div>
        <Button type="submit" size="lg" className="h-12 px-6">
          {d.search}
        </Button>
      </form>

      {/* Stitch W02: categories as one row of quick chips; the full set of filters opens in a sheet. */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label={d.category}>
        {chip(!categoryId, d.all, () => setParam({ category: null }))}
        {(categories.data?.data ?? []).map((c) => (
          <span key={c.id} className="contents">
            {chip(categoryId === c.id, categoryName(locale, c.slug, c.name), () => setParam({ category: categoryId === c.id ? null : c.id }))}
          </span>
        ))}
      </div>

      <Link
        href={`/${locale}/clubs`}
        className="flex items-center gap-4 rounded-[var(--hb-radius-l)] border border-border bg-surface p-4 transition-colors hover:bg-muted"
        data-testid="discover-clubs"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-[var(--hb-radius-m)] bg-teal-soft text-accent-strong">
          <UsersIcon className="size-5" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">{m.explore.findClubs}</span>
          <span className="text-sm text-muted-foreground">{m.explore.clubsLead}</span>
        </span>
        <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden />
      </Link>

        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setSheet(true)} data-testid="discover-filters">
              <SlidersHorizontalIcon data-icon="inline-start" aria-hidden />
              {filterCount ? f(d.filtersCount, { n: filterCount }) : d.filters}
            </Button>
            <Button variant="secondary" aria-pressed={!!near && !areaParam} onClick={toggleNear} className={cn(!!near && !areaParam && 'border-primary bg-teal-soft text-accent-strong')}>
              <NavigationIcon data-icon="inline-start" aria-hidden />
              {locating ? d.locating : d.near}
            </Button>
            {point ? (
              <div className="ms-auto flex items-center gap-2">
                <label htmlFor="discover-sort" className="text-sm text-muted-foreground">
                  {d.sort}
                </label>
                <Select value={sort} onValueChange={(v) => setParam({ sort: v === 'distance' ? 'distance' : null })}>
                  <SelectTrigger id="discover-sort" className="min-h-10 w-40" data-testid="discover-sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="soonest">{d.sortSoonest}</SelectItem>
                      <SelectItem value="distance">{d.sortNearest}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          {filtered ? (
            <ul className="flex flex-wrap items-center gap-2" aria-label={d.applied} data-testid="applied-filters">
              {applied.map((a) => (
                <li key={a.key}>
                  <button
                    type="button"
                    onClick={() => setParam(a.clear)}
                    aria-label={f(d.remove, { label: a.label })}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-teal-100 bg-teal-soft pe-2 ps-3 text-sm font-medium text-accent-strong hover:bg-teal-100"
                  >
                    {a.key === 'area' ? <MapPinIcon className="size-3.5" aria-hidden /> : null}
                    <bdi>{a.label}</bdi>
                    <XIcon className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
              <li>
                <Button variant="ghost" size="sm" onClick={() => router.replace(pathname, { scroll: false })} data-testid="discover-clear">
                  {d.clearAll}
                </Button>
              </li>
            </ul>
          ) : null}

          {locationOff ? (
            <Alert data-testid="location-off">
              <MapPinIcon aria-hidden />
              <AlertTitle>{d.locOffTitle}</AlertTitle>
              <AlertDescription className="flex flex-col gap-3">
                <span>{d.locOffBody}</span>
                <div className="flex flex-wrap gap-2">
                  {profileArea ? (
                    <Button size="sm" onClick={() => pickArea('mine')} data-testid="use-my-area">
                      {myAreaLabel}
                    </Button>
                  ) : null}
                  <div className="w-56">{areaPicker('discover-area-fallback')}</div>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          {isExplorer && !filtered && picks.length > 0 ? (
            <section className="flex flex-col gap-3" aria-labelledby="for-you">
              <h2 id="for-you" className="text-xl font-semibold">
                {d.forYou}
              </h2>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {picks.map((a) => (
                  <ActivityCard key={a.id} activity={a} href={`/${locale}/activities/${a.id}`} status={status(a)} />
                ))}
              </div>
            </section>
          ) : null}

          <section className="flex flex-col gap-3" aria-labelledby="results">
            <h2 id="results" className="text-xl font-semibold">
              {filtered ? d.title : d.soon}
            </h2>
            {results.isPending ? (
              <ListSkeleton />
            ) : results.isError ? (
              <ErrorState error={results.error} onRetry={() => void results.refetch()} />
            ) : list.length === 0 ? (
              <EmptyBlock
                title={d.empty}
                body={d.emptyBody}
                action={
                  filtered ? (
                    <Button variant="secondary" onClick={() => router.replace(pathname)}>
                      {d.clear}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((a) => (
                  <ActivityCard key={a.id} activity={a} href={`/${locale}/activities/${a.id}`} status={status(a)} />
                ))}
              </div>
            )}
            <LoadMore query={results} />
          </section>
        </div>

      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side={dir === 'rtl' ? 'left' : 'right'} className="surface surface-raised flex w-full flex-col gap-4 overflow-y-auto p-6 sm:max-w-md">
          <SheetHeader className="p-0">
            <SheetTitle>{d.filters}</SheetTitle>
          </SheetHeader>
          {filters('sheet')}
          <SheetFooter className="flex-row gap-2 p-0">
            <Button variant="ghost" onClick={() => router.replace(q ? `${pathname}?q=${encodeURIComponent(q)}` : pathname, { scroll: false })}>
              {d.clearAll}
            </Button>
            <Button className="flex-1" onClick={() => setSheet(false)} data-testid="discover-show-results">
              {d.showResults}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </Page>
  );
}
