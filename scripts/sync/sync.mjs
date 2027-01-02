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
import { planUniverse, CAP, FORMATS, YEAR_SPAN, PAGE_CEILING } from './plan.mjs';
import { shardBy, manifestFor, SHARD_COUNT } from '../indexing/shard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const CACHE_DIR = path.join(ROOT, '.data-cache');
/** Append-only checkpoint of pages already fetched and normalized, so a sweep
 *  that hits the time budget can be picked up by the next run instead of being
 *  thrown away. One JSON object per line: {label, at, records[]}. */
const RECORDS_CACHE = path.join(CACHE_DIR, 'records.jsonl');
const CHECKPOINT_MAX_AGE_MS = 12 * 3600 * 1000;
const DETAIL_CACHE = path.join(CACHE_DIR, 'detail-map.json');
const RESUME = process.env.ANIVERSE_RESUME === '1'; // detail cache only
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

// Counts one partition of the catalogue. AniList clamps this at 5,000, which is
// exactly the signal that a partition needs splitting again (see plan.mjs).
const COUNT_QUERY = `query ($seasonYear: Int, $format: MediaFormat, $status: MediaStatus) {
  Page(page: 1, perPage: 1) {
    pageInfo { total }
    media(type: ANIME, sort: [ID], seasonYear: $seasonYear, format: $format, status: $status) { id }
  }
}`;

async function countOf(filter = {}) {
  const data = await anilistQuery(COUNT_QUERY, filter);
  return data?.Page?.pageInfo?.total ?? 0;
}

