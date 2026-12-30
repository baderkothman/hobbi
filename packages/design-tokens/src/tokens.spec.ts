import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.js';
import { tokensCss } from './css.js';
import { categoryColors, categorySlugs, themes, toneColors, statusTone, type ThemeName } from './tokens.js';

const AA = 4.5;
const BLACK = '#000000';
const WHITE = '#FFFFFF';
const THEMES: ThemeName[] = ['light', 'dark'];

describe('contrast helpers', () => {
  it('match the WCAG reference values', () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', WHITE)).toBeCloseTo(4.48, 2);
  });
});

describe.each(THEMES)('%s theme', (theme) => {
  const c = themes[theme];

  it('keeps body and secondary text readable on every opaque surface', () => {
    for (const bg of [c.bg, c.surface, c.surface2]) {
      expect(contrastRatio(c.ink, bg)).toBeGreaterThanOrEqual(AA);
      expect(contrastRatio(c.muted, bg)).toBeGreaterThanOrEqual(AA);
    }
  });

  it('keeps the primary button, links and focus colour readable', () => {
    expect(contrastRatio(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.onPrimary, c.primaryHover)).toBeGreaterThanOrEqual(AA);
    for (const bg of [c.bg, c.surface]) expect(contrastRatio(c.accentText, bg)).toBeGreaterThanOrEqual(AA);
    for (const bg of [c.tealSoft, c.teal100]) expect(contrastRatio(c.accentTextStrong, bg)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.focus, c.bg)).toBeGreaterThanOrEqual(3);
  });

  it('gives every status badge AA text', () => {
    for (const tone of new Set(Object.values(statusTone))) {
      const { bg, fg } = toneColors[tone];
      const background = bg === 'transparent' ? c.surface : c[bg];
      expect(contrastRatio(c[fg], background), tone).toBeGreaterThanOrEqual(AA);
    }
  });

  it('keeps alert text readable on its tint', () => {
    expect(contrastRatio(c.coralInk, c.coralSoft)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.yellowInk, c.yellowSoft)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.blueInk, c.blueSoft)).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(c.ink, c.tealSoft)).toBeGreaterThanOrEqual(AA);
  });

  it('gives all 12 categories a readable pair', () => {
    for (const slug of categorySlugs) {
      const { bg, ink } = categoryColors(slug, theme);
      expect(contrastRatio(ink, bg), slug).toBeGreaterThanOrEqual(AA);
    }
  });
});

describe('tokens.css', () => {
  const css = tokensCss();
  it('defines every light token on :root and redefines it for dark', () => {
    for (const key of ['--hb-bg', '--hb-ink', '--hb-muted', '--hb-cat-dance-bg']) {
      expect(css.match(new RegExp(`${key}:`, 'g'))?.length).toBe(3);
    }
  });
  it('has no glass, blur or material tokens (FD-15)', () => {
    expect(css).not.toMatch(/glass|blur|data-material|reduced-transparency|backdrop-filter/);
  });
});
