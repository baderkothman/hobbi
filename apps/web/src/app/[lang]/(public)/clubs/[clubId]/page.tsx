import { apiKey } from '@hobbi/api-client';
import { HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { getPublicClub, seed } from '@/lib/public-api';
import { ClubView } from './club-view';

/** P03: the club page, server-rendered for sharing and search with anonymous data (FD-02). */
export async function generateMetadata({ params }: PageProps<'/[lang]/clubs/[clubId]'>): Promise<Metadata> {
  const { lang, clubId } = await params;
  const club = await getPublicClub(clubId);
  if (!club) return {};
  const description = club.description ? club.description.replace(/\s+/g, ' ').trim().slice(0, 160) : undefined;
  return {
    title: club.name,
    description,
    alternates: { canonical: `/${lang}/clubs/${clubId}`, languages: { en: `/en/clubs/${clubId}`, ar: `/ar/clubs/${clubId}` } },
    openGraph: { type: 'profile', title: club.name, description, siteName: 'Hobbi', locale: lang === 'ar' ? 'ar' : 'en' },
  };
}

export default async function ClubPage({ params }: PageProps<'/[lang]/clubs/[clubId]'>) {
  // Per request: the client view reads the clock (session times), which a static prerender may not.
  await connection();
  const { clubId } = await params;
  const club = await getPublicClub(clubId);
  return (
    <HydrationBoundary state={seed([{ key: apiKey('/v1/clubs/{clubId}', { path: { clubId } }), data: club }])}>
      <ClubView />
    </HydrationBoundary>
  );
}
