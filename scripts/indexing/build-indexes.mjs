/** Build ANIVERSE static search, taxonomy, franchise, season and editorial indexes. */

const RELATION_LABELS = {
  SEQUEL: 'Sequel', PREQUEL: 'Prequel', PARENT: 'Parent Story',
  SIDE_STORY: 'Side Story', CHARACTER: 'Character Spin-off',
  SPIN_OFF: 'Spin-off', ALTERNATIVE: 'Alternate Version',
  ALTERNATIVE_TIMELINE: 'Alternate Timeline', SOURCE: 'Adaptation Source',
  COMPILATION: 'Compilation', CONTAINS: 'Contains',
};

const countBy = (items, fn) => {
  const m = new Map();
  for (const item of items) {
    for (const key of fn(item) || []) {
      if (!key) continue;
      m.set(key, (m.get(key) || 0) + 1);
    }
  }
  return [...m.entries()].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)));
};

export function buildFranchises(catalog, details) {
  const byId = new Map(catalog.map((a) => [a.id, a]));
  const edges = new Map(); // id -> Set(relatedId)
  const edgeTypes = new Map(); // "min:max" -> Set(relation types)

  const addEdge = (a, b, type) => {
    if (!byId.has(a) || !byId.has(b) || a === b) return;
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    edges.get(a).add(b);
    edges.get(b).add(a);
    const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
    if (!edgeTypes.has(key)) edgeTypes.set(key, new Set());
    edgeTypes.get(key).add(type);
  };

  for (const a of catalog) {
    for (const r of a.relations || []) addEdge(a.id, r.id, r.relation);
    const d = details[a.id];
    for (const rec of d?.recommendations || []) {
      // Recommendations are NOT franchise relations — never merge on them.
      void rec;
    }
  }

  const visited = new Set();
  const franchises = [];
  for (const anime of catalog) {
    if (visited.has(anime.id) || !edges.has(anime.id)) continue;
    const component = [];
    const queue = [anime.id];
    visited.add(anime.id);
    while (queue.length) {
      const cur = queue.shift();
      component.push(cur);
      for (const next of edges.get(cur) || []) {
        if (!visited.has(next)) { visited.add(next); queue.push(next); }
      }
    }
    if (component.length < 2) continue;
    const entries = component.map((id) => byId.get(id)).filter(Boolean);
    const set = new Set(component);
    const relationships = [];
    for (const [key, types] of edgeTypes.entries()) {
      const [a, b] = key.split(':').map(Number);
      if (!set.has(a) || !set.has(b)) continue;
      relationships.push({ from: a, to: b, types: [...types] });
    }
    // Release order: chronological by actual start date.
    const releaseOrder = [...entries].sort((x, y) =>
      (x.startDate || '9999').localeCompare(y.startDate || '9999') || x.id - y.id).map((e) => e.id);
    // Chronological (story timeline) approximated by prequel/sequel DAG when available.
    const prequelOf = new Map();
    for (const a of entries) {
      for (const r of a.relations || []) {
        if (set.has(r.id) && r.relation === 'PREQUEL') prequelOf.set(a.id, r.id);
        if (set.has(r.id) && r.relation === 'SEQUEL') prequelOf.set(r.id, a.id);
      }
    }
    const indeg = new Map(entries.map((e) => [e.id, 0]));
    for (const [after, before] of prequelOf.entries()) {
      if (indeg.has(after) && indeg.has(before)) indeg.set(after, (indeg.get(after) || 0) + 1);
    }
    const q = entries.filter((e) => !indeg.get(e.id)).map((e) => e.id).sort((a, b) => a - b);
    const chronological = [];
    while (q.length) {
      const id = q.shift();
      chronological.push(id);
      for (const [after, before] of prequelOf.entries()) {
        if (before === id) {
          indeg.set(after, indeg.get(after) - 1);
          if (indeg.get(after) === 0) { q.push(after); q.sort((a, b) => a - b); }
        }
      }
    }
    for (const id of releaseOrder) if (!chronological.includes(id)) chronological.push(id);
    // Recommended: core prequel/sequel spine first, then side stories, compilations, alternates.
    const sideTypes = new Set(['SIDE_STORY', 'CHARACTER', 'SPIN_OFF', 'COMPILATION', 'ALTERNATIVE', 'ALTERNATIVE_TIMELINE', 'SOURCE']);
    const sideIds = new Set();
    for (const a of entries) {
      for (const e of relationships) {
        if (!e.types.some((t) => sideTypes.has(t))) continue;
        if (e.from === a.id) sideIds.add(e.to);
        if (e.to === a.id) sideIds.add(e.from);
      }
    }
    const recommended = [
      ...chronological.filter((id) => !sideIds.has(id)),
      ...chronological.filter((id) => sideIds.has(id)),
    ];

    const flagship = [...entries].sort((a, b) => b.popularity - a.popularity)[0];
    franchises.push({
      id: `franchise-${Math.min(...component)}`,
      name: flagship.title,
      flagshipId: flagship.id,
      artwork: flagship.banner || flagship.cover,
      cover: flagship.cover,
      description: flagship.description || flagship.shortOverview,
      entryCount: entries.length,
      totalPopularity: entries.reduce((s, e) => s + e.popularity, 0),
      entries: entries.map((e) => ({
        id: e.id, slug: e.slug, title: e.title, cover: e.cover,
        format: e.format, status: e.status, year: e.year,
        startDate: e.startDate, averageScore: e.averageScore,
        popularity: e.popularity,
      })),
      relationships,
      orders: { releaseOrder, chronologicalOrder: chronological, recommendedOrder: recommended },
      ordersDiffer: JSON.stringify(releaseOrder) !== JSON.stringify(chronological),
      provenance: 'Derived from AniList official media relations',
    });
  }
  return franchises
    .sort((a, b) => b.totalPopularity - a.totalPopularity)
    .slice(0, 180);
}

