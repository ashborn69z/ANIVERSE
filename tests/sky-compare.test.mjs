import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const outDir = mkdtempSync(path.join(tmpdir(), 'sky-compare-'));
const outFile = path.join(outDir, 'skyCompare.mjs');
execFileSync('node_modules/.bin/esbuild', [
  'src/utils/skyCompare.ts',
  '--bundle',
  '--format=esm',
  '--platform=neutral',
  `--outfile=${outFile}`,
], { stdio: 'pipe' });

const { tokensFor, baseRates, cachedBaseRates, compareSelection, suggestName, tokenKey } =
  await import(pathToFileURL(outFile).href);

const anime = (over = {}) => ({
  id: 1,
  title: 'Test',
  genres: [],
  themes: [],
  studios: [],
  format: 'TV',
  year: 2015,
  decade: '2010s',
  source: 'Manga',
  demographic: 'Shounen',
  ...over,
});

test('tokens dedupe, normalise and drop placeholders', () => {
  const t = tokensFor(anime({
    genres: ['Action', 'action'],
    themes: ['Military', 'Unknown', ''],
    studios: ['WIT STUDIO'],
    demographic: 'Unknown',
  }));
  const keys = t.map((x) => x.key);
  assert.equal(new Set(keys).size, keys.length, 'no duplicates');
  assert.ok(keys.includes(tokenKey('genre', 'Action')));
  assert.ok(!keys.some((k) => k.includes('unknown')), 'placeholder values carry no signal');
  assert.ok(keys.includes(tokenKey('studio', 'wit studio')));
});

test('base rates are catalogue frequencies', () => {
  const corpus = [
    anime({ id: 1, genres: ['Action'] }),
    anime({ id: 2, genres: ['Action', 'Drama'] }),
    anime({ id: 3, genres: ['Drama'] }),
    anime({ id: 4, genres: [] }),
  ];
  const rates = baseRates(corpus);
  assert.equal(rates.get(tokenKey('genre', 'Action')), 0.5);
  assert.equal(rates.get(tokenKey('genre', 'Drama')), 0.5);
  assert.equal(rates.get(tokenKey('format', 'TV')), 1);
});

test('lift says how unusual a signal is inside the selection', () => {
  const corpus = Array.from({ length: 10 }, (_, i) => anime({ id: i + 1, genres: i === 0 ? ['Military'] : ['Comedy'] }));
  const rates = baseRates(corpus); // Military: 10%, Comedy: 90%
  const pick = [corpus[0], anime({ id: 99, genres: ['Military', 'Drama'] })];
  const result = compareSelection(pick, rates);
  const military = result.shared.find((t) => t.label === 'Military');
  assert.ok(military, 'Military is in both');
  assert.equal(military.count, 2);
  assert.ok(Math.abs(military.lift - (1 / 0.1)) < 1e-9, 'lift is share over base rate');
});

test('the headline names rarity, not ubiquity', () => {
  const corpus = Array.from({ length: 20 }, (_, i) => anime({
    id: i + 1,
    genres: i < 2 ? ['Military'] : ['Comedy'],
    themes: [],
    studios: [],
  }));
  const rates = baseRates(corpus);
  const result = compareSelection([corpus[0], corpus[1]], rates);
  // both share TV / Manga / Shounen / 2010s as well, but those are not the story
  assert.match(result.headline, /Military/);
  assert.doesNotMatch(result.headline, /\bTV\b/);
  assert.doesNotMatch(result.headline, /\bManga\b/);
});

