export type AnimeStatus = 'Completed' | 'Airing' | 'Upcoming' | 'Cancelled' | 'On Hiatus' | 'Unknown';

export interface AnimeTitles {
  english: string;
  romaji: string;
  native: string;
  synonyms: string[];
}

export interface AnimeRelation {
  relation: string;
  id: number;
  title: string;
  format: string | null;
  status: string | null;
  year: number | null;
  cover: string | null;
}

export interface Anime {
  id: number;
  slug: string;
  title: string;
  titles: AnimeTitles;
  shortOverview: string;
  description?: string;
  format: string;
  status: AnimeStatus;
  rawStatus: string;
  statusDetail: string;
  year: number | null;
  season: string | null;
  decade: string | null;
  startDate: string | null;
  endDate: string | null;
  startDatePrecision: 'day' | 'month' | 'year' | 'unknown';
  episodes: number | null;
  duration: number | null;
  studios: string[];
  allStudios: string[];
  genres: string[];
  themes: string[];
  demographic: string;
  source: string;
  country: string;
  isAdult: boolean;
  averageScore: number | null;
  meanScore: number | null;
  popularity: number;
  favourites: number;
  trending: number;
  cover: string | null;
  banner: string | null;
  coverColor: string;
  trailer: { site: string; id: string; thumbnail: string | null } | null;
  nextAiringEpisode: { episode: number; airingAt: number } | null;
  externalLinks?: { site: string; url: string; type: string | null; language: string | null }[];
  siteUrl: string;
  relations?: AnimeRelation[];
  lastUpdatedAt: string | null;
  provenance: { source: string; sourceId: number; sourceUrl: string; checkedAt: string };
}

export interface CharacterRef {
  role: string;
  id: number;
  name: string;
  nativeName: string | null;
  image: string | null;
  siteUrl: string;
  voiceActors: { id: number; name: string; nativeName: string | null; image: string | null; siteUrl: string }[];
}

export interface StaffRef {
  role: string;
  id: number;
  name: string;
  nativeName: string | null;
  image: string | null;
  siteUrl: string;
}

export interface AnimeDetail {
  id: number;
  description?: string;
  relations?: AnimeRelation[];
  externalLinks?: Anime['externalLinks'];
  characters: CharacterRef[];
  staff: StaffRef[];
  recommendations: { id: number; rating: number }[];
}

export interface CountName { name: string; count: number }

export interface AnimeMeta {
  brand: string;
  tagline: string;
  lastUpdated: string;
  stats: {
    totalIndexed: number; publicIndexed: number; adultIndexed: number;
    upcoming: number; airing: number; completed: number; cancelled: number;
    movies: number; studios: number; franchises: number; genres: number; themes: number;
    withArtwork: number; withBanner: number; withScore: number;
    earliestYear: number; latestYear: number;
  };
  genres: CountName[];
  themes: CountName[];
  demographics: CountName[];
  formats: CountName[];
  sources: CountName[];
  statuses: CountName[];
  decades: CountName[];
  years: CountName[];
  featuredIds: number[];
  sequelIds?: number[];
  taxonomy: {
    genres: string[]; themes: string[]; demographics: string[];
    contentRatings: string[]; relationLabels: Record<string, string>;
  };
  attribution: { metadata: string; artwork: string; note: string };
}

export interface FranchiseEntry {
  id: number; slug: string; title: string; cover: string | null;
  format: string; status: string; year: number | null;
  startDate: string | null; averageScore: number | null; popularity: number;
}

export interface Franchise {
  id: string;
  name: string;
  flagshipId: number;
  artwork: string | null;
  cover: string | null;
  description: string;
  entryCount: number;
  totalPopularity: number;
  entries: FranchiseEntry[];
  relationships: { from: number; to: number; types: string[] }[];
  orders: { releaseOrder: number[]; chronologicalOrder: number[]; recommendedOrder: number[] };
  ordersDiffer: boolean;
  provenance: string;
}

export interface Studio {
  id: number | null;
  name: string;
  slug: string;
  description: string;
  siteUrl: string | null;
  country: string;
  isAnimationStudio: boolean;
  productionCount: number;
  animeIds: number[];
  source: string;
}

export interface SeasonIndex {
  key: string;
  season: string;
  year: number;
  animeIds: number[];
}

export interface EditorialCollection {
  id: string;
  label: string;
  type: string;
  description: string;
  ids: number[];
}

export interface SyncInfo {
  source: string;
  sourceUrl: string;
  startedAt: string;
  completedAt: string;
  durationSeconds: number;
  pagesRequested: number;
  pageErrors: number;
  apiRequests: number;
  retries: number;
  recordsFetched: number;
  enrichedRecords: number;
  /** Lower bound on the size of AniList's anime database, summed over the
   *  format/year partitions the full sweep walked. Null on slice-only syncs. */
  partitionsAnnounced?: number | null;
  /** Partitions that hit AniList's 5,000 clamp and had to be split further. */
  partitionsCapped?: string[] | null;
  status: string;
}

export interface SearchRow {
  id: number; slug: string; t: string; a: string; g: string; th: string;
  s: string; y: number | null; f: string; st: string; sc: number | null; p: number; adult: number;
}

export type LibraryStatus = 'Plan to Watch' | 'Watching' | 'Completed' | 'On Hold' | 'Dropped';

export interface PersonalEntry {
  status?: LibraryStatus;
  rating?: number; // 0-10 personal
  watchedEpisodes?: number;
  notes?: string;
  updatedAt?: string;
}

export interface CustomCollection {
  id: string;
  name: string;
  animeIds: number[];
  createdAt: string;
}

export interface AppSettings {
  theme: 'dark' | 'amoled' | 'light';
  accent: string;
  showAdult: boolean;
  reduceMotion: boolean;
}

/** The Sky: one entry per public title, in a compact wire format. */
export interface SkyStar {
  id: number;
  /** Release year; 0 when the source has none. */
  year?: number;
  x: number;
  y: number;
  /** rendered radius, scaled from popularity */
  r: number;
  /** brightness 0..1, from community score */
  b: number;
  /** constellation index */
  c: number;
  /** rank within its constellation (1 = brightest) */
  rank: number;
}

export interface SkyCluster {
  i: number;
  label: string;
  abbr: string;
  color: string;
  count: number;
  cx: number;
  cy: number;
  /** How to open this family in the Library, derived from its defining token. */
  filter?: { kind: 'genre' | 'theme'; value: string } | null;
}

/** sky.json as written by scripts/indexing/build-sky.mjs */
export interface SkyData {
  generated: string;
  count: number;
  size: number;
  clusters: SkyCluster[];
  stars: SkyStar[];
}
