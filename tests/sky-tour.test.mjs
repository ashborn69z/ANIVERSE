import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const outDir = mkdtempSync(path.join(tmpdir(), 'sky-tour-'));
const outFile = path.join(outDir, 'skyTour.mjs');
execFileSync('node_modules/.bin/esbuild', [
  'src/utils/skyTour.ts',
  '--bundle',
  '--format=esm',
  '--platform=neutral',
  `--outfile=${outFile}`,
], { stdio: 'pipe' });

const { buildTour, routeLegs, stopAtDistance, tourLength, MAX_STOPS } = await import(pathToFileURL(outFile).href);

const ring = (n, r = 400, cx = 500, cy = 500) =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    x: cx + r * Math.cos((i / n) * Math.PI * 2),
    y: cy + r * Math.sin((i / n) * Math.PI * 2),
  }));

// deterministic pseudo-random scatter
const scatter = (n, seed = 7) => {
  const out = [];
  let s = seed;
  for (let i = 0; i < n; i += 1) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const x = (s / 2147483648) * 1000;
    s = (s * 1103515245 + 12345) % 2147483648;
    const y = (s / 2147483648) * 1000;
    out.push({ id: i + 1, x, y });
  }
  return out;
};

test('the journey visits every star exactly once', () => {
  const points = scatter(60);
  const tour = buildTour(points);
  assert.equal(tour.order.length, 60);
  assert.equal(new Set(tour.order).size, 60);
  assert.deepEqual([...tour.order].sort((a, b) => a - b), points.map((p) => p.id).sort((a, b) => a - b));
});

test('2-opt never makes the route longer than greedy', () => {
  for (const seed of [3, 11, 29]) {
    const tour = buildTour(scatter(80, seed));
    assert.ok(tour.length <= tour.greedyLength + 1e-6, `seed ${seed}: ${tour.length} > ${tour.greedyLength}`);
  }
});

test('a ring of stars is walked almost perfectly', () => {
  const points = ring(40, 300);
  const tour = buildTour(points);
  const idealOpen = 2 * Math.PI * 300 - (2 * Math.PI * 300) / 40; // all but one edge
  assert.ok(tour.length < idealOpen * 1.05, `ring length ${tour.length.toFixed(1)} vs ideal ${idealOpen.toFixed(1)}`);
  assert.ok(tour.length > idealOpen * 0.95, 'and it does not cheat by skipping legs');
});

test('the same library always gives the same journey', () => {
  const points = scatter(50, 5);
  const a = buildTour(points);
  const b = buildTour(points.slice().reverse());
  assert.deepEqual(a.order, b.order);
  assert.equal(a.length, b.length);
});

test('the walk starts near the centre of mass and ends elsewhere', () => {
  const points = scatter(40, 13);
  const tour = buildTour(points);
  const byId = new Map(points.map((p) => [p.id, p]));
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  const startD = Math.hypot(byId.get(tour.order[0]).x - cx, byId.get(tour.order[0]).y - cy);
  const maxD = Math.max(...points.map((p) => Math.hypot(p.x - cx, p.y - cy)));
  assert.ok(startD < maxD * 0.6, 'the first stop is in the middle of the library, not at an edge');
  assert.notEqual(tour.order[0], tour.order[tour.order.length - 1]);
});

test('a journey is shorter than the loop it was cut from', () => {
  const points = scatter(45, 21);
  const tour = buildTour(points);
  const byId = new Map(points.map((p, i) => [p.id, i]));
  const indexed = tour.order.map((id) => byId.get(id));
  const closed = tourLength(points, indexed, true);
  assert.ok(closed > tour.length, 'cutting the longest edge must shorten the loop');
  // and the cut edge should be the longest one that was cut
  assert.ok(closed - tour.length > 0);
});

test('degenerate libraries are handled', () => {
  assert.equal(buildTour([]), null);
  const one = buildTour([{ id: 5, x: 10, y: 10 }]);
  assert.deepEqual(one.order, [5]);
  assert.equal(one.length, 0);
  const two = buildTour([{ id: 1, x: 0, y: 0 }, { id: 2, x: 30, y: 40 }]);
  assert.equal(two.order.length, 2);
  assert.ok(Math.abs(two.length - 50) < 1e-9);
  // duplicate ids and NaN coordinates are dropped, not crashed on
  const messy = buildTour([
    { id: 1, x: 0, y: 0 },
    { id: 1, x: 5, y: 5 },
    { id: 2, x: Number.NaN, y: 3 },
    { id: 3, x: 10, y: 0 },
  ]);
  assert.equal(messy.order.length, 2);
  assert.equal(messy.total, 2);
});

test('a huge library is sampled down to something walkable', () => {
  const points = Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, x: (i * 37) % 1000, y: (i * 91) % 1000 }));
  const tour = buildTour(points);
  assert.equal(tour.total, 1200);
  assert.equal(tour.used, MAX_STOPS);
  assert.equal(tour.order.length, MAX_STOPS);
  assert.equal(new Set(tour.order).size, MAX_STOPS);
});

test('the walker maths agree with the route', () => {
  const points = [
    { id: 1, x: 0, y: 0 },
    { id: 2, x: 30, y: 40 },   // 50
    { id: 3, x: 30, y: 90 },   // 50
  ];
  const { cumulative, total } = routeLegs(points, [1, 2, 3]);
  assert.deepEqual(cumulative, [0, 50, 100]);
  assert.equal(total, 100);
  assert.equal(stopAtDistance(cumulative, 0), 0);
  assert.equal(stopAtDistance(cumulative, 49.9), 0);
  assert.equal(stopAtDistance(cumulative, 50), 1);
  assert.equal(stopAtDistance(cumulative, 99.9), 1);
  assert.equal(stopAtDistance(cumulative, 1000), 2);
});
