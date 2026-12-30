/** Normalize AniList media into ANIVERSE's internal provenance-tracked schema. */

export function slugify(input) {
  return String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'untitled';
}

export function uniqueSlug(base, used) {
  let slug = base;
  let n = 2;
  while (used.has(slug)) slug = `${base}-${n++}`;
  used.add(slug);
  return slug;
}

const GENRE_TO_THEME = {
  'Action': ['Combat'], 'Adventure': ['Journey'], 'Comedy': [],
  'Drama': [], 'Ecchi': [], 'Fantasy': ['Magic'],
  'Horror': ['Supernatural'], 'Mahou Shoujo': ['Magic School'],
  'Mecha': ['Mecha'], 'Music': ['Music'], 'Mystery': ['Detective'],
  'Psychological': ['Psychological'], 'Romance': ['Romance'],
  'Sci-Fi': ['Sci-Fi'], 'Slice of Life': ['Slice of Life'],
  'Sports': ['Tournament'], 'Supernatural': ['Supernatural'],
  'Thriller': ['Suspense'],
};

export function deriveThemes(tags = [], genres = []) {
  const general = tags.filter((t) => t.isGeneralSpoiler || t.rank >= 60).map((t) => t.name);
  const fromGenres = genres.flatMap((g) => GENRE_TO_THEME[g] || []);
  return [...new Set([...general, ...fromGenres])].slice(0, 14);
}

/** Release certainty derived only from AniList status + date precision. */
export function releaseCertainty(media) {
  const { status, startDate } = media;
  if (status === 'CANCELLED') return 'Cancelled';
  if (status === 'HIATUS') return 'Delayed / Hiatus';
  if (status === 'FINISHED' || status === 'RELEASING') return 'Released';
  if (status !== 'NOT_YET_RELEASED') return 'Release Date Unknown';
  if (startDate?.year && startDate?.month && startDate?.day) return 'Officially Confirmed';
  if (startDate?.year && startDate?.month) return 'Confirmed Month';
  if (startDate?.year && media.season) return 'Confirmed Season';
  if (startDate?.year) return 'Expected Year';
  return 'Release Date Unknown';
}

export function formatDate(d) {
  if (!d?.year) return null;
  const m = String(d.month || 1).padStart(2, '0');
  const day = String(d.day || 1).padStart(2, '0');
  return `${d.year}-${m}-${day}`;
}

/** Strictly factual, spoiler-free overview assembled from verified metadata fields. */
export function buildShortOverview(m) {
  const title = m.title?.english || m.title?.romaji || m.title?.native || 'This title';
  const parts = [];
  const fmt = ({ MOVIE: 'film', OVA: 'OVA', ONA: 'web anime', SPECIAL: 'special', TV_SHORT: 'short series', MUSIC: 'music video' })[m.format] || 'anime series';
  parts.push(`${title} is a ${fmt}`);
  if (m.genres?.length) parts.push(`classified under ${m.genres.slice(0, 3).join(', ')}`);
  if (m.studios?.length) parts.push(`animated by ${m.studios.slice(0, 2).join(' / ')}`);
  if (m.seasonYear) parts.push(`first released in ${m.seasonYear}${m.season ? ` (${m.season})` : ''}`);
  let sentence = parts.filter(Boolean).join(', ') + '.';
  if (m.source && m.source !== 'ORIGINAL') {
    sentence += ` It is adapted from a ${m.source.toLowerCase().replace('_', ' ')}.`;
  } else if (m.source === 'ORIGINAL') {
    sentence += ' It is an original production.';
  }
  if (m.episodes) sentence += ` The catalogue lists ${m.episodes} ${m.episodes === 1 ? 'episode' : 'episodes'}.`;
  return sentence;
}

