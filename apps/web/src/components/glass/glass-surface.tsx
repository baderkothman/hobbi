import { cn } from 'cn';
import type { ComponentPropsWithoutRef, ElementType } from 'react';

export type GlassMaterial = 'chrome' | 'regular' | 'thick' | 'calm';

const MATERIAL: Record<GlassMaterial, string> = {
  chrome: 'glass glass-chrome',
  regular: 'glass glass-regular',
  thick: 'glass glass-thick',
  calm: 'glass glass-calm',
};

type GlassSurfaceProps<E extends ElementType> = {
  as?: E;
  material?: GlassMaterial;
} & Omit<ComponentPropsWithoutRef<E>, 'as'>;

/**
 * A Hobbi glass surface (LIQUID_GLASS_CAPABILITY_MATRIX §3). Use `chrome` for navigation over content,
 * `regular` for panels over media, `thick` for sheets and dialogs, `calm` for list items (no blur).
 * Opaque fallback, reduced transparency and dark mode come from the tokens; no per-component logic.
 * Text on `chrome` and `regular` must use the foreground colour, not the muted one.
 */
export function GlassSurface<E extends ElementType = 'div'>({ as, material = 'regular', className, ...props }: GlassSurfaceProps<E>) {
  const Comp: ElementType = as ?? 'div';
  return <Comp data-material-role={material} className={cn(MATERIAL[material], className)} {...props} />;
}
