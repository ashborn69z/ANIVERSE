import type { Anime, AnimeDetail, AnimeMeta, EditorialCollection, Franchise, SeasonIndex, Studio, SyncInfo } from '../types/aniverse';

const BASE = `${import.meta.env.BASE_URL || '/'}data/`;

/** Written by the sync: how the catalogue is split for streaming. */
type CatalogManifest = { count: number; total: number; shards: { file: string; count: number }[] };

async function fetchJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${BASE}${file}`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`${file} ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`[ANIVERSE] Failed to load ${file}:`, err);
    return fallback;
  }
}

/** One lowercase haystack per title, built once per catalogue version. */
function haystack(a: Anime): string {
  const t = a.titles || ({} as Anime['titles']);
  return [
    a.title,
    t.english || '',
    t.romaji || '',
    t.native || '',
    ...(t.synonyms || []),
    (a.allStudios || a.studios || []).join(' '),
    (a.genres || []).join(' '),
  ]
    .join(' ')
    .toLowerCase();
}

export type DataPhase = 'idle' | 'core' | 'full';

interface SearchEntry {
  anime: Anime;
  hay: string;
  title: string;
  popularity: number;
}

export interface SearchHit {
  anime: Anime;
  score: number;
}

/**
 * Two-phase data store.
 *
 * Phase 1 (`core`) fetches a small catalogue — the most popular titles plus
 * everything airing/upcoming — so the first screen, the search palette and all
 * shelves become usable in a fraction of the time.
 *
 * Phase 2 (`full`) streams the complete catalogue in the background and swaps
 * it in, notifying subscribers so pages re-render with the entire library.
 *
 * Search runs over a precomputed corpus: haystacks are built once when the
 * catalogue lands instead of on every keystroke.
 */
class DataStore {
  catalog: Anime[] | null = null;
  byId = new Map<number, Anime>();
  bySlug = new Map<string, Anime>();
  meta: AnimeMeta | null = null;
  franchises: Franchise[] = [];
  studios: Studio[] = [];
  seasons: SeasonIndex[] = [];
  editorial: EditorialCollection[] = [];
  sync: SyncInfo | null = null;

  phase: DataPhase = 'idle';
  version = 0;

  private corpus: SearchEntry[] = [];
  private hayById = new Map<number, string>();
  private publicCache = new Map<boolean, Anime[]>();
  private listeners = new Set<() => void>();
  private pendingDetails = new Set<number>();
  private corePromise: Promise<void> | null = null;
  private fullPromise: Promise<void> | null = null;
  private fullLoaded = false;