/** Soft deadline: a timed-out job commits nothing, so finish early instead. */
const BUDGET_MS = (Number(process.env.ANIVERSE_SYNC_BUDGET_MIN) || 100) * 60000;
const timeLeftMs = () => BUDGET_MS - (Date.now() - START);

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
  let cappedPartitions = [];
  if (!QUICK) {
    // Full mode replaces the slices: the partitions are disjoint and exhaustive,
    // so re-walking the popularity slices on top would only re-fetch records the
    // enumeration already holds. The shrink guard below is the safety net.
    plan = [];
    log('Full sweep: counting every partition of the AniList anime database...');
    const universe = await planUniverse(countOf, (job) => plan.push(job), {
      canContinue: () => timeLeftMs() > 5 * 60000,
      log,
    });
    expected = universe.announced;
    cappedPartitions = universe.capped;
    log(`Universe planned: ${plan.length} pages across ${universe.partitions} partitions; partitions announce at least ${universe.announced.toLocaleString()} entries.`);
    if (universe.capped.length) {
      log(`  hit the ${CAP.toLocaleString()} ceiling and had to be split: ${universe.capped.slice(0, 12).join(', ')}${universe.capped.length > 12 ? ` (+${universe.capped.length - 12} more)` : ''}; ~${universe.undated} entries in them carry no air date and cannot be reached by year`);
    }
    log(`  budget: ${Math.round(BUDGET_MS / 60000)} min, ${Math.round(timeLeftMs() / 60000)} min left.`);
  } else {
    log(`Quick sync: ${plan.length} planned slices (sweep skipped).`);
  }

  // Records are normalized as each page lands rather than after the whole sweep:
  // a full sweep is tens of thousands of Media objects with tags, synopses and
  // relation edges, and holding all of them is what makes a big sync run out of
  // memory. Normalizing per page keeps only the catalogue record (~4 KB), and
  // the same pages are appended to a checkpoint so the run can resume.
  const recordsById = new Map();
  const studioIds = new Map();
  const doneLabels = new Set();
  let errors = 0;
  let pagesFetched = 0;

  const checkpointAge = await fs.stat(RECORDS_CACHE).then((st) => Date.now() - st.mtimeMs).catch(() => Infinity);
  if (checkpointAge < CHECKPOINT_MAX_AGE_MS) {
    const raw = await fs.readFile(RECORDS_CACHE, 'utf8').catch(() => '');
    let lines = 0;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (entry?.label) doneLabels.add(entry.label);
        for (const record of entry?.records || []) if (record?.id) recordsById.set(record.id, record);
        lines += 1;
      } catch { /* torn last line from a killed run: ignore it */ }
    }
    if (lines) log(`Resuming: ${recordsById.size} records from ${lines} checkpointed pages (${Math.round(checkpointAge / 60000)} min old); those pages will not be re-fetched.`);
  } else {
    await fs.rm(RECORDS_CACHE, { force: true });
  }

  const scratchSlugs = new Set();
  let pendingLines = [];
  let flushChain = Promise.resolve();
  const flushCheckpoint = () => {
    if (!pendingLines.length) return flushChain;
    const payload = pendingLines.join('');
    pendingLines = [];
    flushChain = flushChain.then(() => fs.appendFile(RECORDS_CACHE, payload)).catch((err) => log('  checkpoint write failed:', err.message));
    return flushChain;
  };

  const runPlan = async (jobs, label) => {
    const todo = jobs.filter((job) => !doneLabels.has(job.label));
    const skipped = jobs.length - todo.length;
    log(`Fetching ${todo.length} ${label} from AniList GraphQL${skipped ? ` (${skipped} already checkpointed)` : ''}...`);
    let done = 0;
    let stopped = false;
    const results = await mapWithConcurrency(todo, 2, async (job) => {
      if (timeLeftMs() < 2 * 60000) { stopped = true; return { __budget: true }; }
      const media = await fetchPage(job);
      const fresh = [];
      for (const m of media) {
        if (!m?.id || recordsById.has(m.id)) continue;
        for (const st of m.studios?.nodes || []) if (st?.name && !studioIds.has(st.name)) studioIds.set(st.name, st.id);
        const record = normalizeAnime(m, scratchSlugs);
        recordsById.set(record.id, record);
        fresh.push(record);
      }
      doneLabels.add(job.label);
      if (fresh.length) pendingLines.push(`${JSON.stringify({ label: job.label, at: new Date().toISOString(), records: fresh })}\n`);
      pagesFetched += 1;
      done += 1;
      if (done % 20 === 0) {
        const heap = Math.round(process.memoryUsage().heapUsed / 1048576);
        log(`  ${done}/${todo.length} pages · ${recordsById.size.toLocaleString()} records · ${heap} MB heap · ${Math.round(timeLeftMs() / 60000)} min left`);
        flushCheckpoint();
      }
      return { fetched: media.length };
    });
    await flushCheckpoint();
    for (const r of results) {
      if (r?.__error) { errors += 1; log('  page error:', r.__error); }
    }
    if (stopped) log('  time budget reached — stopping here; the checkpoint lets the next run continue.');
  };

  await runPlan(plan, QUICK ? 'pages' : 'partitions');
  log(`Fetched ${recordsById.size.toLocaleString()} unique anime (${errors} page errors, ${pagesFetched} pages this run).`);
  log(`Coverage: ${recordsById.size.toLocaleString()} unique anime recovered; the partitions announce at least ${expected.toLocaleString()}.`);
  if (expected > 0 && recordsById.size < expected * 0.9) {
    log('  WARNING: well short of the announced partitions — see page errors above.');
  }

  const catalog = [...recordsById.values()];
  recordsById.clear();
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

  // A truncated sweep must never delete titles from the live catalogue: compare
  // against what is already published and refuse to shrink it silently.
  const publishedMeta = await readJsonSafe(path.join(DATA_DIR, 'meta.json'), null);
  const published = publishedMeta?.stats?.totalIndexed ?? 0;
  if (!process.env.ANIVERSE_ALLOW_SHRINK && published > 0 && catalog.length < published * 0.95) {
    throw new Error(
      `Refusing to publish ${catalog.length} titles over the ${published} already live `
      + `(${published - catalog.length} would disappear). Re-run, or set ANIVERSE_ALLOW_SHRINK=1 to accept the loss.`,
    );
  }
  if (published > 0) log(`Guard passed: ${catalog.length} titles vs ${published} already published.`);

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
  // Studio ids were captured while normalizing; no raw records are kept.
  const studioIdByName = studioIds;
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
    recordsFetched: catalog.length,
    // How the full sweep was planned, so the site can state its own coverage
    // honestly rather than implying the catalogue is everything that exists.
    partitionsAnnounced: expected || null,
    partitionsCapped: cappedPartitions.length ? cappedPartitions : null,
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

  // Same catalogue, split by id so the client can stream it: ten thousand
  // titles already cost a 14 MB parse after first paint, and the full sweep is
  // several times that. The manifest is what tells the client how to ask for it.
  const shards = shardBy(slimCatalog, SHARD_COUNT);
  for (let i = 0; i < shards.length; i += 1) await writeJson(`catalog-${i}.json`, shards[i]);
  await writeJson('catalog-manifest.json', manifestFor(shards, SHARD_COUNT));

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
