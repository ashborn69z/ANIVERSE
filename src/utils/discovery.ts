import type { Anime } from '../types/aniverse';
import { dataStore } from '../services/dataService';

export interface SimilarHit { anime: Anime; score: number; reasons: string[] }

/** Metadata-based similarity with human-readable reasons. Never uses popularity as quality. */
export function similarAnime(source: Anime, limit = 12, pool?: Anime[]): SimilarHit[] {
  const candidates = pool || dataStore.publicCatalog(false);
  const scored: SimilarHit[] = [];
  for (const c of candidates) {
    if (c.id === source.id) continue;
    let score = 0;
    const reasons: string[] = [];
    const sharedGenres = c.genres.filter((g) => source.genres.includes(g));
    if (sharedGenres.length) { score += sharedGenres.length * 3; reasons.push(`${sharedGenres.length} shared genre${sharedGenres.length > 1 ? 's' : ''}: ${sharedGenres.slice(0, 2).join(', ')}`); }
    const sharedThemes = c.themes.filter((t) => source.themes.includes(t));
    if (sharedThemes.length) { score += sharedThemes.length * 2; reasons.push(`Themes: ${sharedThemes.slice(0, 2).join(', ')}`); }
    if (c.format === source.format) score += 2;
    if (c.source === source.source && source.source !== 'Unknown') { score += 2; reasons.push(`Also adapted from ${source.source.toLowerCase()}`); }
    const sharedStudio = c.studios.filter((s) => source.studios.includes(s));
    if (sharedStudio.length) { score += 3; reasons.push(`Studio: ${sharedStudio[0]}`); }
    if (c.demographic === source.demographic && source.demographic !== 'Unknown') score += 1;
    if (source.year && c.year && Math.abs(c.year - source.year) <= 5) { score += 1; reasons.push(`Similar-era release (${c.year})`); }
    if (score <= 0) continue;
    // Small community-taste tiebreak only (rating is a quality signal, popularity is not).
    score += (c.averageScore || 0) / 100;
    scored.push({ anime: c, score, reasons: reasons.slice(0, 3) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function randomFrom(list: Anime[]): Anime | null {
  if (!list.length) return null;
  return list[Math.floor(Math.random() * list.length)];
}

export interface LibraryFilters {
  query: string;
  genres: string[];
  themes: string[];
  demographic: string;
  format: string;
  status: string;
  source: string;
  decade: string;
  minScore: number;
  studio: string;
  yearFrom: number | null;
  yearTo: number | null;
  sort: string;
}

export const DEFAULT_FILTERS: LibraryFilters = {
  query: '', genres: [], themes: [], demographic: '', format: '', status: '',
  source: '', decade: '', minScore: 0, studio: '', yearFrom: null, yearTo: null, sort: 'popularity',
};

export function applyFilters(list: Anime[], f: LibraryFilters): Anime[] {
  let out = list.filter((a) => {
    if (f.genres.length && !f.genres.every((g) => a.genres.includes(g))) return false;
    if (f.themes.length && !f.themes.every((t) => a.themes.includes(t))) return false;
    if (f.demographic && a.demographic !== f.demographic) return false;
    if (f.format && a.format !== f.format) return false;
    if (f.status && a.status !== f.status) return false;
    if (f.source && a.source !== f.source) return false;
    if (f.decade && a.decade !== f.decade) return false;
    if (f.minScore && (a.averageScore || 0) < f.minScore) return false;
    if (f.studio && !a.allStudios.some((s) => s.toLowerCase().includes(f.studio.toLowerCase()))) return false;
    if (f.yearFrom != null && (a.year == null || a.year < f.yearFrom)) return false;
    if (f.yearTo != null && (a.year == null || a.year > f.yearTo)) return false;
    return true;
  });
  const sorters: Record<string, (a: Anime, b: Anime) => number> = {
    popularity: (a, b) => b.popularity - a.popularity,
    rating: (a, b) => (b.averageScore || 0) - (a.averageScore || 0) || b.popularity - a.popularity,
    newest: (a, b) => (b.year || 0) - (a.year || 0) || b.popularity - a.popularity,
    oldest: (a, b) => (a.year || 9999) - (b.year || 9999),
    alpha: (a, b) => a.title.localeCompare(b.title),
    episodes: (a, b) => (b.episodes || 0) - (a.episodes || 0),
    recentlyAdded: (a, b) => String(b.lastUpdatedAt || '').localeCompare(String(a.lastUpdatedAt || '')),
    upcoming: (a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999')),
  };
  out = [...out].sort(sorters[f.sort] || sorters.popularity);
  if (f.query.trim()) {
    const q = f.query.trim().toLowerCase();
    // Haystacks are precomputed once per catalogue version in the data store —
    // rebuilding them per keystroke was the main source of typing lag.
    const scored = out.map((a) => {
      const hay = dataStore.hayFor(a);
      const title = a.title.toLowerCase();
      let s = 0;
      if (title === q) s = 100;
      else if (title.startsWith(q)) s = 80;
      else if (title.includes(q)) s = 65;
      else if (hay.includes(q)) s = 40;
      else if (q.split(/\s+/).every((w) => hay.includes(w))) s = 20;
      return { a, s };
    }).filter((x) => x.s > 0);
    scored.sort((x, y) => y.s - x.s);
    out = scored.map((x) => x.a);
  }
  return out;
}
