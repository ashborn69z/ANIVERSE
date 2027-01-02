import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planUniverse, CAP, FORMATS, YEAR_SPAN, PAGE_CEILING, PER_PAGE } from '../scripts/sync/plan.mjs';

/** Build a fake AniList where each (format, year) holds `density` records. */
function fakeAniList({ perFormat, perYear, undated = 0 }) {
  return async (filter = {}) => {
    if (filter.seasonYear != null) return perYear;
    const format = filter.format;
    const base = perFormat[format] ?? 0;
    // A capped format still reports exactly CAP, never its true size.
    return base >= CAP ? CAP : base + (undated && format === 'TV' ? 0 : 0);
  };
}

test('formats under the ceiling are walked in full, page for page', async () => {
  const jobs = [];
  const perFormat = { TV: 1_000, TV_SHORT: 120, MOVIE: 640, SPECIAL: 51, OVA: 333, ONA: 50, MUSIC: 0 };
  const stats = await planUniverse(fakeAniList({ perFormat, perYear: 0 }), (job) => jobs.push(job));

  assert.deepEqual(stats.capped, []);
  assert.equal(stats.announced, 1_000 + 120 + 640 + 51 + 333 + 50);
  assert.equal(jobs.length, Math.ceil(1000 / 50) + Math.ceil(120 / 50) + Math.ceil(640 / 50) + 2 + Math.ceil(333 / 50) + 1);
  // Every job carries a filter and an exact page index; no page beyond the ceiling.
  for (const job of jobs) {
    assert.ok(job.variables.format);
    assert.ok(job.variables.page >= 1 && job.variables.page <= PAGE_CEILING);
    assert.equal(job.variables.perPage, PER_PAGE);
    assert.deepEqual(job.variables.sort, ['ID']);
  }
  // An empty format costs no requests at all.
  assert.ok(!jobs.some((j) => j.variables.format === 'MUSIC'));
});

test('a format at the ceiling is split by year, and the split is exhaustive', async () => {
  const jobs = [];
  const perFormat = { TV: CAP, TV_SHORT: 0, MOVIE: 0, SPECIAL: 0, OVA: 0, ONA: 0, MUSIC: 0 };
  const perYear = 137;
  const stats = await planUniverse(fakeAniList({ perFormat, perYear }), (job) => jobs.push(job));

  assert.deepEqual(stats.capped, ['TV']);
  const years = YEAR_SPAN[1] - YEAR_SPAN[0] + 1;
  // 137 per year -> 3 pages each, for every year in the span.
  assert.equal(jobs.length, years * Math.ceil(perYear / 50));
  assert.equal(stats.undated, Math.max(0, CAP - years * perYear));
  const seen = new Set(jobs.map((j) => j.variables.seasonYear));
  assert.equal(seen.size, years);
  assert.ok(jobs.every((j) => j.variables.format === 'TV'));
  assert.ok(jobs.every((j) => String(j.label).startsWith('year:TV:')));
});

test('no partition exceeds the page ceiling, even at absurd counts', async () => {
  const jobs = [];
  const perFormat = Object.fromEntries(FORMATS.map((f) => [f, CAP]));
  const stats = await planUniverse(fakeAniList({ perFormat, perYear: 4_000 }), (job) => jobs.push(job));

  assert.deepEqual([...stats.capped].sort(), [...FORMATS].sort());
  for (const job of jobs) assert.ok(job.variables.page <= PAGE_CEILING);
  // 4000/year -> 80 pages/year per capped format; still under the ceiling.
  assert.equal(jobs.length, FORMATS.length * (YEAR_SPAN[1] - YEAR_SPAN[0] + 1) * 80);
});

test('running out of budget stops cleanly mid-plan instead of blowing the job', async () => {
  const jobs = [];
  let calls = 0;
  const stats = await planUniverse(fakeAniList({ perFormat: { TV: 500, MOVIE: 500 }, perYear: 0 }), (job) => jobs.push(job), {
    canContinue: () => calls++ < 1,
    log: () => {},
  });
  // One format counted, then the budget check stops the loop.
  assert.equal(stats.partitions, 1);
  assert.equal(jobs.length, Math.ceil(500 / 50));
  assert.ok(jobs.every((j) => j.variables.format === 'TV'));
});

test('a single year that is itself capped is split again by status', async () => {
  const jobs = [];
  const counts = {
    format: { TV: CAP, MOVIE: 10 },
    year: { 'TV:2019': CAP, 'TV:2020': 120 },
    status: { 'TV:2019:FINISHED': 2_500, 'TV:2019:RELEASING': 40 },
  };
  const countOf = async (filter = {}) => {
    if (filter.status) return counts.status[`${filter.format}:${filter.seasonYear}:${filter.status}`] ?? 0;
    if (filter.seasonYear != null) return counts.year[`${filter.format}:${filter.seasonYear}`] ?? 0;
    return counts.format[filter.format] ?? 0;
  };
  const stats = await planUniverse(countOf, (job) => jobs.push(job));

  assert.ok(stats.capped.includes('TV:2019'));
  const sub = jobs.filter((j) => j.variables.seasonYear === 2019);
  assert.deepEqual([...new Set(sub.map((j) => j.variables.status).filter(Boolean))].sort(), ['FINISHED', 'RELEASING']);
  // 2,500 finished + 40 releasing -> 50 + 1 pages, all within the ceiling.
  assert.equal(sub.length, Math.ceil(2_500 / 50) + 1);
  assert.ok(sub.every((j) => j.variables.page <= PAGE_CEILING));
  // The ordinary year next door is still walked as one partition.
  assert.equal(jobs.filter((j) => j.variables.seasonYear === 2020).length, Math.ceil(120 / 50));
});

test('catalogue shards are disjoint, stable and complete', async () => {
  const { shardBy, manifestFor, SHARD_COUNT } = await import('../scripts/indexing/shard.mjs');
  const records = Array.from({ length: 1_000 }, (_, i) => ({ id: i * 37 + 1, title: `t${i}` }));
  const shards = shardBy(records, SHARD_COUNT);
  assert.equal(shards.length, SHARD_COUNT);
  assert.equal(shards.reduce((n, s) => n + s.length, 0), records.length);
  // Disjoint, and every record in the bucket its id implies.
  const seen = new Set();
  shards.forEach((shard, index) => {
    for (const record of shard) {
      assert.equal(record.id % SHARD_COUNT, index);
      assert.ok(!seen.has(record.id));
      seen.add(record.id);
    }
  });
  // Stable: re-sharding a grown catalogue leaves existing buckets unchanged.
  const grown = [...records, ...Array.from({ length: 50 }, (_, i) => ({ id: 900_000 + i }))];
  const reshards = shardBy(grown, SHARD_COUNT);
  shards.forEach((shard, index) => {
    assert.deepEqual(reshards[index].slice(0, shard.length), shard);
  });
  const manifest = manifestFor(shards, SHARD_COUNT);
  assert.equal(manifest.total, records.length);
  assert.deepEqual(manifest.shards.map((s) => s.count), shards.map((s) => s.length));
});
