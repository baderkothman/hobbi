/**
 * Hobbi design tokens.
 *
 * Supplied values (brand palette, neutrals, 8 category pairs, fonts, type scale, radii, shadows,
 * easing, gutter, tab bar) come from the approved design system (`hobbi-handoff/design/tokens.json`).
 * Extensions approved in FD-05 (DECISIONS.md Part C): dark theme, spacing, weights and line
 * heights, motion durations, status styles, 4 category pairs, glass materials, z-index.
 *
 * This module is the single source: web consumes the generated `tokens.css`, native consumes the
 * typed `themes`/`materials` objects. No component may hardcode a colour.
 */

/** Supplied brand palette. */
export const brand = {
  teal: '#087F72',
  tealDark: '#06625A',
  teal100: '#D3EDE5',
  teal50: '#E7F5F0',
  coral: '#FF8066',
  coralInk: '#AD3B24',
  coral100: '#FFE4DD',
  yellow: '#FFC857',
  yellowInk: '#6E4C00',
  yellow100: '#FFF2D1',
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
  /** Secondary text. Only on `bg`, `surface`, `surface2`, the thick/opaque materials or the calm material over `bg`. */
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
  focus: string;
  scrim: string;
}

export const themes: Record<ThemeName, ThemeColors> = {
  light: {
    bg: brand.mint,
    surface: '#FFFFFF',
    surface2: '#F9FCFB',
    ink: brand.forest,
    muted: '#566E66',
    line: '#DAE8E2',
    lineStrong: '#BCD2CA',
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
    greySoft: '#E9EEEC',
    greyInk: '#4C5C57',
    focus: brand.teal,
    scrim: 'rgba(14, 26, 23, 0.32)',
  },
  dark: {
    bg: '#0E1A17',
    surface: '#15231F',
    surface2: '#1C2D28',
    ink: '#E6F1EC',
    muted: '#9DB5AC',
    line: '#2A3D37',
    lineStrong: '#3A524B',
    primary: brand.teal,
    primaryHover: '#077066',
    onPrimary: '#FFFFFF',
    accentText: '#5FD3C3',
    accentTextStrong: '#5FD3C3',
    tealSoft: '#17302A',
    teal100: '#1D3B34',
    coral: brand.coral,
    coralInk: '#FF9C86',
    coralSoft: '#3A2420',
    yellow: brand.yellow,
    onYellow: '#3D2A00',
    yellowInk: '#FFD782',
    yellowSoft: '#3A3118',
    greySoft: '#22332E',
    greyInk: '#B5C7C0',
    focus: '#5FD3C3',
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

/**
 * Glass materials (LIQUID_GLASS_CAPABILITY_MATRIX §3). `fill` is the translucent tint; the platform
 * adds the blur. `dense` variants are for Android's blur, which is weaker than iOS's.
 */
export interface Material {
  fill: string;
  /** Web backdrop blur radius in px; on native, a 0–100 blur intensity is derived from it. */
  blur: number;
}
export interface MaterialSet {
  chrome: Material;
  regular: Material;
  thick: Material;
  chromeDense: Material;
  regularDense: Material;
  rim: string;
  highlight: string;
  specular: string;
  saturate: number;
}

export const materials: Record<ThemeName, MaterialSet> = {
  light: {
    chrome: { fill: 'rgba(244, 250, 247, 0.72)', blur: 24 },
    regular: { fill: 'rgba(255, 255, 255, 0.66)', blur: 20 },
    thick: { fill: 'rgba(255, 255, 255, 0.94)', blur: 32 },
    chromeDense: { fill: 'rgba(244, 250, 247, 0.86)', blur: 24 },
    regularDense: { fill: 'rgba(255, 255, 255, 0.8)', blur: 20 },
    rim: 'rgba(255, 255, 255, 0.6)',
    highlight: 'rgba(255, 255, 255, 0.75)',
    specular: 'rgba(255, 255, 255, 0.38)',
    saturate: 1.8,
  },
  dark: {
    chrome: { fill: 'rgba(14, 26, 23, 0.7)', blur: 24 },
    regular: { fill: 'rgba(21, 35, 31, 0.66)', blur: 20 },
    thick: { fill: 'rgba(21, 35, 31, 0.94)', blur: 32 },
    chromeDense: { fill: 'rgba(14, 26, 23, 0.86)', blur: 24 },
    regularDense: { fill: 'rgba(21, 35, 31, 0.82)', blur: 20 },
    rim: 'rgba(255, 255, 255, 0.1)',
    highlight: 'rgba(255, 255, 255, 0.1)',
    specular: 'rgba(255, 255, 255, 0.07)',
    saturate: 1.8,
  },
};

export const shadows: Record<ThemeName, { s1: string; s2: string; s3: string }> = {
  light: {
    s1: '0 1px 2px rgba(32, 56, 50, 0.05), 0 4px 14px rgba(32, 56, 50, 0.05)',
    s2: '0 2px 4px rgba(32, 56, 50, 0.06), 0 14px 36px rgba(32, 56, 50, 0.11)',
    s3: '0 24px 70px rgba(32, 56, 50, 0.26)',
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
  weights: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  lineHeight: { heading: 1.2, body: 1.5, bodyArabic: 1.6 },
} as const;

/** Supplied type scale, in px (the source is rem at 16 px). */
export const fontSize = { xs: 12, s: 13, m: 15, l: 17, xl: 20, '2xl': 26, '3xl': 34, '4xl': 48 } as const;

/** Supplied radii in px; `full` is a pill. */
export const radius = { s: 10, m: 14, l: 20, xl: 28, full: 999 } as const;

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

/** Status → badge style (UX law 11). Yellow means "waiting on a decision" (FD-12). */
export type StatusTone = 'waiting' | 'positive' | 'negative' | 'neutral' | 'outline';
export const statusTone = {
  // bookings
  pending: 'waiting',
  approved: 'positive',
  rejected: 'negative',
  cancelled: 'neutral',
  expired: 'neutral',
  attended: 'outline',
  // waitlist
  waiting: 'neutral',
  offered: 'waiting',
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
  scheduled: 'waiting',
  sending: 'waiting',
  sent: 'positive',
  open: 'waiting',
  escalated: 'outline',
  dismissed: 'neutral',
  actioned: 'positive',
} as const satisfies Record<string, StatusTone>;

/** Foreground/background colour roles for each tone. */
export const toneColors: Record<StatusTone, { bg: keyof ThemeColors | 'transparent'; fg: keyof ThemeColors }> = {
  waiting: { bg: 'yellow', fg: 'onYellow' },
  positive: { bg: 'teal100', fg: 'accentTextStrong' },
  negative: { bg: 'coralSoft', fg: 'coralInk' },
  neutral: { bg: 'greySoft', fg: 'greyInk' },
  outline: { bg: 'transparent', fg: 'accentText' },
};
