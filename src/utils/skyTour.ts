/**
 * A single journey through a library.
 *
 * Ordering a set of stars so the path never doubles back is the travelling
 * salesman problem, which is NP-hard — so this does what a human cartographer
 * would: build a greedy nearest-neighbour tour, then improve it with 2-opt
 * (uncrossing pairs of edges) until it stops getting shorter.
 *
 * Two touches that make it a *journey* rather than a loop: one of the closed
 * tour's longest edges is cut, so the route has a real start and end, and among
 * those long edges we cut the one that begins nearest the library's own centre
 * of mass — the walk opens at home.
 *
 * Pure functions, no browser, so the geometry can be tested directly.
 */

export interface TourPoint {
  id: number;
  x: number;
  y: number;
}

export interface TourResult {
  /** ids in visiting order */
  order: number[];
  /** total distance after optimisation and the longest-edge cut */
  length: number;
  /** the greedy tour's length, for showing how much 2-opt helped */
  greedyLength: number;
  /** number of points actually used (the library may be subsampled) */
  used: number;
  /** how many were offered */
  total: number;
}

export const MAX_STOPS = 350;

const dist = (a: TourPoint, b: TourPoint): number => Math.hypot(a.x - b.x, a.y - b.y);

export function tourLength(points: TourPoint[], order: number[], closed: boolean): number {
  if (order.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < order.length - 1; i += 1) total += dist(points[order[i]], points[order[i + 1]]);
  if (closed) total += dist(points[order[order.length - 1]], points[order[0]]);
  return total;
}

/** Greedy nearest-neighbour construction starting from `start`. */
function greedy(points: TourPoint[], start: number): number[] {
  const n = points.length;
  const seen = new Uint8Array(n);
  const order = [start];
  seen[start] = 1;
  for (let step = 1; step < n; step += 1) {
    const from = points[order[order.length - 1]];
    let best = -1;
    let bestD = Infinity;
    for (let j = 0; j < n; j += 1) {
      if (seen[j]) continue;
      const d = dist(from, points[j]);
      if (d < bestD) { bestD = d; best = j; }
    }
    if (best < 0) break;
    seen[best] = 1;
    order.push(best);
  }
  return order;
}

/** 2-opt on a closed tour: reverse a segment whenever it shortens the loop. */
function twoOpt(points: TourPoint[], tour: number[], maxPasses = 80): number[] {
  const n = tour.length;
  if (n < 4) return tour;
  let route = tour.slice();
  const at = (i: number) => points[route[((i % n) + n) % n]];
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let improved = false;
    for (let i = 0; i < n - 1; i += 1) {
      for (let j = i + 2; j < n; j += 1) {
        if (i === 0 && j === n - 1) continue; // same edge
        const a = at(i);
        const b = at(i + 1);
        const c = at(j);
        const d = at(j + 1);
        const before = dist(a, b) + dist(c, d);
        const after = dist(a, c) + dist(b, d);
        if (after < before - 1e-9) {
          // reverse i+1..j inclusive
          let lo = i + 1;
          let hi = j;
          while (lo < hi) {
            const tmp = route[lo];
            route[lo] = route[hi];
            route[hi] = tmp;
            lo += 1;
            hi -= 1;
          }
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return route;
}

/**
 * Build the journey. Deterministic: the same points always give the same route.
 * Returns null when there is nothing to walk.
 */
export function buildTour(points: TourPoint[], maxStops = MAX_STOPS): TourResult | null {
  const byId = new Map<number, TourPoint>();
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (!byId.has(p.id)) byId.set(p.id, p);
  }
  const all = [...byId.values()];
  const total = all.length;
  if (total === 0) return null;

  // keep the set walkable: if the library is huge, take an evenly spaced sample
  // (sorted by id first, so the sample is stable across renders)
  let chosen = all;
  if (total > maxStops) {
    const sorted = all.slice().sort((a, b) => a.id - b.id);
    const step = total / maxStops;
    chosen = Array.from({ length: maxStops }, (_, i) => sorted[Math.floor(i * step)]);
  }

  const n = chosen.length;
  if (n === 1) return { order: [chosen[0].id], length: 0, greedyLength: 0, used: 1, total };

  // start where the library's own centre of mass is, so the walk opens at home
  const cx = chosen.reduce((sum, p) => sum + p.x, 0) / n;
  const cy = chosen.reduce((sum, p) => sum + p.y, 0) / n;
  let start = 0;
  let startD = Infinity;
  for (let i = 0; i < n; i += 1) {
    const d = (chosen[i].x - cx) ** 2 + (chosen[i].y - cy) ** 2;
    if (d < startD) { startD = d; start = i; }
  }

  const greedyTour = greedy(chosen, start);
  const greedyLength = tourLength(chosen, greedyTour, true);
  const optimised = twoOpt(chosen, greedyTour);

  // Cut the loop into a journey with a real start and end. Start near home —
  // within the quarter of stops closest to the library's centre of mass — and
  // break the loop at whichever edge leaving that neighbourhood is longest, so
  // the first leg genuinely travels.
  const toHome = chosen.map((p) => (p.x - cx) ** 2 + (p.y - cy) ** 2);
  const nearHome = new Set(
    [...chosen.keys()]
      .sort((a, b) => toHome[a] - toHome[b])
      .slice(0, Math.max(3, Math.ceil(n / 4))),
  );
  let cutAt = 0;
  let cutEdge = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const successor = (i + 1) % n;
    if (!nearHome.has(optimised[successor])) continue;
    const d = dist(chosen[optimised[i]], chosen[optimised[successor]]);
    if (d > cutEdge) { cutEdge = d; cutAt = i; }
  }
  const rotated = [
    ...optimised.slice((cutAt + 1) % n),
    ...optimised.slice(0, (cutAt + 1) % n),
  ];
  const order = rotated.map((i) => chosen[i].id);
  const length = tourLength(chosen, rotated, false);

  return { order, length, greedyLength, used: n, total };
}

/** Cumulative distance along a route, for animating a walker along it. */
export function routeLegs(points: TourPoint[], order: number[]): { cumulative: number[]; total: number } {
  const index = new Map(points.map((p) => [p.id, p]));
  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 0; i < order.length - 1; i += 1) {
    const a = index.get(order[i]);
    const b = index.get(order[i + 1]);
    if (a && b) total += dist(a, b);
    cumulative.push(total);
  }
  return { cumulative, total };
}

/** The stop being visited at distance `t` along the route. */
export function stopAtDistance(cumulative: number[], t: number): number {
  if (cumulative.length === 0) return 0;
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumulative[mid] <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}
