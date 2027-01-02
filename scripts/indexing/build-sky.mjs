#!/usr/bin/env node
/**
 * ANIVERSE — The Sky
 * ------------------
 * Turns the catalogue into a navigable night sky.
 *
 * Every public title becomes a star. Its position is not hand-placed: each title
 * is converted into a weighted "metadata DNA" vector (genres, themes, studio,
 * decade, format, source material), then the whole matrix is projected onto its
 * two strongest axes with a power-iteration PCA. Titles that share DNA therefore
 * land near each other, and the resulting sky is literally the shape of the
 * medium rather than an illustration of it.
 *
 * Constellations are discovered, not drawn: k-means over the same vectors groups
 * titles into semantic families, each labelled by the token that distinguishes it
 * most strongly from the rest of the catalogue.
 *
 * Output: public/data/sky.json
 *   { generated, count, size, clusters[], stars[[id,x,y,radius,brightness,cluster,rank,year]] }
 *
 * Deterministic: same catalogue in, same sky out. No network, no dependencies.
 *
 * Usage: npm run sky
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'public', 'data');

const FIELD = 1000;          // logical sky size (client scales this)
const CLUSTERS = 16;
const PCA_ITERS = 60;
// Relaxation is deliberately gentle: enough to separate stars that would share a
// pixel, never enough to reorder neighbourhoods (that ordering is the point of
// the map). Tunable via env for experiments.
const RELAX_PASSES = Number(process.env.SKY_RELAX_PASSES ?? 6);
const RELAX_RADIUS2 = Number(process.env.SKY_RELAX_D2 ?? 36);
const RELAX_STRENGTH = Number(process.env.SKY_RELAX_K ?? 1.5);

// Token weights: what actually defines a title's identity.
const W = { genre: 3.0, theme: 2.0, studio: 1.6, format: 1.3, decade: 1.0, source: 0.7 };

const PALETTE = [
  '#A855F7', '#38BDF8', '#F59E0B', '#34D399', '#F472B6', '#60A5FA',
  '#FB7185', '#C084FC', '#22D3EE', '#A3E635', '#FBBF24', '#818CF8',
  '#2DD4BF', '#FCA5A5', '#93C5FD', '#D8B4FE',
];

const GREEK = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ'];

/** Mulberry32 — a tiny seeded PRNG so builds are reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = {
  'Sci Fi': 'Sci-Fi',
  'Sci-Fi': 'Sci-Fi',
  'Slice of Life': 'Slice of Life',
  'Mahou Shoujo': 'Mahou Shoujo',
  'Full CGI': 'Rendered Worlds',
  'Card Battle': 'Card Duels',
  'Primarily Adult Cast': 'Adult Cast',
};

const pretty = (token) => {
  const raw = token.slice(2).replace(/-/g, ' ');
  const tidy = raw.replace(/\b\w/g, (c) => c.toUpperCase());
  if (NAMES[tidy]) return NAMES[tidy];
  if (/\bOf\b/.test(tidy)) return tidy.replace(/\bOf\b/g, 'of');
  return tidy;
};

const ABBR = { genre: 'G', theme: 'T', studio: 'S', format: 'F', decade: 'D', source: 'M' };

function tokensFor(a, topStudios) {
  const toks = [];
  for (const g of a.genres || []) toks.push([`g:${g}`, W.genre]);
  for (const t of a.themes || []) toks.push([`t:${t}`, W.theme]);
  const primary = (a.studios || [])[0];
  if (primary && topStudios.has(primary)) toks.push([`s:${primary}`, W.studio]);
  if (a.format) toks.push([`f:${a.format}`, W.format]);
  if (a.decade) toks.push([`d:${a.decade}`, W.decade]);
  if (a.source && a.source !== 'Unknown') toks.push([`m:${a.source}`, W.source]);
  return toks;
}

function cosine(a, b) {
  let dot = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ai = a[i][0];
    const bj = b[j][0];
    if (ai === bj) { dot += a[i][1] * b[j][1]; i++; j++; } else if (ai < bj) i++; else j++;
  }
  return dot;
}

/**
 * Collapse season/part/movie suffixes so a franchise answers to one root key.
 * Used to stop a title's "nearest neighbours" being eight of its own sequels —
 * true, but useless for discovery.
 */
const SERIES_STOP = new Set([
  'the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'is', 'no', 'wa', 'ga', 'ni',
  'movie', 'film', 'season', 'part', 'final', 'chapter', 'chapters', 'ova', 'ona',
  'special', 'specials', 'episode', 'the-movie', 'tv', 'series', 'recap', 'complete',
]);

