import { unwrap } from '@hobbi/api-client';
import { categoryName } from '@hobbi/i18n';
import type { Metadata } from 'next';
import Link from 'next/link';
import { lang } from 'next/root-params';
import { connection } from 'next/server';
import { ActivityCard, Page } from '@/components/kit';
import { buttonVariants } from '@/components/ui/button';
import { isLocale, messages } from '@/i18n';
import { publicApi } from '@/lib/public-api';
import { SignedInHome } from './signed-in-home';

export async function generateMetadata(): Promise<Metadata> {
  const l = await lang();
  const m = isLocale(l) ? messages[l] : messages.en;
  return {
    title: { absolute: `Hobbi · ${m.discover.heroTitle}` },
    description: m.publicHome.description,
    alternates: { canonical: `/${l}`, languages: { en: '/en', ar: '/ar' } },
    openGraph: { type: 'website', title: m.discover.heroTitle, description: m.publicHome.description, siteName: 'Hobbi', locale: l === 'ar' ? 'ar' : 'en' },
  };
}

/**
 * P01: the public home, server-rendered with anonymous data (FD-02): categories and upcoming
 * activities. Rendered per request (never at build time, when the API may be down); if the API
 * cannot be reached the page still renders, without the lists. Signed-in accounts go to their home.
 */
export default async function PublicHome() {
  await connection();
  const l = await lang();
  const locale = isLocale(l) ? l : 'en';
  const m = messages[locale];
  const api = publicApi();
  const [categories, activities] = await Promise.all([
    unwrap(api.GET('/v1/categories')).catch(() => null),
    unwrap(api.GET('/v1/activities', { params: { query: { limit: 12, sort: 'soonest', hasAvailability: 'true' } } })).catch(() => null),
  ]);
  return (
    <Page wide>
      <SignedInHome />
      <section className="flex flex-col gap-3 pt-2">
        <h1 className="text-3xl font-semibold md:text-4xl">{m.discover.heroTitle}</h1>
        <p className="max-w-[60ch] text-lg text-muted-foreground">{m.discover.heroLead}</p>
        <div className="flex flex-wrap gap-3">
          <Link href={`/${locale}/discover`} className={buttonVariants({ size: 'lg' })} data-testid="home-browse">
            {m.discover.browse}
          </Link>
          <Link href={`/${locale}/clubs`} className={buttonVariants({ size: 'lg', variant: 'secondary' })}>
            {m.publicHome.findClubs}
          </Link>
        </div>
      </section>
      {categories ? (
        <section className="flex flex-col gap-3" aria-labelledby="home-categories">
          <h2 id="home-categories" className="text-xl font-semibold">
            {m.publicHome.categories}
          </h2>
          <ul className="flex flex-wrap gap-2" data-testid="home-categories">
            {categories.data.map((c) => (
              <li key={c.id}>
                <Link href={`/${locale}/discover?category=${c.id}`} className="flex min-h-10 items-center rounded-full border border-border bg-card px-4 text-sm font-medium hover:bg-muted">
                  {categoryName(locale, c.slug, c.name)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="flex flex-col gap-3" aria-labelledby="home-upcoming">
        <h2 id="home-upcoming" className="text-xl font-semibold">
          {m.publicHome.upcoming}
        </h2>
        {activities ? (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="home-activities">
            {activities.data.map((a) => (
              <li key={a.id}>
                <ActivityCard activity={a} href={`/${locale}/activities/${a.id}`} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{m.publicHome.unavailable}</p>
        )}
        <Link href={`/${locale}/discover`} className="self-start text-sm font-medium underline-offset-4 hover:underline">
          {m.publicHome.seeAll}
        </Link>
      </section>
    </Page>
  );
}
