const MAX_TERMS = 8;
const MAX_TERM_LENGTH = 40;

/** Lower-case, collapse whitespace, strip control chars. Used for history/trending and as the fuzzy-match input. */
export function normalizeText(input: string): string {
  return input.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Words of a query: letters and digits only (any script), so nothing can inject tsquery syntax. */
export function queryTerms(input: string): string[] {
  return (normalizeText(input).match(/[\p{L}\p{N}]+/gu) ?? []).map((t) => t.slice(0, MAX_TERM_LENGTH)).slice(0, MAX_TERMS);
}

/**
 * to_tsquery text: every word must match, the last one as a prefix (search-as-you-type).
 * Returns null when nothing searchable remains (e.g. punctuation only).
 */
export function toTsQuery(input: string): string | null {
  const terms = queryTerms(input);
  if (!terms.length) return null;
  return terms.map((t, i) => (i === terms.length - 1 ? `${t}:*` : t)).join(' & ');
}

/** Escape LIKE wildcards in user text. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