/**
 * A franchise answers to one key, derived from the leading words of its title:
 * "Attack on Titan Season 3" and "Attack on Titan: The Roar of Awakening" both
 * collapse to `attack titan`. Used to stop a title's nearest neighbours being
 * eight of its own sequels — true, but useless for discovery.
 */
function seriesRoot(title) {
  const words = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !SERIES_STOP.has(w) && !/^\d+$/.test(w) && !/^(ii|iii|iv|vi)$/.test(w));
  return words.slice(0, 2).join(' ') || String(title || '').toLowerCase();
}

async function main() {
  const catalog = JSON.parse(await fs.readFile(path.join(DATA, 'catalog.json'), 'utf8'));
  const publicTitles = catalog.filter((a) => !a.isAdult);
  console.log(`[sky] ${publicTitles.length} public titles`);

  // Only studios that recur enough to be an identity, not a one-off credit.
  const studioCount = new Map();
  for (const a of publicTitles) for (const s of a.studios || []) studioCount.set(s, (studioCount.get(s) || 0) + 1);
  const topStudios = new Set([...studioCount.entries()].filter(([, c]) => c >= 4).map(([s]) => s));
  console.log(`[sky] ${topStudios.size} studios treated as identity tokens`);

  // --- token vocabulary + document frequencies
  const df = new Map();
  const rowsRaw = publicTitles.map((a) => {
    const seen = new Set();
    const toks = tokensFor(a, topStudios);
    for (const [t] of toks) if (!seen.has(t)) { seen.add(t); df.set(t, (df.get(t) || 0) + 1); }
    return toks;
  });
  const vocab = new Map();
  for (const t of [...df.keys()].sort()) vocab.set(t, vocab.size);
  const D = vocab.size;
  console.log(`[sky] vocabulary: ${D} tokens`);

  const N = publicTitles.length;
  const idf = new Float64Array(D);
  for (const [t, d] of df) idf[vocab.get(t)] = Math.log(1 + N / d);

  // --- sparse, L2-normalised feature rows
  const rows = rowsRaw.map((toks) => {
    const acc = new Map();
    for (const [t, w] of toks) {
      const k = vocab.get(t);
      acc.set(k, (acc.get(k) || 0) + w * idf[k]);
    }
    const arr = [...acc.entries()].sort((x, y) => x[0] - y[0]);
    let norm = 0;
    for (const [, v] of arr) norm += v * v;
    norm = Math.sqrt(norm) || 1;
    return arr.map(([k, v]) => [k, v / norm]);
  });

  // --- PCA on the sparse matrix via power iteration (top 2 axes)
  const rand = rng(0x5eED);
  const powerAxis = (deflate) => {
    let u = new Float64Array(N);
    for (let i = 0; i < N; i++) u[i] = rand() * 2 - 1;
    for (let iter = 0; iter < PCA_ITERS; iter++) {
      const t = new Float64Array(D);
      for (let i = 0; i < N; i++) for (const [k, v] of rows[i]) t[k] += u[i] * v;
      const u2 = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        let s = 0;
        for (const [k, v] of rows[i]) s += t[k] * v;
        u2[i] = s;
      }
      if (deflate) {
        let proj = 0;
        for (let i = 0; i < N; i++) proj += u2[i] * deflate[i];
        for (let i = 0; i < N; i++) u2[i] -= proj * deflate[i];
      }
      let norm = 0;
      for (let i = 0; i < N; i++) norm += u2[i] * u2[i];
      norm = Math.sqrt(norm) || 1;
      for (let i = 0; i < N; i++) u[i] = u2[i] / norm;
    }
    // Deterministic sign: the heaviest-magnitude entry is always positive.
    let best = 0;
    for (let i = 1; i < N; i++) if (Math.abs(u[i]) > Math.abs(u[best])) best = i;
    if (u[best] < 0) for (let i = 0; i < N; i++) u[i] = -u[i];
    return u;
  };
  const axisX = powerAxis(null);
  const axisY = powerAxis(axisX);
  console.log('[sky] projected onto two metadata axes');

  // --- normalise both axes into the field
  const fit = (axis) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of axis) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const span = hi - lo || 1;
    return Array.from(axis, (v) => 40 + ((v - lo) / span) * (FIELD - 80));
  };
  const xs = fit(axisX);
  const ys = fit(axisY);

  // --- k-means over the same vectors: constellations emerge from the data
  const k = Math.min(CLUSTERS, N);
  const centroids = [];
  const firstIdx = 0; // deterministic start
  centroids.push(rows[firstIdx].map(([k2, v]) => [k2, v]));
  while (centroids.length < k) {
    // farthest-point init
    let far = -1;
    let farD = Infinity;
    for (let i = 0; i < N; i++) {
      let best = -1;
      for (const c of centroids) best = Math.max(best, cosine(rows[i], c));
      if (best < farD) { farD = best; far = i; }
    }
    centroids.push(rows[far].map(([k2, v]) => [k2, v]));
  }
  const assign = new Int32Array(N).fill(-1);
  for (let iter = 0; iter < 14; iter++) {
    for (let i = 0; i < N; i++) {
      let best = 0;
      let bestScore = -Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const s = cosine(rows[i], centroids[c]);
        if (s > bestScore) { bestScore = s; best = c; }
      }
      assign[i] = best;
    }
    // recompute centroids
    for (let c = 0; c < centroids.length; c++) {
      const acc = new Map();
      for (let i = 0; i < N; i++) if (assign[i] === c) for (const [t, v] of rows[i]) acc.set(t, (acc.get(t) || 0) + v);
      const arr = [...acc.entries()].sort((x, y) => x[0] - y[0]);
      let norm = 0;
      for (const [, v] of arr) norm += v * v;
      norm = Math.sqrt(norm) || 1;
      centroids[c] = arr.map(([t2, v]) => [t2, v / norm]);
    }
  }

  // --- label each constellation by what makes it distinctive
  const clusterMembers = Array.from({ length: centroids.length }, () => []);
  for (let i = 0; i < N; i++) clusterMembers[assign[i]].push(i);
  const globalMean = new Map();
  for (let i = 0; i < N; i++) for (const [t, v] of rows[i]) globalMean.set(t, (globalMean.get(t) || 0) + v / N);

  const usedLabels = new Set();
  const clusters = centroids.map((c, ci) => {
    const members = clusterMembers[ci];
    const tokenScores = [];
    for (const [t, v] of c) {
      const token = [...vocab.entries()].find(([, idx]) => idx === t)?.[0];
      if (!token) continue;
      const lift = v - (globalMean.get(t) || 0);
      const kind = token.slice(0, 1);
      const kindBoost = kind === 'g' ? 1.35 : kind === 't' ? 1.0 : kind === 's' ? 0.55 : 0.35;
      tokenScores.push({ token, score: lift * kindBoost });
    }
    tokenScores.sort((a, b) => b.score - a.score);
    let label = 'Drift';
    for (const cand of tokenScores.slice(0, 6)) {
      const name = pretty(cand.token);
      if (name.length < 3) continue;
      if (usedLabels.has(name)) continue;
      label = name;
      break;
    }
    if (usedLabels.has(label)) label = `${label} II`;
    usedLabels.add(label);
    const abbr = (tokenScores[0]?.token?.[0] === 'g' ? 'G' : tokenScores[0]?.token?.[0] === 't' ? 'T' : 'S')
      + label.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();
    let cx = 0;
    let cy = 0;
    for (const i of members) { cx += xs[i]; cy += ys[i]; }
    // The winning token also tells the client how to open this family in the
    // Library: g:Action -> ?genre=Action, t:Isekai -> ?themes=Isekai.
    const topToken = tokenScores.find((c) => c.token[0] === 'g' || c.token[0] === 't');
    const filter = topToken
      ? { kind: topToken.token[0] === 'g' ? 'genre' : 'theme', value: topToken.token.slice(2) }
      : null;
    return {
      i: ci,
      label,
      abbr: abbr.toUpperCase(),
      color: PALETTE[ci % PALETTE.length],
      count: members.length,
      cx: Math.round(cx / Math.max(members.length, 1)),
      cy: Math.round(cy / Math.max(members.length, 1)),
      filter,
    };
  });

  // --- star sizes / brightness / designations
  const scores = publicTitles.map((a) => a.averageScore || 0);
  const pops = publicTitles.map((a) => a.popularity || 0);
  const maxPop = Math.max(...pops, 1);
  const rankInCluster = new Map();
  const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => (scores[b] - scores[a]) || (pops[b] - pops[a]));
  for (const i of order) rankInCluster.set(i, (rankInCluster.get(assign[i]) || 0) + 1);

  const stars = publicTitles.map((a, i) => {
    const popScale = Math.log10(1 + pops[i]) / Math.log10(1 + maxPop);
    const radius = Math.round((0.9 + popScale * 2.1) * 100) / 100;
    const brightness = Math.max(0.25, Math.min(1, (scores[i] || 55) / 100));
    const rank = rankInCluster.get(i);
    return [
      a.id,
      Math.round(xs[i] * 10) / 10,
      Math.round(ys[i] * 10) / 10,
      radius,
      Math.round(brightness * 100) / 100,
      assign[i],
      rank,
      a.year || 0, // release year, so the client can replay the sky in time
    ];
  });

  // --- semantic k-nearest neighbours (true "next to it in taste")
  // The 2-D projection loses detail, so proximity on screen is only approximate.
  // A cosine kNN over the full vectors is exact, and it is what the anime-page
  // neighbourhood card draws. Emitted as indices into `stars` to stay compact.
  const K_LINKS = 8;
  const inverted = new Map();
  rows.forEach((row, i) => {
    for (const [t, v] of row) {
      let list = inverted.get(t);
      if (!list) { list = []; inverted.set(t, list); }
      list.push({ i, v });
    }
  });
  const roots = publicTitles.map((a) => seriesRoot(a.title));
  const scratch = new Float64Array(N);
  const touched = new Int32Array(N);
  const links = [];
  for (let i = 0; i < N; i += 1) {
    let touchedCount = 0;
    for (const [t, v] of rows[i]) {
      const list = inverted.get(t);
      if (!list) continue;
      for (const entry of list) {
        if (entry.i === i) continue;
        if (scratch[entry.i] === 0) touched[touchedCount++] = entry.i;
        scratch[entry.i] += v * entry.v;
      }
    }
    const shortlist = [];
    const SHORTLIST = K_LINKS * 5;
    for (let k = 0; k < touchedCount; k += 1) {
      const j = touched[k];
      const score = scratch[j];
      if (score <= 0) continue;
      if (shortlist.length < SHORTLIST) {
        shortlist.push({ j, score });
        shortlist.sort((a, b) => a.score - b.score);
      } else if (score > shortlist[0].score) {
        shortlist[0] = { j, score };
        shortlist.sort((a, b) => a.score - b.score);
      }
    }
    shortlist.sort((a, b) => b.score - a.score);
    // at most two entries per series root, so a franchise cannot fill the card
    const perRoot = new Map();
    const chosen = [];
    for (const cand of shortlist) {
      const root = roots[cand.j];
      const used = perRoot.get(root) || 0;
      if (used >= 2) continue;
      perRoot.set(root, used + 1);
      chosen.push(cand.j);
      if (chosen.length === K_LINKS) break;
    }
    links.push(chosen);
    for (let k = 0; k < touchedCount; k += 1) scratch[touched[k]] = 0;
  }
  console.log(`[sky] semantic kNN computed for ${links.length} stars (k=${K_LINKS})`);

  // --- gentle relaxation so dense regions do not pile into a single pixel
  const grid = new Map();
  const cell = 14;
  const key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (let pass = 0; pass < RELAX_PASSES; pass++) {
    grid.clear();
    for (let i = 0; i < stars.length; i++) {
      const kk = key(stars[i][1], stars[i][2]);
      if (!grid.has(kk)) grid.set(kk, []);
      grid.get(kk).push(i);
    }
    for (let i = 0; i < stars.length; i++) {
      const bucket = grid.get(key(stars[i][1], stars[i][2])) || [];
      let dx = 0;
      let dy = 0;
      let n = 0;
      for (const j of bucket) {
        if (j === i) continue;
        const ex = stars[i][1] - stars[j][1];
        const ey = stars[i][2] - stars[j][2];
        const d2 = ex * ex + ey * ey;
        if (d2 < 1) { dx += (rand() - 0.5) * 2; dy += (rand() - 0.5) * 2; n++; continue; }
        if (d2 < RELAX_RADIUS2) { dx += (ex / d2) * 0.8; dy += (ey / d2) * 0.8; n++; }
      }
      if (n) {
        stars[i][1] = Math.max(10, Math.min(FIELD - 10, stars[i][1] + dx * RELAX_STRENGTH));
        stars[i][2] = Math.max(10, Math.min(FIELD - 10, stars[i][2] + dy * RELAX_STRENGTH));
      }
    }
  }

  const payload = {
    generated: new Date().toISOString(),
    count: stars.length,
    size: FIELD,
    clusters,
    stars,
  };
  const out = path.join(DATA, 'sky.json');
  await fs.writeFile(out, JSON.stringify(payload));
  const bytes = (await fs.stat(out)).size;
  console.log(`[sky] wrote ${out} — ${(bytes / 1024).toFixed(0)} KB, ${stars.length} stars, ${clusters.length} constellations`);

  // Exact taste-neighbours live in their own file: only the anime-page card and
  // the deep inspection need them, so the map itself stays light.
  const linksOut = path.join(DATA, 'sky-links.json');
  await fs.writeFile(linksOut, JSON.stringify({ k: K_LINKS, links }));
  const linksBytes = (await fs.stat(linksOut)).size;
  console.log(`[sky] wrote ${linksOut} — ${(linksBytes / 1024).toFixed(0)} KB semantic neighbours`);
  console.log('[sky] constellations:', clusters.map((c) => `${c.label}(${c.count})`).join(', '));
}

main().catch((err) => {
  console.error('[sky] failed:', err);
  process.exit(1);
});
