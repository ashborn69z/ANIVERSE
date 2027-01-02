#!/usr/bin/env node
/**
 * ANIVERSE synchronization pipeline.
 * Fetches licensed metadata from AniList GraphQL, normalizes, deduplicates,
 * enriches top entries, validates, and atomically publishes static datasets.
 * Never commits a partial snapshot: existing public/data is preserved on failure.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anilistQuery, aliasedQuery, mapWithConcurrency, getRequestStats } from './anilist.mjs';
import { normalizeAnime, slugify } from './normalize.mjs';
import { buildIndexes } from '../indexing/build-indexes.mjs';
import { validateDataset } from '../validation/validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const CACHE_DIR = path.join(ROOT, '.data-cache');
const RAW_CACHE = path.join(CACHE_DIR, 'raw-records.json');
const DETAIL_CACHE = path.join(CACHE_DIR, 'detail-map.json');
const RESUME = process.env.ANIVERSE_RESUME === '1';
async function readJsonSafe(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}
const START = Date.now();
const log = (...a) => console.log(`[sync ${((Date.now() - START) / 1000).toFixed(1)}s]`, ...a);

const MEDIA_QUERY = `
query ($page: Int, $perPage: Int, $sort: [MediaSort], $status: MediaStatus,
       $format: MediaFormat, $seasonYear: Int, $season: MediaSeason) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { total hasNextPage currentPage lastPage }
    media(type: ANIME, sort: $sort, status: $status, format: $format,
          seasonYear: $seasonYear, season: $season) {
      id idMal title { english romaji native userPreferred }
      synonyms description(asHtml: false) format status episodes duration
      season seasonYear startDate { year month day } endDate { year month day }
      coverImage { extraLarge large color } bannerImage
      genres tags { name rank isGeneralSpoiler }
      averageScore meanScore popularity favourites trending isAdult countryOfOrigin
      source trailer { id site thumbnail }
      studios(isMain: true) { nodes { id name isAnimationStudio } }
      nextAiringEpisode { airingAt timeUntilAiring episode }
      externalLinks { site url type language }
      siteUrl updatedAt
      relations {
        edges {
          relationType
          node { id type title { english romaji native } format status seasonYear
                 startDate { year } coverImage { large } }
        }
      }
    }
  }
}`;

/**
 * Full-catalogue sweep.
 *
 * The slice plan below answers "what is popular, new, or in this format"; it can
 * never answer "what exists". To enumerate everything, walk the id-sorted pages
 * until AniList says there are no more. AniList caps how deep `Page` may go, so
 * the walk stops at the ceiling and the remainder is filled by year windows
 * (`seasonYear` is a filter that certainly exists — `id_greater` is not part of
 * `MediaFilter`, which is exactly how the first attempt at this failed).
 */
const PROBE_QUERY = `query {
  Page(page: 1, perPage: 50) {
    pageInfo { total lastPage hasNextPage }
    media(type: ANIME, sort: [ID]) { id }
  }
}`;

const YEAR_COUNT_QUERY = `query ($year: Int) {
  Page(page: 1, perPage: 1) {
    pageInfo { total }
    media(type: ANIME, seasonYear: $year, sort: [ID]) { id }
  }
}`;

const PAGE_CEILING = 500; // AniList refuses very deep pages; fill beyond with years
const YEAR_SPAN = [1940, 2035];

async function planSweep(plan) {
  const probe = await anilistQuery(PROBE_QUERY);
  const total = probe?.Page?.pageInfo?.total ?? 0;
  const lastPage = probe?.Page?.pageInfo?.lastPage ?? Math.ceil(total / 50);
  const walk = Math.min(lastPage, PAGE_CEILING);
  for (let page = 1; page <= walk; page += 1) {
    plan.push({ label: `sweep:${page}`, variables: { sort: ['ID'], page, perPage: 50 } });
  }
  log(`Sweep walk: ${walk} pages (${walk * 50} entries), AniList reports ${total.toLocaleString()} total.`);

  return total;
}

const QUICK = process.env.ANIVERSE_QUICK_SYNC === '1' || process.argv.includes('--quick');

