const MAX_TERMS = 8;

/**
 * The words of a search, as a prefix tsquery (`clim:* & wall:*`). Only letters and digits survive,
 * so tsquery operators in the input (`& | ! ( ) : * <->`) can never reach PostgreSQL. Null when
 * nothing searchable remains: the search then matches nothing.
 */
export function toPrefixQuery(text: string): string | null {
  const terms = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, MAX_TERMS);
  return terms.length ? terms.map((t) => `${t}:*`).join(' & ') : null;
}
