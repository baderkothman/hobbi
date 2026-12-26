import { apiKey } from '@hobbi/api-client';
import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { getPublicActivity, seed } from '@/lib/public-api';
import { ActivityView } from './activity-view';

const excerpt = (text: string | null | undefined) => (text ? text.replace(/\s+/g, ' ').trim().slice(0, 160) : undefined);

/** P02: the activity page, server-rendered for sharing and search with anonymous data (FD-02). */
export async function generateMetadata({ params }: PageProps<'/[lang]/activities/[activityId]'>): Promise<Metadata> {
  const { lang, activityId } = await params;
  const activity = await getPublicActivity(activityId);
  if (!activity) return {};
  const description = excerpt(activity.description) ?? `${activity.club.name} · ${activity.location?.city ?? ''}`.trim();
  return {
    title: activity.title,
    description,
    alternates: { canonical: `/${lang}/activities/${activityId}`, languages: { en: `/en/activities/${activityId}`, ar: `/ar/activities/${activityId}` } },
    openGraph: { type: 'website', title: activity.title, description, siteName: 'Hobbi', locale: lang === 'ar' ? 'ar' : 'en' },
  };
}

export default async function ActivityPage({ params }: PageProps<'/[lang]/activities/[activityId]'>) {
  // Per request: the client view reads the clock (session times), which a static prerender may not.
  await connection();
  const { activityId } = await params;
  const activity = await getPublicActivity(activityId);
  return (
    <HydrationBoundary state={seed([{ key: apiKey('/v1/activities/{activityId}', { path: { activityId } }), data: activity }])}>
      <ActivityView />
    </HydrationBoundary>
  );
}
