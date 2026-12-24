import { describe, expect, it } from 'vitest';
import { composite, contrastRatio } from './contrast.js';
import { tokensCss } from './css.js';
import { categoryColors, categorySlugs, materials, themes, toneColors, statusTone, type ThemeName } from './tokens.js';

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
  const m = materials[theme];

  it('keeps body and secondary text readable on every opaque surface', () => {
    for (const bg of [c.bg, c.surface, c.surface2]) {
      expect(contrastRatio(c.ink, bg)).toBeGreaterThanOrEqual(AA);
      expect(contrastRatio(c.muted, bg)).toBeGreaterThanOrEqual(AA);
    }
  });

  it('keeps ink readable on every glass material over a worst-case black or white backdrop', () => {
    for (const mat of [m.chrome, m.regular, m.thick, m.chromeDense, m.regularDense]) {
      for (const backdrop of [BLACK, WHITE]) {
        expect(contrastRatio(c.ink, composite(mat.fill, backdrop)), `${mat.fill} over ${backdrop}`).toBeGreaterThanOrEqual(AA);
      }
    }
  });

  it('allows secondary text on the thick material over any backdrop', () => {
    for (const backdrop of [BLACK, WHITE]) {
      expect(contrastRatio(c.muted, composite(m.thick.fill, backdrop))).toBeGreaterThanOrEqual(AA);
    }
  });

  it('allows secondary text on the calm material (regular fill over the page background)', () => {
    expect(contrastRatio(c.muted, composite(m.regular.fill, c.bg))).toBeGreaterThanOrEqual(AA);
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
  it('has an opaque fallback for explicit choice, OS preference and missing backdrop-filter', () => {
    expect(css).toContain(':root[data-material="opaque"]');
    expect(css).toContain('prefers-reduced-transparency: reduce');
    expect(css).toContain('@supports not');
  });
});