  details = new Map<number, AnimeDetail | null>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.version += 1;
    for (const l of this.listeners) l();
  }

  private index(list: Anime[]): void {
    this.catalog = list;
    this.byId = new Map(list.map((a) => [a.id, a]));
    this.bySlug = new Map(list.map((a) => [a.slug, a]));
    this.corpus = list.map((a) => ({ anime: a, hay: haystack(a), title: a.title.toLowerCase(), popularity: a.popularity || 0 }));
    this.hayById = new Map(this.corpus.map((e) => [e.anime.id, e.hay]));
    this.publicCache.clear();
  }

  /** Phase 1: small catalogue + lightweight indexes. Resolves fast. */
  async loadCore(): Promise<void> {
    if (this.phase !== 'idle') return;
    if (this.corePromise) return this.corePromise;
    this.corePromise = (async () => {
      const [core, meta, sync, editorial] = await Promise.all([
        fetchJson<Anime[]>('catalog-core.json', []),
        fetchJson<AnimeMeta | null>('meta.json', null),
        fetchJson<SyncInfo | null>('sync.json', null),
        fetchJson<EditorialCollection[]>('editorial.json', []),
      ]);
      this.meta = meta;
      this.sync = sync;
      this.editorial = editorial;
      // If the slim file is missing (older dataset), fall back to the full one.
      const initial = core.length ? core : await fetchJson<Anime[]>('catalog.json', []);
      this.index(initial);
      this.phase = 'core';
      this.notify();
    })();
    return this.corePromise;
  }

  /**
   * Phase 2: the complete catalogue + franchise/studio/season indexes.
   *
   * A full sweep is tens of thousands of titles — tens of megabytes if it is all
   * one document — so the catalogue ships as id buckets behind a manifest and is
   * streamed two at a time. Each bucket re-indexes what has landed so far, which
   * means search widens while the rest is still in flight instead of the page
   * waiting on one giant parse. Older datasets without a manifest still load
   * from the single catalog.json.
   */
  async loadAll(): Promise<void> {
    await this.loadCore();
    if (this.fullLoaded) return;
    if (this.fullPromise) return this.fullPromise;
    this.fullPromise = (async () => {
      const [manifest, franchises, studios, seasons] = await Promise.all([
        fetchJson<CatalogManifest | null>('catalog-manifest.json', null),
        fetchJson<Franchise[]>('franchises.json', []),
        fetchJson<Studio[]>('studios.json', []),
        fetchJson<SeasonIndex[]>('seasons.json', []),
      ]);
      this.franchises = franchises;
      this.studios = studios;
      this.seasons = seasons;
      if (manifest?.shards?.length) {
        await this.streamShards(manifest);
      } else {
        const catalog = await fetchJson<Anime[]>('catalog.json', []);
        if (catalog.length) this.index(catalog);
      }
      this.fullLoaded = true;
      this.phase = 'full';
      this.notify();
    })();
    return this.fullPromise;
  }

  /** Fetch the buckets two at a time, widening the index after each. */
  private async streamShards(manifest: CatalogManifest): Promise<void> {
    const buckets: Anime[][] = manifest.shards.map(() => []);
    const queue = manifest.shards.map((shard, index) => ({ ...shard, index }));
    let landed = 0;
    const worker = async (): Promise<void> => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const records = await fetchJson<Anime[]>(job.file, []);
        buckets[job.index] = records;
        landed += records.length;
        const merged = buckets.flat();
        if (merged.length) {
          this.index(merged);
          this.notify();
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (!landed) {
      // Manifest present but empty/unreachable: fall back to the single file.
      const catalog = await fetchJson<Anime[]>('catalog.json', []);
      if (catalog.length) this.index(catalog);
    }
  }

  get loaded(): boolean {
    return this.phase === 'full';
  }

  async getDetail(id: number): Promise<AnimeDetail | null> {
    if (this.details.has(id)) return this.details.get(id) ?? null;
    const detail = await fetchJson<AnimeDetail | null>(`details/${id}.json`, null);
    this.details.set(id, detail);
    this.pendingDetails.delete(id);
    return detail;
  }

  /** Warm the detail file on hover/focus so navigation feels instant. */
  prefetchDetail(id: number): void {
    if (this.details.has(id) || this.pendingDetails.has(id)) return;
    this.pendingDetails.add(id);
    void this.getDetail(id);
  }

  hayFor(a: Anime): string {
    return this.hayById.get(a.id) ?? haystack(a);
  }

  /**
   * Ranked title search over the precomputed corpus. Text quality dominates;
   * popularity only separates equally good text matches.
   */
  search(query: string, limit = 9, showAdult = false): SearchHit[] {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const words = q.split(/\s+/).filter(Boolean);
    const hits: SearchHit[] = [];
    for (const entry of this.corpus) {
      if (!showAdult && entry.anime.isAdult) continue;
      let base = 0;
      if (entry.title === q) base = 100;
      else if (entry.title.startsWith(q)) base = 80;
      else if (entry.title.includes(q)) base = 62;
      else if (entry.hay.includes(q)) base = 45;
      else if (words.every((w) => entry.hay.includes(w))) base = 25;
      if (!base) continue;
      hits.push({ anime: entry.anime, score: base + Math.min(entry.popularity, 500000) / 1e6 });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit);
  }

  publicCatalog(showAdult = false): Anime[] {
    const cached = this.publicCache.get(showAdult);
    if (cached) return cached;
    const all = this.catalog || [];
    const list = showAdult ? all : all.filter((a) => !a.isAdult);
    this.publicCache.set(showAdult, list);
    return list;
  }

  byIds(ids: number[]): Anime[] {
    return ids.map((id) => this.byId.get(id)).filter((a): a is Anime => Boolean(a));
  }

  franchiseForAnime(animeId: number): Franchise | undefined {
    return this.franchises.find((f) => f.entries.some((e) => e.id === animeId));
  }
}

export const dataStore = new DataStore();
