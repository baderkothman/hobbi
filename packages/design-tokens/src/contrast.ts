/** WCAG 2.x contrast helpers, used by the token tests and the development galleries. */

export type Rgb = [number, number, number];

/** Parses `#RRGGBB` or `rgba(r, g, b, a)` into RGB plus alpha. */
export function parseColor(value: string): { rgb: Rgb; alpha: number } {
  const v = value.trim();
  if (v.startsWith('#')) {
    const h = v.slice(1);
    return { rgb: [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)], alpha: 1 };
  }
  const m = v.match(/^rgba?\(([^)]+)\)$/);
  if (!m?.[1]) throw new Error(`Unsupported colour: ${value}`);
  const parts = m[1].split(',').map((p) => Number(p.trim()));
  return { rgb: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0], alpha: parts[3] ?? 1 };
}

/** Composites a (possibly translucent) colour over an opaque backdrop. */
export function composite(top: string, backdrop: string): Rgb {
  const t = parseColor(top);
  const b = parseColor(backdrop).rgb;
  return t.rgb.map((c, i) => c * t.alpha + (b[i] ?? 0) * (1 - t.alpha)) as Rgb;
}

export function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: Rgb | string, b: Rgb | string): number {
  const la = relativeLuminance(typeof a === 'string' ? parseColor(a).rgb : a);
  const lb = relativeLuminance(typeof b === 'string' ? parseColor(b).rgb : b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
