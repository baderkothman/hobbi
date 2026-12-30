/**
 * Hobbi design tokens.
 *
 * Supplied values (brand palette, neutrals, 8 category pairs, fonts, type scale, radii, shadows,
 * easing, gutter, tab bar) come from the approved design system (`hobbi-handoff/design/tokens.json`).
 * Extensions approved in FD-05 (DECISIONS.md Part C): dark theme, spacing, weights and line
 * heights, motion durations, status styles, 4 category pairs, z-index.
 * FD-15 (2026-12-28): solid surfaces, no glass materials. FD-16 (2026-12-30): the look follows the
 * Hobbi prototype (claude.ai artifact "Hobbi prototype"): cool green-grey neutrals, teal #00695F as
 * the one accent, yellow only for waiting states, blue for waitlist and scheduled states, Schibsted
 * Grotesk headings over Inter, 10 px controls and 14 px cards, hairlines instead of shadows.
 *
 * This module is the single source: web consumes the generated `tokens.css`, native consumes the
 * typed `themes` object. No component may hardcode a colour.
 */

/** Brand palette (FD-16). The logo keeps its own supplied colours. */
export const brand = {
  teal: '#00695F',
  tealDark: '#00524A',
  teal100: '#CFE6DF',
  teal50: '#E1EFEB',
  coral: '#FF8066',
  coralInk: '#9E321C',
  coral100: '#F9E2DC',
  yellow: '#F2B33D',
  yellowInk: '#6A4700',
  yellow100: '#FBEED2',
  blueInk: '#224D9C',
  blue100: '#E3EAF7',
  mint: '#F4FAF7',
  forest: '#203832',
  forest2: '#2D4A43',
  forest3: '#41615A',
} as const;

/** API category slugs (apps/api/drizzle/0002_seed_category_catalogue.sql). */
export const categorySlugs = [
  'sports',
  'outdoors',
  'fitness',
  'dance',
  'music',
  'arts-crafts',
  'food-drink',
  'games',
  'learning',
  'technology',
  'social',
  'volunteering',
] as const;
export type CategorySlug = (typeof categorySlugs)[number];

/**
 * Category colour pairs `[background, ink]` for light mode. Eight are supplied (mapped to API slugs:
 * arts → arts-crafts, gaming → games, wellness → fitness, workshops → learning); four are new (FD-05).
 */
export const categoryLight: Record<CategorySlug, readonly [bg: string, ink: string]> = {
  sports: ['#CFEAE6', '#06594F'],
  outdoors: ['#E4EDC8', '#44591A'],
  fitness: ['#D5F0E3', '#0E5C45'],
  dance: ['#F6DDF7', '#6E2A78'],
  music: ['#E3DDF9', '#4A3596'],
  'arts-crafts': ['#FFD9D0', '#8E2F1C'],
  'food-drink': ['#FCE3CF', '#7A3E0E'],
  games: ['#D9E6FB', '#234E9B'],
  learning: ['#FFECC2', '#6E4C00'],
  technology: ['#DCE3F0', '#2E3F66'],
  social: ['#FBDDEA', '#8A2453'],
  volunteering: ['#DDEFF6', '#1F5670'],
};

export type ThemeName = 'light' | 'dark';

/** Semantic colour roles. Every component colour comes from one of these. */
export interface ThemeColors {
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  /** Secondary text. Only on `bg`, `surface` or `surface2`. */
  muted: string;
  line: string;
  lineStrong: string;
  primary: string;
  primaryHover: string;
  onPrimary: string;
  /** Links and accented text on `bg`/`surface`. */
  accentText: string;
  /** Accented text on tinted fills (`tealSoft`, `teal100`). */
  accentTextStrong: string;
  tealSoft: string;
  teal100: string;
  coral: string;
  coralInk: string;
  coralSoft: string;
  yellow: string;
  onYellow: string;
  yellowInk: string;
  yellowSoft: string;
  greySoft: string;
  greyInk: string;
  /** Waitlist and scheduled states: text on `blueSoft`. */
  blueInk: string;
  blueSoft: string;
  focus: string;
  scrim: string;
}

export const themes: Record<ThemeName, ThemeColors> = {
  light: {
    bg: '#F4F5F3',
    surface: '#FFFFFF',
    surface2: '#ECEFEC',
    ink: '#121816',
    muted: '#56625E',
    line: '#DFE3E0',
    lineStrong: '#7D8985',
    primary: brand.teal,
    primaryHover: brand.tealDark,
    onPrimary: '#FFFFFF',
    accentText: brand.teal,
    accentTextStrong: brand.tealDark,
    tealSoft: brand.teal50,
    teal100: brand.teal100,
    coral: brand.coral,
    coralInk: brand.coralInk,
    coralSoft: brand.coral100,
    yellow: brand.yellow,
    onYellow: '#3D2A00',
    yellowInk: brand.yellowInk,
    yellowSoft: brand.yellow100,
    greySoft: '#ECEFEC',
    greyInk: '#333D3A',
    blueInk: brand.blueInk,
    blueSoft: brand.blue100,
    focus: '#1F6FEB',
    scrim: 'rgba(18, 24, 22, 0.32)',
  },
  dark: {
    bg: '#121615',
    surface: '#1B201E',
    surface2: '#232927',
    ink: '#F1F4F2',
    muted: '#B9C3BF',
    line: '#2E3532',
    lineStrong: '#6E7A76',
    primary: brand.teal,
    primaryHover: brand.tealDark,
    onPrimary: '#FFFFFF',
    accentText: '#5FD3C3',
    accentTextStrong: '#5FD3C3',
    tealSoft: '#15302A',
    teal100: '#1B3A33',
    coral: brand.coral,
    coralInk: '#FF9C86',
    coralSoft: '#3A2420',
    yellow: brand.yellow,
    onYellow: '#3D2A00',
    yellowInk: '#FFD782',
    yellowSoft: '#3A3118',
    greySoft: '#2A302E',
    greyInk: '#D2DAD6',
    blueInk: '#9DBBF5',
    blueSoft: '#1D2A44',
    focus: '#6FA8FF',
    scrim: 'rgba(0, 0, 0, 0.5)',
  },
};