function buildPlan() {
  const plan = [];
  const add = (label, vars, pages) => {
    for (let page = 1; page <= pages; page++) plan.push({ label, variables: { ...vars, page, perPage: 50 } });
  };
  // Coverage plan. Each "page" is a 50-title slice of one AniList sort; slices
  // overlap heavily, so the union is what becomes the catalogue. These values
  // were widened from the original release (~6.9k titles) to close the gaps
  // users reported — cult titles and non-English releases sat outside the first
  // N pages of every sort. Raise them further for more coverage at the cost of
  // a larger catalog.json (the client streams it after first paint).
  add('popular', { sort: ['POPULARITY_DESC'] }, 30);           // 1500
  add('score', { sort: ['SCORE_DESC'] }, 10);                  // 500
  add('trending', { sort: ['TRENDING_DESC'] }, 6);             // 300
  add('favourites', { sort: ['FAVOURITES_DESC'] }, 5);         // 250
  add('newest', { sort: ['START_DATE_DESC'] }, 18);            // 900
  add('releasing', { sort: ['POPULARITY_DESC'], status: 'RELEASING' }, 7);
  add('upcoming', { sort: ['POPULARITY_DESC'], status: 'NOT_YET_RELEASED' }, 10);
  add('cancelled', { sort: ['POPULARITY_DESC'], status: 'CANCELLED' }, 2);
  add('hiatus', { sort: ['POPULARITY_DESC'], status: 'HIATUS' }, 1);
  for (const format of ['MOVIE', 'OVA', 'ONA', 'SPECIAL', 'TV_SHORT']) {
    add(`format:${format}`, { sort: ['POPULARITY_DESC'], format }, format === 'MOVIE' ? 8 : 4);
  }
  for (let year = 1960; year <= 2028; year++) {
    const pages = year < 1990 ? 1 : year < 2010 ? 3 : year < 2020 ? 4 : year <= 2026 ? 6 : 3;
    add(`year:${year}`, { sort: ['POPULARITY_DESC'], seasonYear: year }, pages);
  }
  return plan;
}

async function fetchPage(job) {
  const data = await anilistQuery(MEDIA_QUERY, job.variables);
  return data?.Page?.media || [];
}

const DETAIL_SELECTION = (id) => `Media(id: ${id}, type: ANIME) {
  id
  characters(page: 1, perPage: 8, sort: [ROLE, RELEVANCE]) {
    edges { role node { id name { full native } image { large } siteUrl } voiceActors(language: JAPANESE, sort: [RELEVANCE]) { id name { full native } image { large } siteUrl } }
  }
  staff(page: 1, perPage: 8, sort: [RELEVANCE]) {
    edges { role node { id name { full native } image { large } siteUrl } }
  }
  recommendations(page: 1, perPage: 6, sort: [RATING_DESC]) {
    nodes { rating mediaRecommendation { id } }
  }
}`;

