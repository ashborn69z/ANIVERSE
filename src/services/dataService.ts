import type { Anime, AnimeDetail, AnimeMeta, EditorialCollection, Franchise, SearchRow, SeasonIndex, Studio, SyncInfo } from '../types/aniverse';

const BASE = `${import.meta.env.BASE_URL || '/'}data/`;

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
  searchIndex: SearchRow[] = [];
  details = new Map<number, AnimeDetail | null>();
  loading: Promise<void> | null = null;
  loaded = false;

  async loadAll(): Promise<void> {
    if (this.loaded) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      // Note: search-index.json is generated for lightweight/external clients but
      // is intentionally not fetched here — the in-app search runs over the
      // catalog directly, keeping first load lean on low-end phones.
      const [catalog, meta, franchises, studios, seasons, editorial, sync] = await Promise.all([
        fetchJson<Anime[]>('catalog.json', []),
        fetchJson<AnimeMeta | null>('meta.json', null),
        fetchJson<Franchise[]>('franchises.json', []),
        fetchJson<Studio[]>('studios.json', []),
        fetchJson<SeasonIndex[]>('seasons.json', []),
        fetchJson<EditorialCollection[]>('editorial.json', []),
        fetchJson<SyncInfo | null>('sync.json', null),
      ]);
      const searchIndex: SearchRow[] = [];
      this.catalog = catalog;
      this.byId = new Map(catalog.map((a) => [a.id, a]));
      this.bySlug = new Map(catalog.map((a) => [a.slug, a]));
      this.meta = meta;
      this.franchises = franchises;
      this.studios = studios;
      this.seasons = seasons;
      this.editorial = editorial;
      this.sync = sync;
      this.searchIndex = searchIndex;
      this.loaded = true;
    })();
    return this.loading;
  }

  async getDetail(id: number): Promise<AnimeDetail | null> {
    if (this.details.has(id)) return this.details.get(id) ?? null;
    const detail = await fetchJson<AnimeDetail | null>(`details/${id}.json`, null);
    this.details.set(id, detail);
    return detail;
  }

  publicCatalog(showAdult = false): Anime[] {
    const all = this.catalog || [];
    return showAdult ? all : all.filter((a) => !a.isAdult);
  }

  byIds(ids: number[]): Anime[] {
    return ids.map((id) => this.byId.get(id)).filter((a): a is Anime => Boolean(a));
  }

  franchiseForAnime(animeId: number): Franchise | undefined {
    return this.franchises.find((f) => f.entries.some((e) => e.id === animeId));
  }
}

export const dataStore = new DataStore();