/** Mixes two `#RRGGBB` colours; `p` is the share of `b`. */
export function mixHex(a: string, b: string, p: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return `#${ca.map((v, i) => Math.round(v * (1 - p) + (cb[i] ?? 0) * p).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Category pair for a theme. Dark mode darkens the ink into `bg` and uses the pastel as text. */
export function categoryColors(slug: string, theme: ThemeName): { bg: string; ink: string } {
  const pair = categoryLight[slug as CategorySlug] ?? categoryLight.social;
  if (theme === 'light') return { bg: pair[0], ink: pair[1] };
  return { bg: mixHex(pair[1], themes.dark.bg, 0.45), ink: pair[0] };
}

export const shadows: Record<ThemeName, { s1: string; s2: string; s3: string }> = {
  // Cards and panels rely on hairlines; only overlays carry a soft shadow.
  light: {
    s1: '0 1px 2px rgba(18, 24, 22, 0.04)',
    s2: '0 4px 12px rgba(18, 24, 22, 0.06)',
    s3: '0 8px 24px rgba(18, 24, 22, 0.08)',
  },
  dark: {
    s1: '0 1px 2px rgba(0, 0, 0, 0.3), 0 4px 14px rgba(0, 0, 0, 0.25)',
    s2: '0 2px 4px rgba(0, 0, 0, 0.3), 0 14px 36px rgba(0, 0, 0, 0.35)',
    s3: '0 24px 70px rgba(0, 0, 0, 0.55)',
  },
};

export const font = {
  /** Web stack; native loads Inter and Noto Sans Arabic by family name. */
  family: '"Inter", "Noto Sans Arabic", system-ui, -apple-system, "Segoe UI", sans-serif',
  familyArabic: '"Noto Sans Arabic", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  /** Titles (FD-16). Latin only, so Arabic headings fall back to Noto Sans Arabic. */
  familyHeading: '"Schibsted Grotesk", "Inter", "Noto Sans Arabic", system-ui, -apple-system, "Segoe UI", sans-serif',
  weights: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  lineHeight: { heading: 1.2, body: 1.5, bodyArabic: 1.6 },
} as const;

/** Supplied type scale, in px (the source is rem at 16 px). */
export const fontSize = { xs: 12, s: 13, m: 15, l: 17, xl: 20, '2xl': 26, '3xl': 34, '4xl': 48 } as const;

/** Radii in px; `full` is a pill. Controls use `m`, cards `l` (FD-16). */
export const radius = { s: 8, m: 10, l: 14, xl: 16, full: 999 } as const;

/** 4 px spacing scale (FD-05). */
export const space = { 0: 0, 0.5: 2, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;

export const motion = {
  ease: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  easeBezier: [0.2, 0.8, 0.2, 1] as const,
  duration: { fast: 120, base: 200, slow: 320 },
  spring: { damping: 18, stiffness: 220 },
} as const;

export const layout = { gutter: 16, tabBarHeight: 66, minTarget: 44 } as const;

export const zIndex = { base: 0, sticky: 10, nav: 20, overlay: 40, sheet: 50, toast: 60 } as const;

/** Status → badge style (UX law 11). Yellow means "waiting on a decision" (FD-12); blue marks waitlist and scheduled states (FD-16). */
export type StatusTone = 'waiting' | 'positive' | 'negative' | 'neutral' | 'outline' | 'info';
export const statusTone = {
  // bookings
  pending: 'waiting',
  approved: 'positive',
  rejected: 'negative',
  cancelled: 'neutral',
  expired: 'neutral',
  attended: 'outline',
  // waitlist
  waiting: 'info',
  offered: 'info',
  accepted: 'positive',
  declined: 'neutral',
  left: 'neutral',
  removed: 'neutral',
  // accounts, memberships, content, media
  active: 'positive',
  suspended: 'negative',
  pending_deletion: 'neutral',
  withdrawn: 'neutral',
  pending_moderation: 'waiting',
  failed: 'negative',
  hidden: 'neutral',
  // verification and subscription
  unverified: 'neutral',
  needs_info: 'outline',
  verified: 'positive',
  inactive: 'neutral',
  past_due: 'waiting',
  canceled: 'neutral',
  // activities, campaigns, reports, moderation
  draft: 'neutral',
  published: 'positive',
  unpublished: 'neutral',
  archived: 'neutral',
  scheduled: 'info',
  sending: 'waiting',
  sent: 'positive',
  open: 'waiting',
  escalated: 'outline',
  dismissed: 'neutral',
  actioned: 'positive',
} as const satisfies Record<string, StatusTone>;

/** Foreground/background colour roles for each tone. */
export const toneColors: Record<StatusTone, { bg: keyof ThemeColors | 'transparent'; fg: keyof ThemeColors }> = {
  waiting: { bg: 'yellowSoft', fg: 'yellowInk' },
  positive: { bg: 'teal100', fg: 'accentTextStrong' },
  negative: { bg: 'coralSoft', fg: 'coralInk' },
  neutral: { bg: 'greySoft', fg: 'greyInk' },
  outline: { bg: 'transparent', fg: 'accentText' },
  info: { bg: 'blueSoft', fg: 'blueInk' },
};
