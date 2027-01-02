/**
 * "What do these have in common?"
 *
 * A selection of stars is only interesting if the answer is more than the list.
 * This module turns a set of titles into the signals they share, weighted by how
 * rare those signals are across the whole catalogue — Military is a story when it
 * appears in 6% of anime and in every one of yours; TV is not, because it appears
 * in most of them.
 *
 * Pure functions only, so the maths can be tested without a browser.
 */

export type TokenKind = 'genre' | 'theme' | 'studio' | 'format' | 'decade' | 'source' | 'demographic';

export interface CompareAnime {
  id: number;
  title: string;
  genres: string[];
  themes: string[];
  studios: string[];
  format: string;
  year: number | null;
  decade: string | null;
  source: string;
  demographic: string;
}

export interface Token {
  key: string;
  label: string;
  kind: TokenKind;
}

export interface TokenCount extends Token {
  /** how many of the selected titles carry it */
  count: number;
  /** count / selection size */
  share: number;
  /** fraction of the whole catalogue carrying it */
  baseRate: number;
  /** share / baseRate — how much more common it is here than in general */
  lift: number;
}

export interface CompareResult {
  total: number;
  /** in every selected title, rarest first: what actually unites them */
  shared: TokenCount[];
  /** in all but one — the near misses worth naming */
  nearMiss: TokenCount[];
  /** genuinely rare in the catalogue but present here */
  rare: TokenCount[];
  headline: string;
}

export const tokenKey = (kind: TokenKind, value: string): string => `${kind}:${value.trim().toLowerCase()}`;

/** Every signal a title carries, deduplicated and normalised. */
export function tokensFor(anime: CompareAnime): Token[] {
  const out = new Map<string, Token>();
  const add = (kind: TokenKind, raw: string | null | undefined) => {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value || /^(unknown|n\/?a|none)$/i.test(value)) return;
    const key = tokenKey(kind, value);
    if (!out.has(key)) out.set(key, { key, label: value, kind });
  };
  for (const g of anime.genres || []) add('genre', g);
  for (const t of anime.themes || []) add('theme', t);
  for (const s of anime.studios || []) add('studio', s);
  add('format', anime.format);
  add('decade', anime.decade);
  add('source', anime.source);
  add('demographic', anime.demographic);
  return [...out.values()];
}

/** Catalogue-wide frequency of every signal, as a fraction of the corpus. */
export function baseRates(corpus: CompareAnime[]): Map<string, number> {
  const counts = new Map<string, number>();
  let total = 0;
  for (const anime of corpus) {
    total += 1;
    for (const token of tokensFor(anime)) {
      counts.set(token.key, (counts.get(token.key) || 0) + 1);
    }
  }
  const rates = new Map<string, number>();
  const denom = Math.max(total, 1);
  for (const [key, count] of counts) rates.set(key, count / denom);
  return rates;
}

let rateCache: { size: number; firstId: number; rates: Map<string, number> } | null = null;

/**
 * `baseRates` costs ~75 ms over 8,696 titles, which is a visible hitch when the
 * compare panel opens. The corpus only changes when the dataset does, so the
 * result is memoised on the corpus's shape.
 */
export function cachedBaseRates(corpus: CompareAnime[]): Map<string, number> {
  const size = corpus.length;
  const firstId = corpus[0]?.id ?? 0;
  if (rateCache && rateCache.size === size && rateCache.firstId === firstId) return rateCache.rates;
  const rates = baseRates(corpus);
  rateCache = { size, firstId, rates };
  return rates;
}

const KIND_LABEL: Record<TokenKind, string> = {
  genre: 'genre',
  theme: 'theme',
  studio: 'studio',
  format: 'format',
  decade: 'decade',
  source: 'source',
  demographic: 'audience',
};

export const kindLabel = (kind: TokenKind): string => KIND_LABEL[kind] || kind;

/**
 * Compare a selection. `rates` should come from `baseRates` over the public
 * catalogue; when a token is missing from it the rate falls back to a small
 * floor so lift stays finite.
 */
export function compareSelection(selection: CompareAnime[], rates: Map<string, number>): CompareResult {
  const total = selection.length;
  if (total === 0) return { total: 0, shared: [], nearMiss: [], rare: [], headline: 'Select at least two stars.' };

  const counts = new Map<string, { token: Token; count: number }>();
  for (const anime of selection) {
    for (const token of tokensFor(anime)) {
      const entry = counts.get(token.key);
      if (entry) entry.count += 1;
      else counts.set(token.key, { token, count: 1 });
    }
  }

  const scored: TokenCount[] = [...counts.values()].map(({ token, count }) => {
    const share = count / total;
    const baseRate = Math.max(rates.get(token.key) ?? 0.02, 0.005);
    return { ...token, count, share, baseRate, lift: share / baseRate };
  });

  const byLift = (a: TokenCount, b: TokenCount) => b.lift - a.lift || a.baseRate - b.baseRate;

  const shared = scored.filter((t) => t.count === total).sort(byLift).slice(0, 8);
  const nearMiss = total >= 3
    ? scored.filter((t) => t.count === total - 1).sort(byLift).slice(0, 6)
    : [];
  const rare = scored
    .filter((t) => t.count >= 2 && t.count < total && t.baseRate <= 0.12)
    .sort(byLift)
    .slice(0, 6);

  // "TV" and "Manga" are in half the catalogue; naming them would be noise.
  // Prefer the rarest shared genre, theme or studio, then a near miss.
  const descriptive = (t: TokenCount) => t.kind === 'genre' || t.kind === 'theme' || t.kind === 'studio';
  // the same word can arrive as both a genre and a theme ("Mecha" is both), so
  // keep the stronger of each label — a headline must never say "Mecha · Mecha"
  const byLabel = (list: TokenCount[]) => {
    const seen = new Map<string, TokenCount>();
    for (const t of list) {
      if (!descriptive(t) || t.lift < 1.3) continue;
      const key = t.label.trim().toLowerCase();
      const prev = seen.get(key);
      if (!prev || t.lift > prev.lift) seen.set(key, t);
    }
    return [...seen.values()];
  };
  const strong = byLabel(shared);
  const strongNear = byLabel(nearMiss);
  let headline: string;
  if (total === 1) headline = 'One star — add another to compare.';
  else if (strong.length) headline = `${total} titles, united by ${strong.slice(0, 3).map((t) => t.label).join(' · ')}.`;
  else if (strongNear.length) headline = `${total} titles, nearly all ${strongNear.slice(0, 2).map((t) => t.label).join(' · ')}.`;
  else headline = `${total} titles with no shared signal — an eclectic set.`;

  return { total, shared, nearMiss, rare, headline };
}

/** A short, human name for the group, used when saving it as a constellation. */
export function suggestName(result: CompareResult, titles: string[]): string {
  const anchor = result.shared.find((t) => t.kind === 'genre' || t.kind === 'theme') || result.shared[0];
  if (anchor) return `The ${anchor.label} ${result.total === 2 ? 'Pair' : 'Circle'}`;
  if (titles.length === 2) return `${titles[0].slice(0, 18)} & ${titles[1].slice(0, 18)}`;
  return `A circle of ${result.total}`;
}
