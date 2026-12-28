import type { Locale } from './index.js';

/**
 * Areas an explorer can search near without sharing their location (UI-UX plan P1.2). There is no
 * geocoder (G-17), so each area is a fixed centre point searched with `lat`/`lng`/`radiusKm`.
 * Hobbi launches in Lebanon: Beirut first, then the main cities from north to south, then the Bekaa.
 * Discover searches 25 km around the chosen centre, so nearby towns (Baabda, Aley, Broummana) fall
 * under Beirut or Jounieh. Ids appear in shared links (`?area=`), so keep them stable.
 */
export const searchAreas = [
  { id: 'beirut', en: 'Beirut', ar: 'بيروت', lat: 33.8938, lng: 35.5018 },
  { id: 'tripoli', en: 'Tripoli', ar: 'طرابلس', lat: 34.4367, lng: 35.8497 },
  { id: 'batroun', en: 'Batroun', ar: 'البترون', lat: 34.2553, lng: 35.6581 },
  { id: 'byblos', en: 'Byblos (Jbeil)', ar: 'جبيل', lat: 34.123, lng: 35.6519 },
  { id: 'jounieh', en: 'Jounieh', ar: 'جونيه', lat: 33.9808, lng: 35.6178 },
  { id: 'sidon', en: 'Sidon (Saida)', ar: 'صيدا', lat: 33.5571, lng: 35.3729 },
  { id: 'nabatieh', en: 'Nabatieh', ar: 'النبطية', lat: 33.3772, lng: 35.4836 },
  { id: 'tyre', en: 'Tyre (Sour)', ar: 'صور', lat: 33.2705, lng: 35.2038 },
  { id: 'zahle', en: 'Zahle', ar: 'زحلة', lat: 33.8463, lng: 35.902 },
  { id: 'baalbek', en: 'Baalbek', ar: 'بعلبك', lat: 34.0047, lng: 36.211 },
] as const;

export type SearchArea = (typeof searchAreas)[number];

export function searchArea(id: string | null | undefined): SearchArea | undefined {
  return searchAreas.find((a) => a.id === id);
}

export function areaName(locale: Locale, area: SearchArea): string {
  return area[locale];
}