export function buildIndexes(catalog, details, studioMeta, syncInfo) {
  const byId = new Map(catalog.map((a) => [a.id, a]));
  const active = catalog.filter((a) => !a.isAdult);

  const searchIndex = catalog.map((a) => ({
    id: a.id, slug: a.slug, t: a.title,
    a: [a.titles.english, a.titles.romaji, a.titles.native, ...(a.titles.synonyms || [])]
      .filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' | '),
    g: a.genres.join(', '), th: a.themes.join(', '),
    s: a.allStudios.join(', '), y: a.year, f: a.format, st: a.status,
    sc: a.averageScore, p: a.popularity, adult: a.isAdult ? 1 : 0,
  }));

  const genres = countBy(active, (a) => a.genres);
  const themes = countBy(active, (a) => a.themes);
  const demographics = countBy(active, (a) => [a.demographic]);
  const formats = countBy(catalog, (a) => [a.format]);
  const sources = countBy(active, (a) => [a.source]);
  const statuses = countBy(catalog, (a) => [a.status]);
  const decades = countBy(catalog, (a) => [a.decade]).sort((a, b) => a.name.localeCompare(b.name));
  const years = countBy(catalog, (a) => [a.year]).map((y) => ({ name: String(y.name), count: y.count })).sort((a, b) => Number(b.name) - Number(a.name));

  const studiosMap = new Map();
  for (const [name, meta] of Object.entries(studioMeta)) studiosMap.set(name, {
    ...meta, animeIds: [],
  });
  for (const a of active) {
    for (const name of a.allStudios) {
      if (!studiosMap.has(name)) {
        studiosMap.set(name, {
          id: null, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          description: '', siteUrl: null, country: 'JP', isAnimationStudio: true,
          productionCount: 0, animeIds: [], source: 'AniList GraphQL API',
        });
      }
      const s = studiosMap.get(name);
      s.animeIds.push(a.id);
      s.productionCount = s.animeIds.length;
    }
  }
  const studios = [...studiosMap.values()].sort((a, b) => b.animeIds.length - a.animeIds.length);

  const seasonsMap = new Map();
  for (const a of active) {
    if (!a.year || !a.season) continue;
    const key = `${a.season.toLowerCase()}-${a.year}`;
    if (!seasonsMap.has(key)) seasonsMap.set(key, { key, season: a.season, year: a.year, animeIds: [] });
    seasonsMap.get(key).animeIds.push(a.id);
  }
  const seasons = [...seasonsMap.values()].sort((a, b) =>
    b.year - a.year || ['Winter', 'Spring', 'Summer', 'Fall'].indexOf(a.season) - ['Winter', 'Spring', 'Summer', 'Fall'].indexOf(b.season));

  const franchises = buildFranchises(catalog, details);

  const pickIds = (pred, sort, limit = 40) => active.filter(pred).sort(sort).slice(0, limit).map((a) => a.id);
  const byPop = (a, b) => b.popularity - a.popularity;
  const byScore = (a, b) => (b.averageScore || 0) - (a.averageScore || 0) || b.popularity - a.popularity;
  const editorial = [
    {
      id: 'essential-classics', label: 'Essential Anime Classics', type: 'Editorial',
      description: 'Highly rated, widely popular anime released before 2011 — foundational works of the medium.',
      ids: pickIds((a) => a.year && a.year <= 2010 && (a.averageScore || 0) >= 78, byPop),
    },
    {
      id: 'hidden-masterpieces', label: 'Hidden Masterpieces', type: 'Editorial',
      description: 'Strong community scores with comparatively low mainstream popularity.',
      ids: pickIds((a) => (a.averageScore || 0) >= 77 && a.popularity < 60000, byScore),
    },
    {
      id: 'greatest-movies', label: 'Greatest Anime Movies', type: 'Editorial',
      description: 'The highest-rated feature films in the indexed catalogue.',
      ids: pickIds((a) => a.format === 'Movie' && (a.averageScore || 0) >= 78, byScore),
    },
    {
      id: 'best-psychological', label: 'Best Psychological Anime', type: 'Editorial',
      description: 'Top-rated titles tagged Psychological or Thriller.',
      ids: pickIds((a) => a.genres.some((g) => ['Psychological', 'Thriller', 'Mystery'].includes(g)) && (a.averageScore || 0) >= 78, byScore),
    },
    {
      id: 'short-worth-watching', label: 'Short Anime Worth Watching', type: 'Editorial',
      description: 'Complete stories told in 13 episodes or fewer.',
      ids: pickIds((a) => a.episodes && a.episodes <= 13 && a.format === 'TV' && (a.averageScore || 0) >= 76, byScore),
    },
    {
      id: 'beginner-gateway', label: 'Best Anime For Beginners', type: 'Editorial',
      description: 'Widely acclaimed, accessible entry points selected by editorial criteria (score and popularity).',
      ids: pickIds((a) => (a.averageScore || 0) >= 80 && a.popularity >= 250000 && a.format === 'TV', byPop),
    },
    {
      id: 'worldbuilding', label: 'Exceptional Worldbuilding', type: 'Editorial',
      description: 'Highly rated Fantasy and Sci-Fi worlds with extensive episode counts.',
      ids: pickIds((a) => a.genres.some((g) => ['Fantasy', 'Sci-Fi'].includes(g)) && (a.episodes || 0) >= 24 && (a.averageScore || 0) >= 78, byScore),
    },
    {
      id: 'historical-epics', label: 'Historical & War Epics', type: 'Editorial',
      description: 'Acclaimed anime tagged Historical or Military.',
      ids: pickIds((a) => a.genres.some((g) => ['Historical', 'Military', 'War'].includes(g)) && (a.averageScore || 0) >= 75, byScore),
    },
    {
      id: 'slice-of-life', label: 'Comfort Viewing', type: 'Editorial',
      description: 'Highly rated Slice of Life and Comedy titles.',
      ids: pickIds((a) => a.genres.some((g) => ['Slice of Life', 'Comedy'].includes(g)) && (a.averageScore || 0) >= 77, byScore),
    },
  ].map((c) => ({ ...c, ids: c.ids.filter(Boolean) }));

  const stats = {
    totalIndexed: catalog.length,
    publicIndexed: active.length,
    adultIndexed: catalog.length - active.length,
    upcoming: active.filter((a) => a.status === 'Upcoming').length,
    airing: active.filter((a) => a.status === 'Airing').length,
    completed: active.filter((a) => a.status === 'Completed').length,
    cancelled: active.filter((a) => a.status === 'Cancelled').length,
    movies: active.filter((a) => a.format === 'Movie').length,
    studios: studios.length,
    franchises: franchises.length,
    genres: genres.length,
    themes: themes.length,
    withArtwork: active.filter((a) => a.cover).length,
    withBanner: active.filter((a) => a.banner).length,
    withScore: active.filter((a) => a.averageScore != null).length,
    earliestYear: Math.min(...catalog.map((a) => a.year).filter(Boolean)),
    latestYear: Math.max(...catalog.map((a) => a.year).filter(Boolean)),
  };

  const meta = {
    brand: 'ANIVERSE', tagline: 'EVERY STORY. EVERY WORLD. EVERY ANIME.',
    lastUpdated: syncInfo.completedAt,
    stats, genres, themes, demographics, formats, sources, statuses, decades, years,
    featuredIds: pickIds((a) => a.banner && (a.averageScore || 0) >= 80 && a.popularity > 100000, byPop, 14),
    sequelIds: catalog.filter((a) => (a.relations || []).some((r) => r.relation === 'SEQUEL')).map((a) => a.id),
    taxonomy: {
      genres: genres.map((g) => g.name),
      themes: themes.map((t) => t.name),
      demographics: ['Shounen', 'Shoujo', 'Seinen', 'Josei', 'Kodomomuke', 'Unknown'],
      contentRatings: ['General Audience', 'Teen', 'Mature (17+)', 'Adult (18+)'],
      relationLabels: RELATION_LABELS,
    },
    attribution: {
      metadata: 'AniList GraphQL API (https://anilist.co/api/v2/)',
      artwork: 'Cover and banner URLs are served by AniList CDN for informational reference only; copyright remains with respective rights holders.',
      note: 'ANIVERSE is an informational encyclopedia and does not host or stream copyrighted anime.',
    },
  };

  return { searchIndex, meta, franchises, studios, seasons, editorial };
}