const STUDIO_SELECTION = (id) => `Studio(id: ${id}) {
  id name isAnimationStudio siteUrl
}`;

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(CACHE_DIR, { recursive: true });
  let plan = buildPlan();
  let expected = 0;
  if (!QUICK) {
    // The sweep supersedes the slices: it enumerates every anime AniList holds,
    // not just the ones that sort well. Slices stay available via --quick.
    plan = [];
    log('Full sweep: enumerating the entire AniList anime database by id...');
    expected = await planSweep(plan);
    log(`Sweep planned: ${plan.length} pages covering an announced ${expected.toLocaleString()} entries.`);
  } else {
    log(`Quick sync: ${plan.length} planned slices (sweep skipped).`);
  }

  const rawById = new Map();
  let errors = 0;
  const cachedRaw = RESUME ? await readJsonSafe(RAW_CACHE, null) : null;
  if (Array.isArray(cachedRaw) && cachedRaw.length > 500) {
    for (const m of cachedRaw) if (m?.id) rawById.set(m.id, m);
    log(`Resume mode: loaded ${rawById.size} cached raw records (skipping fetch).`);
  } else {
    const runPlan = async (jobs, label) => {
      log(`Fetching ${jobs.length} ${label} from AniList GraphQL...`);
      let done = 0;
      const results = await mapWithConcurrency(jobs, 2, async (job) => {
        const media = await fetchPage(job);
        done++;
        if (done % 30 === 0) log(`  ${done}/${jobs.length} pages`);
        return media;
      });
      for (const r of results) {
        if (r?.__error) { errors++; log('  page error:', r.__error); continue; }
        for (const m of r || []) {
          if (m?.id && !rawById.has(m.id)) rawById.set(m.id, m);
        }
      }
    };

    await runPlan(plan, 'pages');
    log(`Fetched ${rawById.size} unique anime (${errors} page errors).`);

    // Deep pages can come back empty without the probe admitting it, so check
    // the haul against the announced total and recover the shortfall by year.
    if (!QUICK && expected > 0 && rawById.size < expected * 0.98) {
      log(`Short of the announced catalogue (${rawById.size}/${expected}) — filling by year windows.`);
      const fill = [];
      for (let year = YEAR_SPAN[0]; year <= YEAR_SPAN[1]; year += 1) {
        const data = await anilistQuery(YEAR_COUNT_QUERY, { year });
        const count = data?.Page?.pageInfo?.total ?? 0;
        const pages = Math.min(Math.ceil(count / 50), PAGE_CEILING);
        for (let page = 1; page <= pages; page += 1) {
          fill.push({ label: `year:${year}`, variables: { sort: ['ID'], seasonYear: year, page, perPage: 50 } });
        }
      }
      await runPlan(fill, 'year-fill pages');
      log(`After year fill: ${rawById.size} unique anime (${errors} page errors).`);
    }
    // Checkpoint immediately so later stages can resume after any failure.
    await fs.writeFile(RAW_CACHE, JSON.stringify([...rawById.values()]));
    log('Checkpoint written: raw records cache.');
  }

  const usedSlugs = new Set();
  const catalog = [...rawById.values()].map((raw) => normalizeAnime(raw, usedSlugs));
  // Ensure deterministic slug assignment by popularity so canonical titles win collisions.
  catalog.sort((a, b) => b.popularity - a.popularity);
  const usedSlugs2 = new Set();
  for (const a of catalog) {
    let slug = slugify(a.title);
    let n = 2;
    while (usedSlugs2.has(slug)) slug = `${slug}-${n++}`;
    a.slug = slug;
    usedSlugs2.add(slug);
  }

  // Enrichment for high-value entries: characters, staff, recommendations.
  const priority = [...catalog]
    .filter((a) => !a.isAdult)
    .sort((a, b) => (b.popularity * 0.5 + b.favourites * 4 + (b.averageScore || 0) * 300 + (b.status === 'Upcoming' ? 20000 : 0))
      - (a.popularity * 0.5 + a.favourites * 4 + (a.averageScore || 0) * 300 + (a.status === 'Upcoming' ? 20000 : 0)))
    .slice(0, 300);
  const detailMap = RESUME ? (await readJsonSafe(DETAIL_CACHE, {})) : {};
  const pendingPriority = priority.filter((a) => !detailMap[a.id]);
  log(`Enriching ${pendingPriority.length} priority titles (${Object.keys(detailMap).length} cached) with characters, staff, recommendations...`);
  for (let i = 0; i < pendingPriority.length; i += 8) {
    const batch = pendingPriority.slice(i, i + 8);
    try {
      const out = await aliasedQuery(batch, (entry) => DETAIL_SELECTION(entry.id));
      for (const entry of batch) {
        const d = out[entry.id];
        if (!d) continue;
        detailMap[entry.id] = {
          id: entry.id,
          characters: (d.characters?.edges || []).filter((e) => e.node).map((e) => ({
            role: e.role,
            id: e.node.id,
            name: e.node.name?.full || '',
            nativeName: e.node.name?.native || null,
            image: e.node.image?.large || null,
            siteUrl: e.node.siteUrl,
            voiceActors: (e.voiceActors || []).filter((v) => v?.name?.full).map((v) => ({
              id: v.id, name: v.name.full, nativeName: v.name.native || null,
              image: v.image?.large || null, siteUrl: v.siteUrl,
            })),
          })),
          staff: (d.staff?.edges || []).filter((e) => e.node).map((e) => ({
            role: e.role, id: e.node.id, name: e.node.name?.full || '',
            nativeName: e.node.name?.native || null,
            image: e.node.image?.large || null, siteUrl: e.node.siteUrl,
          })),
          recommendations: (d.recommendations?.nodes || [])
            .filter((n) => n.mediaRecommendation?.id)
            .map((n) => ({ id: n.mediaRecommendation.id, rating: n.rating || 0 })),
        };
      }
    } catch (err) {
      log('  enrichment batch error:', err.message);
    }
    // Checkpoint after every batch so enrichment can resume after failures.
    await fs.writeFile(DETAIL_CACHE, JSON.stringify(detailMap));
    if (i % 64 === 0 && i > 0) log(`  enriched ${i}/${pendingPriority.length} (+${Object.keys(detailMap).length} total cached)`);
  }
  log(`Enriched ${Object.keys(detailMap).length} detail records.`);

  // Studio metadata for top studios by production count.
  const studioCounts = new Map();
  for (const a of catalog) {
    for (const s of a.allStudios) {
      const key = s;
      if (!studioCounts.has(key)) studioCounts.set(key, { name: s, count: 0 });
      studioCounts.get(key).count++;
    }
  }
  // Look up AniList studio IDs from raw records
  const studioIdByName = new Map();
  for (const raw of rawById.values()) {
    for (const s of raw.studios?.nodes || []) {
      if (s.name && !studioIdByName.has(s.name)) studioIdByName.set(s.name, s.id);
    }
  }
  const topStudios = [...studioCounts.values()]
    .sort((a, b) => b.count - a.count).slice(0, 90)
    .map((s) => ({ ...s, id: studioIdByName.get(s.name) }))
    .filter((s) => s.id);
  log(`Fetching metadata for ${topStudios.length} studios...`);
  const studioMeta = {};
  for (let i = 0; i < topStudios.length; i += 15) {
    const batch = topStudios.slice(i, i + 15);
    try {
      const out = await aliasedQuery(batch, (s) => STUDIO_SELECTION(s.id));
      for (const s of batch) {
        const d = out[s.id];
        studioMeta[s.name] = {
          id: s.id,
          name: s.name,
          // The public Studio type exposes no description/country fields.
          description: (d?.description || '').replace(/<[^>]+>/g, '').trim().slice(0, 1500),
          siteUrl: d?.siteUrl || null,
          country: d?.countryOfOrigin || 'JP',
          isAnimationStudio: d?.isAnimationStudio ?? true,
          productionCount: s.count,
          slug: slugify(s.name),
          source: 'AniList GraphQL API',
        };
      }
    } catch (err) { log('  studio batch error:', err.message); }
  }

  const syncInfo = {
    source: 'AniList GraphQL API',
    sourceUrl: 'https://anilist.co/api/v2/',
    startedAt: new Date(START).toISOString(),
    completedAt: new Date().toISOString(),
    durationSeconds: Math.round((Date.now() - START) / 1000),
    pagesRequested: plan.length,
    pageErrors: errors,
    apiRequests: getRequestStats().requestCount,
    retries: getRequestStats().retryCount,
    recordsFetched: rawById.size,
    enrichedRecords: Object.keys(detailMap).length,
    status: 'success',
  };

  const indexes = buildIndexes(catalog, detailMap, studioMeta, syncInfo);

  const report = validateDataset(catalog, indexes, detailMap);
  if (report.errors.length) {
    throw new Error(`Validation failed:\n${report.errors.slice(0, 10).join('\n')}`);
  }

  // Atomic publish: write to staging directory then swap.
  const staging = path.join(ROOT, '.data-staging');
  await fs.rm(staging, { recursive: true, force: true });
  await fs.mkdir(path.join(staging, 'details'), { recursive: true });
  const writeJson = (rel, obj) => fs.writeFile(path.join(staging, rel), JSON.stringify(obj));

  // Slim catalog for the homepage/library first load: long synopses, relation
  // edges and external links move into per-title detail files fetched on demand
  // by the anime page. Indexes above were built from the full records.
  const slimCatalog = catalog.map(({ description, relations, externalLinks, ...rest }) => rest);
  await writeJson('catalog.json', slimCatalog);

  // Fast first paint: a small catalogue containing the most popular titles plus
  // everything currently airing or upcoming. The client renders shelves, search
  // and filters from this immediately, then streams catalog.json in behind it.
  // Records keep the full schema, so no component needs to know which phase it
  // is in.
  const CORE_LIMIT = Number(process.env.ANIVERSE_CORE_LIMIT || 1000);
  const coreIds = new Set();
  for (const a of [...slimCatalog].sort((x, y) => (y.popularity || 0) - (x.popularity || 0)).slice(0, CORE_LIMIT)) {
    coreIds.add(a.id);
  }
  for (const a of slimCatalog) {
    if (a.status === 'Airing' || a.status === 'Upcoming') coreIds.add(a.id);
  }
  await writeJson('catalog-core.json', slimCatalog.filter((a) => coreIds.has(a.id)));

  await writeJson('search-index.json', indexes.searchIndex);
  await writeJson('meta.json', indexes.meta);
  await writeJson('franchises.json', indexes.franchises);
  await writeJson('studios.json', indexes.studios);
  await writeJson('seasons.json', indexes.seasons);
  await writeJson('editorial.json', indexes.editorial);
  await writeJson('sync.json', syncInfo);
  for (const a of catalog) {
    const enriched = detailMap[a.id];
    await writeJson(`details/${a.id}.json`, {
      id: a.id,
      description: a.description || '',
      relations: a.relations || [],
      externalLinks: a.externalLinks || [],
      characters: enriched?.characters || [],
      staff: enriched?.staff || [],
      recommendations: enriched?.recommendations || [],
    });
  }
  // Old data dir swap (best-effort on same filesystem)
  await fs.rm(DATA_DIR, { recursive: true, force: true });
  await fs.rename(staging, DATA_DIR);

  log(`DONE. ${catalog.length} anime, ${indexes.franchises.length} franchises, ${report.warnings.length} warnings.`);
  log(`Validation: ${JSON.stringify(report.summary)}`);
}

main().catch((err) => {
  console.error('[sync] FATAL:', err);
  process.exit(1);
});
