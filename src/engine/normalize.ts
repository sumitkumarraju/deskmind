// Shared text normalization for the engine and the app. ZERO imports: main-thread code
// may import this module without pulling the classifier into its chunk.

/** Words ignored when comparing task titles (engine dedupe and review dedupe). */
export const TITLE_STOP: ReadonlySet<string> = new Set([
  'a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'on', 'in', 'at', 'by', 'with', 'from', 'this', 'that', 'these',
  'those', 'it', 'its', 'is', 'be', 'are', 'i', 'me', 'my', 'we', 'us', 'our', 'you', 'your', 'he', 'she', 'they',
  'them', 'their', 'his', 'her', 'will', 'would', 'can', 'could', 'should', 'shall', 'must', 'might', 'may', 'need',
  'needs', 'have', 'has', 'going', 'gonna', 'please', 'also', 'then', 'just', 'over', 'up', 'out', 'again', 'still',
  'so', 'okay', 'ok', 'yeah', 'all',
]);

/** Fold one character: decompose, drop combining marks, lowercase. */
export function foldChar(ch: string): string {
  return ch.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Fold a whole string (lowercase, strip diacritics). Offsets may shift; use foldChar when they matter. */
export function fold(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/** Light suffix stemmer used by engine dedupe, review dedupe and search. */
export function stem(t: string): string {
  if (t.length <= 4) return t;
  for (const suf of ['ing', 'ed', 'es', 's']) if (t.endsWith(suf) && t.length - suf.length >= 3) return t.slice(0, -suf.length);
  return t;
}

/** Folded letter/number runs. */
export function words(s: string): string[] {
  return fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