test('three titles separate what is shared from what nearly is', () => {
  const sel = [
    anime({ id: 1, genres: ['Action'], themes: ['Military', 'Kaiju'], studios: ['WIT STUDIO'] }),
    anime({ id: 2, genres: ['Action'], themes: ['Military'], studios: ['WIT STUDIO'] }),
    anime({ id: 3, genres: ['Action'], themes: ['Military'], studios: ['MAPPA'] }),
  ];
  const rates = baseRates(sel.concat(Array.from({ length: 17 }, (_, i) => anime({ id: 100 + i, genres: ['Comedy'] }))));
  const result = compareSelection(sel, rates);
  assert.equal(result.total, 3);
  const sharedLabels = result.shared.map((t) => t.label);
  assert.ok(sharedLabels.includes('Action'));
  assert.ok(sharedLabels.includes('Military'));
  assert.ok(!sharedLabels.includes('Kaiju'), 'Kaiju is only in one, so it cannot be shared');
  // a near miss means "all but one": WIT STUDIO is in two of the three
  assert.deepEqual(result.nearMiss.map((t) => t.label), ['WIT STUDIO']);
  assert.ok(!result.nearMiss.some((t) => t.label === 'Kaiju'), 'a token in one of three is not a near miss');
  assert.ok(result.rare.every((t) => t.count >= 2 && t.count < 3));
});

test('edge cases do not throw', () => {
  const rates = baseRates([anime({})]);
  const empty = compareSelection([], rates);
  assert.equal(empty.total, 0);
  assert.match(empty.headline, /Select at least two/);

  const single = compareSelection([anime({})], rates);
  assert.match(single.headline, /One star/);

  // a token absent from the corpus still yields a finite lift
  const odd = compareSelection([anime({ id: 1, themes: ['Nonexistent'] }), anime({ id: 2, themes: ['Nonexistent'] })], rates);
  assert.ok(odd.shared.every((t) => Number.isFinite(t.lift) && t.lift > 0));
});

test('names read like names', () => {
  const rates = baseRates([anime({ genres: ['Dystopian'] })]);
  const result = compareSelection([anime({ id: 1, genres: ['Dystopian'] }), anime({ id: 2, genres: ['Dystopian'] })], rates);
  assert.equal(suggestName(result, ['A', 'B']), 'The Dystopian Pair');
  const trio = compareSelection([anime({ id: 1, genres: ['Dystopian'] }), anime({ id: 2, genres: ['Dystopian'] }), anime({ id: 3, genres: ['Dystopian'] })], rates);
  assert.equal(suggestName(trio, ['A', 'B', 'C']), 'The Dystopian Circle');
});

test('against the real catalogue: the Attack on Titan seasons', () => {
  const catalog = JSON.parse(readFileSync('public/data/catalog.json', 'utf8')).filter((a) => !a.isAdult);
  const byId = new Map(catalog.map((a) => [a.id, a]));
  const pick = [16498, 20958, 99147].map((id) => byId.get(id)).filter(Boolean);
  if (pick.length < 3) return; // dataset changed shape; the maths is covered above
  const result = compareSelection(pick, baseRates(catalog));
  const wit = result.shared.find((t) => t.label === 'WIT STUDIO');
  assert.ok(wit, 'the studio is the strongest shared signal');
  assert.equal(wit.count, 3);
  assert.ok(wit.lift > 5, `studio lift should be large, got ${wit.lift}`);
  assert.match(result.headline, /WIT STUDIO|Dystopian|Revenge/);
});

test('a word that is both a genre and a theme is named once', () => {
  const sel = [
    anime({ id: 1, genres: ['Mecha'], themes: ['Mecha', 'Combat'] }),
    anime({ id: 2, genres: ['Mecha'], themes: ['Mecha', 'Combat'] }),
  ];
  const corpus = sel.concat(Array.from({ length: 18 }, (_, i) => anime({ id: 10 + i, genres: ['Comedy'], themes: [] })));
  const result = compareSelection(sel, baseRates(corpus));
  assert.equal(result.headline.match(/Mecha/g).length, 1, `repeated label in: ${result.headline}`);
  assert.match(result.headline, /Mecha/);
});

test('base rates are cached for a corpus that has not changed', () => {
  const corpus = [anime({ id: 1, genres: ['Action'] }), anime({ id: 2, genres: ['Drama'] })];
  const first = cachedBaseRates(corpus);
  const second = cachedBaseRates(corpus);
  assert.equal(first, second, 'same corpus returns the same map, so no recompute');
  const other = cachedBaseRates([...corpus, anime({ id: 3 })]);
  assert.notEqual(first, other, 'a changed corpus recomputes');
});
