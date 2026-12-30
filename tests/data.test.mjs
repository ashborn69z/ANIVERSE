import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify, releaseCertainty, deriveThemes } from '../scripts/sync/normalize.mjs';
import { buildIndexes } from '../scripts/indexing/build-indexes.mjs';
import { validateDataset } from '../scripts/validation/validate.mjs';

test('slugify produces URL-safe slugs', () => {
  assert.equal(slugify('Mobile Suit Gundam: The Origin'), 'mobile-suit-gundam-the-origin');
  assert.equal(slugify("Frieren: Beyond Journey's End"), 'frieren-beyond-journeys-end');
  assert.equal(slugify('進撃の巨人'), 'untitled');
  assert.equal(slugify(''), 'untitled');
});

test('releaseCertainty never upgrades partial dates to confirmed', () => {
  assert.equal(releaseCertainty({ status: 'NOT_YET_RELEASED', startDate: { year: 2027, month: 10, day: 3 }, season: 'Fall' }), 'Officially Confirmed');
  assert.equal(releaseCertainty({ status: 'NOT_YET_RELEASED', startDate: { year: 2027, month: 10, day: null }, season: 'Fall' }), 'Confirmed Month');
  assert.equal(releaseCertainty({ status: 'NOT_YET_RELEASED', startDate: { year: 2027, month: null, day: null }, season: 'Fall' }), 'Confirmed Season');
  assert.equal(releaseCertainty({ status: 'NOT_YET_RELEASED', startDate: { year: 2027, month: null, day: null }, season: null }), 'Expected Year');
  assert.equal(releaseCertainty({ status: 'NOT_YET_RELEASED', startDate: { year: null, month: null, day: null }, season: null }), 'Release Date Unknown');
  assert.equal(releaseCertainty({ status: 'CANCELLED', startDate: {} }), 'Cancelled');
});

test('deriveThemes merges general tags with genre-derived themes', () => {
  const themes = deriveThemes(
    [{ name: 'Time Travel', rank: 80, isGeneralSpoiler: false }, { name: 'Obscure Tag', rank: 10, isGeneralSpoiler: false }],
    ['Sci-Fi'],
  );
  assert.ok(themes.includes('Time Travel'));
  assert.ok(themes.includes('Sci-Fi'));
  assert.ok(!themes.includes('Obscure Tag'));
});

function fixtureAnime(overrides = {}) {
  return {
    id: 1, slug: 'fixture', title: 'Fixture', titles: { english: 'Fixture', romaji: '', native: '', synonyms: [] },
    shortOverview: '', description: '', format: 'TV', status: 'Completed', rawStatus: 'FINISHED', statusDetail: 'Released',
    year: 2020, season: 'Spring', decade: '2020s', startDate: '2020-04-01', endDate: '2020-09-01', startDatePrecision: 'day',
    episodes: 12, duration: 24, studios: ['Studio A'], allStudios: ['Studio A'], genres: ['Action'], themes: ['Tournament'],
    demographic: 'Shounen', source: 'Manga', country: 'JP', isAdult: false, averageScore: 80, meanScore: 80,
    popularity: 1000, favourites: 10, trending: 0, cover: 'https://example.com/c.jpg', banner: 'https://example.com/b.jpg',
    coverColor: '#000', trailer: null, nextAiringEpisode: null, externalLinks: [], siteUrl: 'https://anilist.co/anime/1',
    relations: [], lastUpdatedAt: null, provenance: { source: 'test', sourceId: 1, sourceUrl: '', checkedAt: '' },
    ...overrides,
  };
}

test('buildIndexes derives franchises only from relations, not recommendations', () => {
  const a = fixtureAnime({ id: 1, slug: 'a', relations: [{ relation: 'SEQUEL', id: 2 }] });
  const b = fixtureAnime({ id: 2, slug: 'b', title: 'Fixture II', startDate: '2021-04-01', relations: [{ relation: 'PREQUEL', id: 1 }] });
  const c = fixtureAnime({ id: 3, slug: 'c', title: 'Unrelated' });
  const catalog = [a, b, c];
  const details = { 3: { id: 3, characters: [], staff: [], recommendations: [{ id: 1, rating: 100 }] } };
  const indexes = buildIndexes(catalog, details, {}, { completedAt: new Date().toISOString() });
  assert.equal(indexes.franchises.length, 1);
  assert.equal(indexes.franchises[0].entryCount, 2);
  assert.deepEqual(indexes.franchises[0].orders.releaseOrder, [1, 2]);
  assert.deepEqual(indexes.franchises[0].orders.chronologicalOrder, [1, 2]);
  assert.equal(indexes.meta.stats.totalIndexed, 3);
});

test('validateDataset flags duplicates and bad scores', () => {
  const good = fixtureAnime({ id: 1 });
  const dup = fixtureAnime({ id: 1, slug: 'fixture' });
  const indexes = { franchises: [], studios: [], seasons: [], editorial: [] };
  const report = validateDataset([good, dup], indexes, {});
  assert.ok(report.errors.some((e) => e.includes('duplicate')), report.errors.join('; '));

  const bad = fixtureAnime({ id: 9, slug: 'bad', averageScore: 140 });
  const report2 = validateDataset([good, bad], indexes, {});
  assert.ok(report2.errors.some((e) => e.includes('Out-of-range')));
});