export function cleanDescription(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const FORMAT_MAP = {
  TV: 'TV', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special',
  MUSIC: 'Music', TV_SHORT: 'TV Short', CM: 'CM', PV: 'PV', UNKNOWN: 'Unknown',
};
const titleCaseEnum = (v) => (v ? v.charAt(0) + v.slice(1).toLowerCase() : null);

const STATUS_MAP = {
  FINISHED: 'Completed', RELEASING: 'Airing', NOT_YET_RELEASED: 'Upcoming',
  CANCELLED: 'Cancelled', HIATUS: 'On Hiatus',
};

const SOURCE_MAP = {
  ORIGINAL: 'Original', MANGA: 'Manga', LIGHT_NOVEL: 'Light Novel',
  VISUAL_NOVEL: 'Visual Novel', VIDEO_GAME: 'Video Game',
  NOVEL: 'Novel', OTHER: 'Other', WEB_NOVEL: 'Web Novel',
  COMIC: 'Comic', MULTIMEDIA_PROJECT: 'Multimedia Project',
};

export function normalizeAnime(raw, usedSlugs) {
  const title = raw.title || {};
  const english = title.english || '';
  const romaji = title.romaji || '';
  const native = title.native || '';
  const display = english || romaji || native || `Anime #${raw.id}`;
  const baseSlug = slugify(english || romaji || native);
  // Prefer stable id-suffixed slug only when collisions occur.
  const slug = uniqueSlug(baseSlug, usedSlugs);
  const studios = (raw.studios?.nodes || []).filter((s) => s.isAnimationStudio).map((s) => s.name);
  const allStudios = (raw.studios?.nodes || []).map((s) => s.name);
  const genres = raw.genres || [];
  const themes = deriveThemes(raw.tags || [], genres);
  const cover = raw.coverImage?.extraLarge || raw.coverImage?.large || null;
  const banner = raw.bannerImage || null;
  const startDate = formatDate(raw.startDate);
  const endDate = formatDate(raw.endDate);
  const year = raw.seasonYear || raw.startDate?.year || null;
  const nextAir = raw.nextAiringEpisode
    ? { episode: raw.nextAiringEpisode.episode, airingAt: raw.nextAiringEpisode.airingAt }
    : null;

  return {
    id: raw.id,
    slug,
    title: display,
    titles: {
      english, romaji, native,
      synonyms: (raw.synonyms || []).slice(0, 12),
    },
    shortOverview: buildShortOverview({
      ...raw, studios: studios.length ? studios : allStudios,
    }),
    description: cleanDescription(raw.description),
    format: FORMAT_MAP[raw.format] || raw.format || 'TV',
    status: STATUS_MAP[raw.status] || 'Unknown',
    rawStatus: raw.status,
    statusDetail: releaseCertainty(raw),
    year,
    season: titleCaseEnum(raw.season),
    decade: year ? `${Math.floor(year / 10) * 10}s` : null,
    startDate,
    endDate,
    startDatePrecision: raw.startDate?.day ? 'day' : raw.startDate?.month ? 'month' : raw.startDate?.year ? 'year' : 'unknown',
    episodes: raw.episodes ?? null,
    duration: raw.duration ?? null,
    studios: studios.length ? studios : allStudios,
    allStudios,
    genres,
    themes,
    demographic: (genres.find((g) => ['Shounen', 'Shoujo', 'Seinen', 'Josei', 'Kodomomuke'].includes(g))) || 'Unknown',
    source: SOURCE_MAP[raw.source] || 'Unknown',
    country: raw.countryOfOrigin || 'JP',
    isAdult: Boolean(raw.isAdult),
    averageScore: raw.averageScore ?? null, // AniList 0-100 scale
    meanScore: raw.meanScore ?? null,
    popularity: raw.popularity ?? 0,
    favourites: raw.favourites ?? 0,
    trending: raw.trending ?? 0,
    cover,
    banner,
    coverColor: raw.coverImage?.color || '#8B5CF6',
    trailer: raw.trailer?.site === 'youtube' && raw.trailer?.id
      ? { site: 'youtube', id: raw.trailer.id, thumbnail: raw.trailer.thumbnail || null }
      : null,
    nextAiringEpisode: nextAir,
    externalLinks: (raw.externalLinks || []).slice(0, 12).map((l) => ({
      site: l.site, url: l.url, type: l.type || null, language: l.language || null,
    })),
    siteUrl: raw.siteUrl || `https://anilist.co/anime/${raw.id}`,
    relations: (raw.relations?.edges || [])
      .filter((e) => e.node && e.node.type === 'ANIME')
      .map((e) => ({
        relation: e.relationType,
        id: e.node.id,
        title: e.node.title?.english || e.node.title?.romaji || '',
        format: e.node.format,
        status: e.node.status,
        year: e.node.seasonYear || e.node.startDate?.year || null,
        cover: e.node.coverImage?.large || null,
      })),
    lastUpdatedAt: raw.updatedAt ? new Date(raw.updatedAt * 1000).toISOString() : null,
    provenance: {
      source: 'AniList GraphQL API',
      sourceId: raw.id,
      sourceUrl: raw.siteUrl || `https://anilist.co/anime/${raw.id}`,
      checkedAt: new Date().toISOString(),
    },
  };
}
