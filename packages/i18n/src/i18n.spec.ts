import { catalogs, categoryName, dir, interpolate, intlLocale } from './index.js';

type Tree = { [k: string]: string | Tree };
const flatten = (t: Tree, prefix = ''): Record<string, string> =>
  Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === 'string' ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});

describe('catalogues', () => {
  const en = flatten(catalogs.en as unknown as Tree);
  const ar = flatten(catalogs.ar as unknown as Tree);

  it('have the same keys in both languages', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it('have no empty or untranslated Arabic strings', () => {
    for (const [k, v] of Object.entries(ar)) {
      expect(v.trim(), k).not.toBe('');
      expect(v, k).toMatch(/[؀-ۿ]/);
    }
  });

  it('cover all 99 API error codes', () => {
    expect(Object.keys(catalogs.en.errors)).toHaveLength(99);
  });
});

describe('helpers', () => {
  it('formats and resolves directions', () => {
    expect(dir('ar')).toBe('rtl');
    expect(dir('en')).toBe('ltr');
    expect(new Intl.NumberFormat(intlLocale('ar')).format(1234)).toBe('1,234');
    expect(interpolate('{n} seats left', { n: 3 })).toBe('3 seats left');
    expect(interpolate('Hi {missing}', {})).toBe('Hi {missing}');
    expect(categoryName('ar', 'dance')).toBe('الرقص');
    expect(categoryName('en', 'new-slug', 'New')).toBe('New');
  });
});
