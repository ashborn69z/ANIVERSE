import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Clock, Layers, Link2, Move, Footprints, Pause, Play, Plus, RotateCcw, Trash2, Volume2, VolumeX, Waypoints, X, ZoomIn, ZoomOut, Download } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { loadSky } from '../utils/sky';
import { SkyAudio, arpeggioVoices, starVoice } from '../utils/skyAudio';
import { cachedBaseRates, compareSelection, suggestName, kindLabel } from '../utils/skyCompare';
import { buildTour, routeLegs, stopAtDistance, type TourResult } from '../utils/skyTour';
import { useApp } from '../context/AppContext';
import type { SkyCluster, SkyData, SkyStar } from '../types/aniverse';

const STORAGE_KEY = 'aniverse.sky.constellations';
const FIELD = 1000;
const HIT_RADIUS = 11;

interface PersonalConstellation {
  id: string;
  name: string;
  stars: number[];
  created: string;
}

const loadPersonal = (): PersonalConstellation[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((c) => c && Array.isArray(c.stars)) : [];
  } catch {
    return [];
  }
};

const savePersonal = (list: PersonalConstellation[]) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch { /* private mode */ }
};

/** Deterministic pick of one constellation for the day — same sky for everyone. */
const todayIndex = (clusters: SkyCluster[]): number => {
  const key = new Date().toISOString().slice(0, 10);
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h) % Math.max(clusters.length, 1);
};

const spreadLabel = (sigma: number): string => {
  if (sigma < 120) return 'tightly focused';
  if (sigma < 240) return 'balanced';
  if (sigma < 380) return 'wide-ranging';
  return 'eclectic to the point of chaos';
};

const routeDistance = (route: SkyStar[]): number =>
  route.reduce((sum, s, i) => (i === 0 ? 0 : sum + Math.hypot(s.x - route[i - 1].x, s.y - route[i - 1].y)), 0);

const designation = (star: SkyStar, cluster?: SkyCluster) => {
  const abbr = cluster?.abbr || 'SKY';
  const greek = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ'][Math.min(star.rank - 1, 9)];
  return `${abbr}-${String(star.rank).padStart(3, '0')}${star.rank <= 10 ? ` ${greek}` : ''}`;
};

interface Graph {
  adj: number[][];
}

const CELL = 26;

/**
 * k-nearest-neighbour graph over the sky, built with a spatial hash so it stays
 * linear rather than 8.7k². These edges are what a starpath walks along.
 */
function buildGraph(stars: SkyStar[]): Graph {
  const cells = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`;
  stars.forEach((s, i) => {
    const k = key(s.x, s.y);
    const bucket = cells.get(k);
    if (bucket) bucket.push(i); else cells.set(k, [i]);
  });
  const adj: number[][] = stars.map(() => []);
  for (let i = 0; i < stars.length; i += 1) {
    const s = stars[i];
    const cx = Math.floor(s.x / CELL);
    const cy = Math.floor(s.y / CELL);
    const cands: { j: number; d: number }[] = [];
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oy = -1; oy <= 1; oy += 1) {
        const bucket = cells.get(`${cx + ox}:${cy + oy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j === i) continue;
          const dx = stars[j].x - s.x;
          const dy = stars[j].y - s.y;
          cands.push({ j, d: dx * dx + dy * dy });
        }
      }
    }
    cands.sort((a, b) => a.d - b.d);
    adj[i] = cands.slice(0, 14).map((c) => c.j);
  }
  return { adj };
}

/**
 * Dijkstra with a semantic toll: crossing into a different constellation costs
 * extra, so journeys travel *through* families instead of teleporting across the
 * map. The result reads like a route, not a shortcut.
 */
function starpath(graph: Graph, stars: SkyStar[], from: number, to: number): number[] {
  const n = stars.length;
  const dist = new Float64Array(n).fill(Number.POSITIVE_INFINITY);
  const prev = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  dist[from] = 0;
  // small binary heap over (distance, node)
  const heap: number[] = [from];
  const rank = new Float64Array(n);
  const push = (v: number) => {
    heap.push(v);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (rank[heap[parent]] <= rank[heap[i]]) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const last = heap.pop() as number;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let best = i;
        if (l < heap.length && rank[heap[l]] < rank[heap[best]]) best = l;
        if (r < heap.length && rank[heap[r]] < rank[heap[best]]) best = r;
        if (best === i) break;
        [heap[best], heap[i]] = [heap[i], heap[best]];
        i = best;
      }
    }
    return top;
  };
  rank[from] = 0;
  while (heap.length) {
    const u = pop();
    if (seen[u]) continue;
    seen[u] = 1;
    if (u === to) break;
    for (const v of graph.adj[u]) {
      if (seen[v]) continue;
      const dx = stars[v].x - stars[u].x;
      const dy = stars[v].y - stars[u].y;
      const gap = Math.sqrt(dx * dx + dy * dy);
      const toll = stars[v].c === stars[u].c ? 1 : 3;
      const nd = dist[u] + gap * toll;
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
        rank[v] = nd;
        push(v);
      }
    }
  }
  if (prev[to] === -1) return [];
  const route: number[] = [];
  for (let at = to; at !== -1; at = prev[at]) route.push(at);
  return route.reverse();
}

/**
 * Douglas–Peucker over the raw route. The map still draws every hop, but the
 * itinerary only lists the stops where the journey actually turns — which is
 * what makes a 35-hop route readable as seven waypoints.
 */
function simplifyRoute(points: SkyStar[], epsilon = 6): SkyStar[] {
  if (points.length < 3) return points;
  const perpendicular = (p: SkyStar, a: SkyStar, b: SkyStar) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    if (!len) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpendicular(points[i], points[0], points[points.length - 1]);
    if (d > worst) { worst = d; index = i; }
  }
  if (worst > epsilon) {
    const left = simplifyRoute(points.slice(0, index + 1), epsilon);
    const right = simplifyRoute(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [points[0], points[points.length - 1]];
}

/** Andrew's monotone chain — the outline of your taste. */
function convexHull(points: { x: number; y: number }[]): { x: number; y: number }[] {
  if (points.length < 3) return points;
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: { x: number; y: number }[] = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function TokenRow({ token, total }: { token: ReturnType<typeof compareSelection>['shared'][number]; total: number }) {
  const pct = token.baseRate * 100;
  return (
    <li className="flex items-baseline justify-between gap-2 text-[11px]">
      <span className="min-w-0 truncate text-slate-300">
        <span className="text-muted">{kindLabel(token.kind)} · </span>{token.label}
      </span>
      <span className="shrink-0 font-mono text-[10px] text-muted">
        {token.count}/{total} · {pct < 1 ? pct.toFixed(1) : Math.round(pct)}%
      </span>
    </li>
  );
}

export function Sky() {
  const { ready, dataVersion, personal: myLibrary } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const [sky, setSky] = useState<SkyData | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<SkyStar | null>(null);
  const [hovered, setHovered] = useState<SkyStar | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [draft, setDraft] = useState<number[]>([]);
  const [personal, setPersonal] = useState<PersonalConstellation[]>([]);
  const [draftName, setDraftName] = useState('');
  const [showLabels, setShowLabels] = useState(true);
  const [showTaste, setShowTaste] = useState(true);
  const [pathMode, setPathMode] = useState(false);
  const [pathStart, setPathStart] = useState<SkyStar | null>(null);
  const [pathEnd, setPathEnd] = useState<SkyStar | null>(null);
  const [copied, setCopied] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [tour, setTour] = useState<TourResult | null>(null);
  const [tourPlaying, setTourPlaying] = useState(false);
  const [tourStop, setTourStop] = useState(0);
  const [timeline, setTimeline] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [year, setYear] = useState(0);

  const view = useRef({ scale: 1, tx: 0, ty: 0, fitted: false });
  const drag = useRef({ active: false, moved: false, x: 0, y: 0 });
  const pointer = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  const personalRef = useRef<PersonalConstellation[]>([]);
  const overlayRef = useRef<PersonalConstellation | null>(null);
  // read by the renderer without re-creating the draw callback every frame
  const eraRef = useRef({ on: false, year: 9999, ceiling: 9999 });
  const tourDist = useRef(0);
  const audio = useMemo(() => new SkyAudio(), []);

  personalRef.current = personal;

  // --- load the map
  useEffect(() => {
    let cancelled = false;
    loadSky().then((data) => {
      if (cancelled) return;
      if (data) setSky(data); else setLoadError(true);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setPersonal(loadPersonal());
    // A shared constellation can arrive by link, not just from local storage.
    const shared = searchParams.get('sky');
    if (shared) {
      const ids = shared.split(',').map(Number).filter((n) => Number.isFinite(n));
      if (ids.length) overlayRef.current = { id: 'shared', name: searchParams.get('skyName') || 'Shared constellation', stars: ids, created: '' };
    }
  }, [searchParams]);

  const clusters = sky?.clusters || [];
  const stars = sky?.stars || [];
  const starById = useMemo(() => new Map(stars.map((s) => [s.id, s])), [stars]);

  const tonight = useMemo(() => {
    if (!sky) return null;
    const cluster = sky.clusters[todayIndex(sky.clusters)];
    if (!cluster) return null;
    const picks = sky.stars.filter((s) => s.c === cluster.i).sort((a, b) => a.rank - b.rank).slice(0, 9);
    return { cluster, stars: picks };
  }, [sky]);

  // A journey for today, changing at midnight UTC — a reason to come back.
  const journey = useMemo(() => {
    if (!sky || sky.stars.length < 2) return null;
    const key = `${new Date().toISOString().slice(0, 10)}:journey`;
    let h = 2166136261;
    for (let i = 0; i < key.length; i += 1) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    // Endpoints are drawn from the brightest stars so the journey starts and ends
    // somewhere recognisable, and from different families so it actually travels.
    const bright = [...sky.stars].sort((p, q) => q.b - p.b).slice(0, 240);
    const a = bright[Math.abs(h) % bright.length];
    const offset = Math.abs(Math.imul(h, 7919) + 13);
    const others = bright.filter((s) => s.c !== a.c);
    const b = others[offset % Math.max(others.length, 1)];
    if (!a || !b || a.id === b.id) return null;
    return { from: a, to: b };
  }, [sky]);

  // --- compare -------------------------------------------------------------
  // "What do these have in common?" — rarity-weighted, so the answer names what
  // makes the group unusual rather than the tags half the catalogue shares.
  const compareStars = useMemo(
    () => compareIds.map((id) => starById.get(id)).filter((s): s is SkyStar => Boolean(s)),
    [compareIds, starById],
  );
  const catalogueRates = useMemo(
    () => (compareMode && ready ? cachedBaseRates(dataStore.publicCatalog(false)) : null),
    [compareMode, ready, dataVersion],
  );
  const comparison = useMemo(() => {
    if (!catalogueRates || compareStars.length === 0) return null;
    const items = compareStars
      .map((s) => dataStore.byId.get(s.id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    if (items.length < 2) return null;
    return compareSelection(items, catalogueRates);
  }, [catalogueRates, compareStars]);

  // --- time machine -----------------------------------------------------------
  // The catalogue carries 60+ years of release dates; replaying them shows the
  // medium catching fire: 16 titles by 1963, 7,901 by 2026.
  const timelineStats = useMemo(() => {
    if (!sky) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const s of sky.stars) {
      const y = s.year || 0;
      if (!y) continue;
      if (y < min) min = y;
      if (y > max) max = y;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    const span = max - min + 1;
    const perYear = new Uint16Array(span);
    const perYearCluster = new Uint16Array(span * sky.clusters.length);
    let undated = 0;
    for (const s of sky.stars) {
      const y = s.year || 0;
      if (!y) { undated += 1; continue; }
      perYear[y - min] += 1;
      perYearCluster[(y - min) * sky.clusters.length + s.c] += 1;
    }
    const cumulative = new Uint16Array(span);
    let running = 0;
    for (let i = 0; i < span; i += 1) { running += perYear[i]; cumulative[i] = running; }
    return { min, max, span, perYear, perYearCluster, cumulative, undated };
  }, [sky]);

  // playback: about four years a second, pausing at the end
  useEffect(() => {
    if (!playing || !timelineStats) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // clamp: a backgrounded tab returns with minutes of wall clock on the
      // first frame, and the replay must not teleport to the end
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      setYear((y) => {
        const next = y + dt * 0.0042;
        if (next >= timelineStats.max) { setPlaying(false); return timelineStats.max; }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, timelineStats]);

  const eraYear = Math.floor(year);
  const eraReadout = useMemo(() => {
    if (!timelineStats || !sky) return null;
    const idx = Math.max(0, Math.min(timelineStats.span - 1, eraYear - timelineStats.min));
    const lit = timelineStats.cumulative[idx] + (eraYear >= timelineStats.max ? timelineStats.undated : 0);
    const thisYear = timelineStats.perYear[idx];
    let bestCluster = 0;
    let bestCount = -1;
    for (let c = 0; c < sky.clusters.length; c += 1) {
      const v = timelineStats.perYearCluster[idx * sky.clusters.length + c];
      if (v > bestCount) { bestCount = v; bestCluster = c; }
    }
    return { lit, thisYear, cluster: sky.clusters[bestCluster], bestCount };
  }, [timelineStats, sky, eraYear]);


  const indexById = useMemo(() => new Map(stars.map((s, i) => [s.id, i])), [stars]);

  // Your taste, drawn against the whole medium.
  const tasteStars = useMemo(() => stars.filter((s) => myLibrary[s.id]), [stars, myLibrary]);
  const taste = useMemo(() => {
    if (!tasteStars.length) return null;
    const count = tasteStars.length;
    const cx = tasteStars.reduce((sum, s) => sum + s.x, 0) / count;
    const cy = tasteStars.reduce((sum, s) => sum + s.y, 0) / count;
    const tally = new Map<number, number>();
    for (const s of tasteStars) tally.set(s.c, (tally.get(s.c) || 0) + 1);
    const ordered = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    const sigma = Math.sqrt(tasteStars.reduce((sum, s) => sum + (s.x - cx) ** 2 + (s.y - cy) ** 2, 0) / count);
    let centre: SkyStar | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const s of stars) {
      const d = (s.x - cx) ** 2 + (s.y - cy) ** 2;
      if (d < bestD) { bestD = d; centre = s; }
    }
    return {
      count,
      cx,
      cy,
      sigma,
      hull: convexHull(tasteStars.map((s) => ({ x: s.x, y: s.y }))),
      dominant: clusters[ordered[0]?.[0] ?? 0],
      dominantCount: ordered[0]?.[1] ?? 0,
      second: ordered[1] ? { cluster: clusters[ordered[1][0]], count: ordered[1][1] } : null,
      centre,
    };
  }, [tasteStars, stars, clusters]);

  // A starpath only builds its graph when the mode is on.
  const graph = useMemo(() => (pathMode && stars.length ? buildGraph(stars) : null), [pathMode, stars]);
  const route = useMemo(() => {
    if (!graph || !pathStart || !pathEnd) return [];
    const a = indexById.get(pathStart.id);
    const b = indexById.get(pathEnd.id);
    if (a === undefined || b === undefined || a === b) return [];
    return starpath(graph, stars, a, b);
  }, [graph, pathStart, pathEnd, stars, indexById]);
  const routeStars = useMemo(() => route.map((i) => stars[i]).filter(Boolean), [route, stars]);
  const waypoints = useMemo(() => simplifyRoute(routeStars), [routeStars]);
  const crossings = useMemo(
    () => routeStars.reduce((n, s, i) => (i > 0 && routeStars[i - 1].c !== s.c ? n + 1 : n), 0),
    [routeStars],
  );

  // --- projection helpers
  const toScreen = useCallback((x: number, y: number) => {
    const v = view.current;
    return { x: x * v.scale + v.tx, y: y * v.scale + v.ty };
  }, []);

  const toWorld = useCallback((x: number, y: number) => {
    const v = view.current;
    return { x: (x - v.tx) / v.scale, y: (y - v.ty) / v.scale };
  }, []);

  const fit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return; // layout not settled yet — leave fitted=false
    const scale = Math.min(w, h) / FIELD * 0.94;
    view.current = { scale, tx: (w - FIELD * scale) / 2, ty: (h - FIELD * scale) / 2, fitted: true };
  }, []);

  // --- sprites: one soft glow per constellation colour, reused for every star
  const sprites = useMemo(() => {
    const map = new Map<number, HTMLCanvasElement>();
    if (typeof document === 'undefined') return map;
    clusters.forEach((c) => {
      const size = 64;
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.22, c.color);
      grad.addColorStop(0.55, `${c.color}66`);
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.fill();
      map.set(c.i, cv);
    });
    return map;
  }, [clusters]);

  // --- the renderer
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !sky) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    if (!w || !h) return;
    if (!view.current.fitted) fit();
    if (!view.current.fitted) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const v = view.current;

    // constellation names, drawn under the stars
    if (showLabels && v.scale > 0.45) {
      ctx.textAlign = 'center';
      // names shrink as you zoom out so 16 of them still fit, and gain a dark
      // halo so they stay legible over the brightest nebula cores
      const nameScale = Math.max(0.8, Math.min(1.6, 1.45 - Math.log10(Math.max(v.scale, 0.5)) * 1.1));
      ctx.font = `700 ${Math.round(10 * nameScale)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.shadowColor = 'rgba(3,5,10,0.95)';
      ctx.shadowBlur = 7;
      for (const c of sky.clusters) {
        const p = toScreen(c.cx, c.cy);
        if (p.x < -60 || p.y < -20 || p.x > w + 60 || p.y > h + 20) continue;
        ctx.fillStyle = `${c.color}dd`;
        ctx.globalAlpha = 0.85;
        ctx.fillText(c.label.toUpperCase().split('').join('\u200a'), p.x, p.y);
        ctx.globalAlpha = 1;
      }
      ctx.shadowBlur = 0;
    }

    // shared / saved constellations
    const painted = [...personalRef.current, ...(overlayRef.current ? [overlayRef.current] : [])];
    for (const con of painted) {
      const pts = con.stars.map((id) => starById.get(id)).filter(Boolean) as SkyStar[];
      if (pts.length < 2) continue;
      ctx.beginPath();
      pts.forEach((s, i) => {
        const p = toScreen(s.x, s.y);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(168,85,247,0.75)';
      ctx.lineWidth = 1.6;
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
      const mid = toScreen(pts[Math.floor(pts.length / 2)].x, pts[Math.floor(pts.length / 2)].y);
      ctx.fillStyle = 'rgba(226,232,240,0.85)';
      ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(con.name, mid.x, mid.y - 10);
    }

    // tonight's arc
    if (tonight && tonight.stars.length > 1) {
      ctx.beginPath();
      tonight.stars.forEach((s, i) => {
        const p = toScreen(s.x, s.y);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = `${tonight.cluster.color}55`;
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // your taste, drawn as territory on the map
    if (showTaste && taste && taste.count > 1) {
      const hull = taste.hull.map((pt) => toScreen(pt.x, pt.y));
      if (hull.length > 2) {
        ctx.beginPath();
        hull.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.closePath();
        ctx.fillStyle = 'rgba(56,189,248,0.07)';
        ctx.fill();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(56,189,248,0.55)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const centre = toScreen(taste.cx, taste.cy);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(centre.x - 7, centre.y); ctx.lineTo(centre.x + 7, centre.y);
      ctx.moveTo(centre.x, centre.y - 7); ctx.lineTo(centre.x, centre.y + 7);
      ctx.stroke();
      ctx.fillStyle = 'rgba(226,240,255,0.9)';
      ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('YOU', centre.x, centre.y - 13);
    }

    // a starpath through the families
    if (routeStars.length > 1) {
      ctx.beginPath();
      routeStars.forEach((st, i) => {
        const pt = toScreen(st.x, st.y);
        if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = 'rgba(52,211,153,0.9)';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.shadowBlur = 0;
      for (const st of routeStars) {
        const pt = toScreen(st.x, st.y);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#0b1220';
        ctx.fill();
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // draft constellation
    if (draft.length > 1) {
      ctx.beginPath();
      draft.forEach((id, i) => {
        const s = starById.get(id);
        if (!s) return;
        const p = toScreen(s.x, s.y);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(56,189,248,0.9)';
      ctx.lineWidth = 1.8;
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // stars, additively blended so dense regions glow like real nebulae
    ctx.globalCompositeOperation = 'lighter';
    const margin = 24;
    // The time machine replays the catalogue: stars not yet released are drawn as
    // a faint skeleton, and the ones that have just ignited flare for two years.
    const era = eraRef.current;
    for (const s of sky.stars) {
      const p = toScreen(s.x, s.y);
      if (p.x < -margin || p.y < -margin || p.x > w + margin || p.y > h + margin) continue;
      const sprite = sprites.get(s.c);
      if (!sprite) continue;
      const size = Math.max(3, s.r * 2.9 * Math.max(v.scale, 0.28));
      let alpha = 0.34 + s.b * 0.62;
      let drawSize = size;
      if (era.on) {
        const born = s.year || era.ceiling; // undated titles join at the end
        if (born > era.year) {
          ctx.globalAlpha = 0.05;
          ctx.drawImage(sprite, p.x - size * 0.4, p.y - size * 0.4, size * 0.8, size * 0.8);
          continue;
        }
        const age = era.year - born;
        if (born > 0 && age < 2) {
          alpha = Math.min(1, alpha + 0.25);
          drawSize = size * (1 + (2 - age) * 0.5);
        }
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, p.x - drawSize / 2, p.y - drawSize / 2, drawSize, drawSize);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // rings: hovered, selected, tonight
    const ring = (s: SkyStar, stroke: string, radius: number) => {
      if (era.on && (s.year || 0) > era.year) return;
      const p = toScreen(s.x, s.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(radius, s.r * v.scale * 1.8), 0, Math.PI * 2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    };
    if (tonight) for (const s of tonight.stars) ring(s, `${tonight.cluster.color}aa`, 7);
    if (hovered) ring(hovered, 'rgba(255,255,255,0.9)', 9);
    if (selected) ring(selected, '#38bdf8', 11);

    // the journey through the library: the route, then where the walker is
    if (tour && tour.order.length > 1) {
      const stops = tour.order.map((id) => starById.get(id)).filter((st): st is SkyStar => Boolean(st));
      if (stops.length > 1) {
        ctx.beginPath();
        stops.forEach((st, i) => {
          const p = toScreen(st.x, st.y);
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        });
        ctx.strokeStyle = 'rgba(167,139,250,0.5)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // walker position, interpolated along the current leg
        const travelled = tourDist.current;
        if (travelled > 0) {
          let acc = 0;
          for (let i = 0; i < stops.length - 1; i += 1) {
            const a = stops[i];
            const b = stops[i + 1];
            const legLen = Math.hypot(a.x - b.x, a.y - b.y);
            if (acc + legLen >= travelled || i === stops.length - 2) {
              const t = legLen > 0 ? Math.min(1, (travelled - acc) / legLen) : 0;
              const px = toScreen(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
              const glow = ctx.createRadialGradient(px.x, px.y, 0, px.x, px.y, 18);
              glow.addColorStop(0, 'rgba(255,255,255,0.95)');
              glow.addColorStop(0.4, 'rgba(167,139,250,0.9)');
              glow.addColorStop(1, 'rgba(167,139,250,0)');
              ctx.fillStyle = glow;
              ctx.beginPath();
              ctx.arc(px.x, px.y, 18, 0, Math.PI * 2);
              ctx.fill();
              break;
            }
            acc += legLen;
          }
        }
        // mark both ends of the journey
        const first = toScreen(stops[0].x, stops[0].y);
        const last = toScreen(stops[stops.length - 1].x, stops[stops.length - 1].y);
        for (const [p, colour] of [[first, 'rgba(167,139,250,0.95)'], [last, 'rgba(244,114,182,0.95)']] as const) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
          ctx.strokeStyle = colour;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    // compare selection: joined in the order you picked them
    if (compareStars.length) {
      if (compareStars.length > 1) {
        ctx.beginPath();
        compareStars.forEach((st, i) => {
          const p = toScreen(st.x, st.y);
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        });
        ctx.strokeStyle = 'rgba(252,211,77,0.85)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.shadowColor = '#fcd34d';
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;
      }
      for (const st of compareStars) ring(st, 'rgba(252,211,77,0.95)', 8);
    }

  }, [sky, clusters, sprites, toScreen, showLabels, personal, draft, hovered, selected, tonight, starById, fit, showTaste, taste, routeStars, compareStars, tour]);

  const requestDraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      draw();
    });
  }, [draw]);

  // Deep link: /sky?star=<id> opens the map centred on that star.
  useEffect(() => {
    const wanted = Number(searchParams.get('star'));
    if (!wanted || !sky) return;
    const node = starById.get(wanted);
    if (!node) return;
    setSelected(node);
    const canvas = canvasRef.current;
    if (canvas && canvas.clientWidth) {
      const scale = Math.max(view.current.scale, 3.2);
      view.current = { scale, tx: canvas.clientWidth / 2 - node.x * scale, ty: canvas.clientHeight / 2 - node.y * scale, fitted: true };
      requestDraw();
    }
  }, [searchParams, sky, starById, requestDraw]);

  // Save what you are looking at as an image — a drawn constellation, your taste
  // territory or a starpath read better as a picture than as a link.
  const [exported, setExported] = useState(false);
  const exportPng = useCallback(() => {
    const live = canvasRef.current;
    if (!live || !sky || !live.width || !live.height) return;
    const W = 1600;
    const FOOT = 104;
    const areaH = Math.round((live.height / live.width) * W);
    const H = areaH + FOOT;
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#05060c';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(live, 0, 0, W, areaH);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '700 28px Inter, system-ui, sans-serif';
    ctx.fillText('ANIVERSE — The Sky', 48, areaH + 44);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    const sel = selected ? dataStore.byId.get(selected.id) : null;
    const tag = sel ? `${sel.title} · ` : '';
    const eraTag = timeline ? ` · as of ${eraYear}` : '';
    ctx.fillText(`${tag}${sky.count.toLocaleString()} titles · ${sky.clusters.length} constellations${eraTag} · every anime is a star`, 48, areaH + 78);
    const stamp = new Date().toISOString().slice(0, 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillText(stamp, W - 48, areaH + 44);
    ctx.textAlign = 'left';
    const link = document.createElement('a');
    link.download = `aniverse-sky-${stamp}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    setExported(true);
    setTimeout(() => setExported(false), 2000);
  }, [sky, selected, timeline, eraYear]);

  // keep the renderer's clock in sync and repaint
  useEffect(() => {
    eraRef.current.on = timeline;
    eraRef.current.year = timeline ? year : 9999;
    eraRef.current.ceiling = timelineStats ? timelineStats.max : 9999;
    requestDraw();
  }, [timeline, year, requestDraw, timelineStats]);

  // --- sound -------------------------------------------------------------
  const playStar = useCallback((star: SkyStar) => {
    if (!soundOn || !sky) return;
    audio.pluck(starVoice(star, sky.size));
  }, [soundOn, sky, audio]);
  const playStarRef = useRef(playStar);
  useEffect(() => { playStarRef.current = playStar; }, [playStar]);

  // --- journey through the library -----------------------------------------
  const startTour = useCallback(() => {
    const points = tasteStars.map((st) => ({ id: st.id, x: st.x, y: st.y }));
    const result = buildTour(points);
    setTour(result);
    setTourStop(0);
    tourDist.current = 0;
    setTourPlaying(Boolean(result && result.order.length > 1));
  }, [tasteStars]);

  // the walker: constant speed along the route, one pluck per new stop
  useEffect(() => {
    if (!tourPlaying || !tour || tour.order.length < 2) return undefined;
    const points = tour.order
      .map((id) => starById.get(id))
      .filter((st): st is SkyStar => Boolean(st))
      .map((st) => ({ id: st.id, x: st.x, y: st.y }));
    if (points.length < 2) return undefined;
    const { cumulative, total } = routeLegs(points, tour.order);
    const speed = total / 24; // ~24 seconds for the whole walk
    let raf = 0;
    let last = performance.now();
    let lastStop = stopAtDistance(cumulative, tourDist.current);
    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      tourDist.current = Math.min(total, tourDist.current + (speed * dt) / 1000);
      const stop = stopAtDistance(cumulative, tourDist.current);
      if (stop !== lastStop) {
        lastStop = stop;
        setTourStop(stop);
        const star = starById.get(tour.order[stop]);
        if (star) playStarRef.current(star);
      }
      requestDraw();
      if (tourDist.current >= total) { setTourPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tourPlaying, tour, starById, requestDraw]);


  const voicesFor = useCallback((list: SkyStar[]) => {
    if (!sky) return [];
    return list.map((s) => starVoice(s, sky.size));
  }, [sky]);

  const toggleSound = useCallback(async () => {
    if (soundOn) {
      audio.disable();
      setSoundOn(false);
      return;
    }
    const ok = await audio.enable();
    setSoundOn(ok);
  }, [soundOn, audio]);

  useEffect(() => () => audio.dispose(), [audio]);

  // do not keep oscillating in a background tab
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) audio.suspend(); else audio.resume(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [audio]);

  useEffect(() => { requestDraw(); }, [requestDraw, sky, showLabels, draft, hovered, selected, personal]);

  useEffect(() => {
    const el = wrapRef.current;
    if (el && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => { if (!view.current.fitted) requestDraw(); });
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [requestDraw, sky]);

  useEffect(() => {
    const onResize = () => { view.current.fitted = false; requestDraw(); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [requestDraw]);

  // --- hit testing
  const nearest = useCallback((clientX: number, clientY: number): SkyStar | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    let best: SkyStar | null = null;
    let bestD = HIT_RADIUS * HIT_RADIUS;
    for (const s of sky?.stars || []) {
      const p = toScreen(s.x, s.y);
      const dx = p.x - mx;
      const dy = p.y - my;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }, [sky, toScreen]);

  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    const v = view.current;
    const next = Math.max(0.35, Math.min(14, v.scale * factor));
    const k = next / v.scale;
    view.current = { scale: next, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k, fitted: true };
    requestDraw();
  }, [requestDraw]);

  // --- pointer + wheel + keyboard
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const onPointerDown = (e: PointerEvent) => {
      drag.current = { active: true, moved: false, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      if (drag.current.active) {
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
        view.current.tx += dx;
        view.current.ty += dy;
        drag.current.x = e.clientX;
        drag.current.y = e.clientY;
        requestDraw();
        return;
      }
      const hit = nearest(e.clientX, e.clientY);
      if (hit?.id !== hovered?.id) setHovered(hit);
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasDrag = drag.current.moved;
      drag.current.active = false;
      if (wasDrag) return;
      const hit = nearest(e.clientX, e.clientY);
      if (drawMode) {
        if (hit) setDraft((d) => (d.includes(hit.id) ? d : [...d, hit.id]));
        return;
      }
      if (compareMode) {
        if (!hit) return;
        setCompareIds((ids) => {
          if (ids.includes(hit.id)) return ids.filter((id) => id !== hit.id);
          if (ids.length >= 8) return ids;
          return [...ids, hit.id];
        });
        playStarRef.current(hit);
        return;
      }
      if (pathMode) {
        if (!hit) return;
        if (!pathStart || pathEnd) { setPathStart(hit); setPathEnd(null); return; }
        if (hit.id === pathStart.id) { setPathStart(null); return; }
        setPathEnd(hit);
        return;
      }
      setSelected(hit);
      if (hit) playStarRef.current(hit);
    };
    const onPointerLeave = () => { setHovered(null); drag.current.active = false; };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.16 : 1 / 1.16, e.clientX - rect.left, e.clientY - rect.top);
    };
    const onKey = (e: KeyboardEvent) => {
      const step = 60;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(e.key)) e.preventDefault();
      const v = view.current;
      if (e.key === 'ArrowLeft') { view.current = { ...v, tx: v.tx - step }; requestDraw(); }
      else if (e.key === 'ArrowRight') { view.current = { ...v, tx: v.tx + step }; requestDraw(); }
      else if (e.key === 'ArrowUp') { view.current = { ...v, ty: v.ty - step }; requestDraw(); }
      else if (e.key === 'ArrowDown') { view.current = { ...v, ty: v.ty + step }; requestDraw(); }
      else if (e.key === '+' || e.key === '=') { zoomAt(1.2, canvas.clientWidth / 2, canvas.clientHeight / 2); }
      else if (e.key === '-') { zoomAt(1 / 1.2, canvas.clientWidth / 2, canvas.clientHeight / 2); }
      else if (e.key === 'Enter' && selected && dataStore.byId.get(selected.id)) {
        window.location.href = `${import.meta.env.BASE_URL || '/'}anime/${dataStore.byId.get(selected.id)?.slug}`;
      } else if (e.key === 'Escape') { setSelected(null); setDraft([]); }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKey);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKey);
    };
  }, [drawMode, hovered, nearest, requestDraw, selected, zoomAt, pathMode, pathStart, pathEnd, compareMode]);

  const selectedAnime = selected ? dataStore.byId.get(selected.id) : undefined;
  const hoveredAnime = hovered ? dataStore.byId.get(hovered.id) : undefined;
  const hoveredCluster = hovered ? clusters[hovered.c] : undefined;

  const sealConstellation = () => {
    if (draft.length < 2) return;
    const entry: PersonalConstellation = {
      id: `c${Date.now()}`,
      name: draftName.trim() || `Constellation of ${draft.length} stars`,
      stars: draft,
      created: new Date().toISOString(),
    };
    const next = [...personal, entry];
    setPersonal(next);
    savePersonal(next);
    setDraft([]);
    setDraftName('');
    setDrawMode(false);
  };

  const shareDraft = async () => {
    if (draft.length < 2) return;
    const next = new URLSearchParams(searchParams);
    next.set('sky', draft.join(','));
    next.set('skyName', draftName.trim() || 'Shared constellation');
    setSearchParams(next);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch { setCopied(false); }
  };

  const removeConstellation = (id: string) => {
    const next = personal.filter((c) => c.id !== id);
    setPersonal(next);
    savePersonal(next);
  };

  // --- panel copy
  const stat = sky ? `${sky.count.toLocaleString()} stars · ${sky.clusters.length} constellations` : 'charting the sky…';

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-electric">The Sky</p>
          <h1 className="font-display mt-1 text-3xl font-black tracking-tight text-mist sm:text-4xl">Every Anime Is a Star</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Positions are computed from each title&rsquo;s DNA — genres, themes, studio, era and format — so
            neighbours in the sky are usually neighbours in taste. Constellations were discovered from the catalogue,
            not drawn by hand. Drag to travel, scroll to zoom, click a star to open it, or draw your own.
            Switch on <span className="font-semibold text-mist">My taste</span> to see your own library as territory on the map,
            or <span className="font-semibold text-mist">Starpath</span> to route between any two stars through the families between them.
          </p>
        </div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted" aria-live="polite">{stat}</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div
          ref={wrapRef}
          className="relative overflow-hidden rounded-3xl border border-line bg-[#05060c] shadow-2xl"
          style={{ height: 'min(72vh, 720px)' }}
        >
          <canvas
            ref={canvasRef}
            className={`h-full w-full touch-none ${drawMode ? 'cursor-crosshair' : hovered ? 'cursor-pointer' : 'cursor-grab'}`}
            role="img"
            aria-label={`Constellation map of ${sky?.count || 0} anime. Use arrow keys to pan, plus and minus to zoom, Enter to open the selected title.`}
            tabIndex={0}
          />

          {!sky && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <p className="animate-pulse text-sm font-semibold text-muted">{loadError ? 'The sky could not be charted.' : 'Charting the sky…'}</p>
            </div>
          )}

          {hovered && sky && (
            <div
              className="pointer-events-none absolute z-20 max-w-[240px] rounded-xl border border-line bg-midnight/95 px-3 py-2 shadow-xl backdrop-blur"
              style={{
                left: Math.min(Math.max(pointer.current.x - (canvasRef.current?.getBoundingClientRect().left || 0) + 14, 8), (canvasRef.current?.clientWidth || 400) - 248),
                top: Math.min(Math.max(pointer.current.y - (canvasRef.current?.getBoundingClientRect().top || 0) - 12, 8), (canvasRef.current?.clientHeight || 400) - 80),
              }}
            >
              <p className="truncate text-sm font-bold text-mist">{hoveredAnime?.title || designation(hovered, hoveredCluster)}</p>
              <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: hoveredCluster?.color }}>
                {hoveredCluster?.label} · {designation(hovered, hoveredCluster)}
              </p>
              {hoveredAnime && (
                <p className="mt-1 text-[11px] text-muted">
                  {hoveredAnime.year || 'TBA'} · {hoveredAnime.format} · {hoveredAnime.averageScore ? `${(hoveredAnime.averageScore / 10).toFixed(1)}/10` : 'unrated'}
                </p>
              )}
            </div>
          )}

          <div className="absolute left-3 top-3 flex flex-col gap-2">
            <div className="flex overflow-hidden rounded-xl border border-line bg-midnight/85 backdrop-blur">
              <button type="button" onClick={() => zoomAt(1.35, (canvasRef.current?.clientWidth || 0) / 2, (canvasRef.current?.clientHeight || 0) / 2)} aria-label="Zoom in" className="p-2 text-mist hover:bg-white/10"><ZoomIn className="h-4 w-4" aria-hidden /></button>
              <button type="button" onClick={() => zoomAt(1 / 1.35, (canvasRef.current?.clientWidth || 0) / 2, (canvasRef.current?.clientHeight || 0) / 2)} aria-label="Zoom out" className="p-2 text-mist hover:bg-white/10"><ZoomOut className="h-4 w-4" aria-hidden /></button>
              <button type="button" onClick={() => { fit(); requestDraw(); }} aria-label="Reset view" className="p-2 text-mist hover:bg-white/10"><RotateCcw className="h-4 w-4" aria-hidden /></button>
            </div>
            <button
              type="button"
              onClick={() => { setDrawMode((d) => !d); setDraft([]); }}
              aria-pressed={drawMode}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur transition ${drawMode ? 'border-electric bg-electric/20 text-mist' : 'border-line bg-midnight/85 text-muted hover:text-mist'}`}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> {drawMode ? 'Drawing…' : 'Draw constellation'}
            </button>
            <button
              type="button"
              onClick={() => setShowTaste((v) => !v)}
              aria-pressed={showTaste}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur transition ${showTaste && taste ? 'border-electric/60 bg-electric/10 text-mist' : 'border-line bg-midnight/85 text-muted hover:text-mist'}`}
            >
              <span className="h-2 w-2 rounded-full bg-electric shadow-[0_0_8px_#38bdf8]" aria-hidden />
              My taste{taste ? ` · ${taste.count}` : ''}
            </button>
            <button
              type="button"
              onClick={() => { setPathMode((v) => !v); setPathStart(null); setPathEnd(null); }}
              aria-pressed={pathMode}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur transition ${pathMode ? 'border-emerald-400/60 bg-emerald-400/10 text-mist' : 'border-line bg-midnight/85 text-muted hover:text-mist'}`}
            >
              <Footprints className="h-3.5 w-3.5" aria-hidden /> Starpath
            </button>
            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              aria-pressed={showLabels}
              className="rounded-xl border border-line bg-midnight/85 px-3 py-2 text-xs font-bold text-muted backdrop-blur transition hover:text-mist"
            >
              {showLabels ? 'Hide names' : 'Show names'}
            </button>
            <button
              type="button"
              onClick={exportPng}
              className="flex items-center gap-2 rounded-xl border border-line bg-midnight/85 px-3 py-2 text-xs font-bold text-muted backdrop-blur transition hover:text-mist"
              title="Save this view as a PNG"
            >
              <Download className="h-3.5 w-3.5" aria-hidden /> {exported ? 'Saved' : 'Save image'}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !timeline;
                setTimeline(next);
                if (next && timelineStats) {
                  setYear(timelineStats.max);
                  setPlaying(false);
                }
              }}
              aria-pressed={timeline}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur transition ${timeline ? 'border-amber-300/60 bg-amber-300/10 text-mist' : 'border-line bg-midnight/85 text-muted hover:text-mist'}`}
              title="Replay the catalogue by release year"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden /> Timeline
            </button>
            <button
              type="button"
              onClick={() => { void toggleSound(); }}
              aria-pressed={soundOn}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur transition ${soundOn ? 'border-fuchsia-300/60 bg-fuchsia-300/10 text-mist' : 'border-line bg-midnight/85 text-muted hover:text-mist'}`}
              title="Hear the sky — each family is a note, each star a pluck"
            >
              {soundOn ? <Volume2 className="h-3.5 w-3.5" aria-hidden /> : <VolumeX className="h-3.5 w-3.5" aria-hidden />}
              {soundOn ? 'Sound on' : 'Sound'}
            </button>
            <button
              type="button"
              onClick={() => { setCompareMode((v) => !v); setCompareIds([]); }}
              aria-pressed={compareMode}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold backdrop-blur transition ${compareMode ? 'border-amber-300/60 bg-amber-300/10 text-mist' : 'border-line bg-midnight/85 text-muted hover:text-mist'}`}
              title="Pick several stars and see what they share"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden /> Compare{compareMode && compareIds.length ? ` · ${compareIds.length}` : ''}
            </button>
          </div>

          {timeline && timelineStats && (
            <div className="absolute inset-x-3 bottom-3 mx-auto max-w-2xl rounded-2xl border border-amber-300/25 bg-midnight/90 p-3 backdrop-blur">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (eraYear >= timelineStats.max) setYear(timelineStats.min);
                    setPlaying((p) => !p);
                  }}
                  aria-label={playing ? 'Pause the replay' : 'Play the replay'}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-300/15 text-amber-200 transition hover:bg-amber-300/25"
                >
                  {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
                </button>
                <span className="w-12 shrink-0 font-mono text-sm font-bold text-mist">{eraYear}</span>
                <input
                  type="range"
                  min={timelineStats.min}
                  max={timelineStats.max}
                  step={1}
                  value={eraYear}
                  onChange={(e) => { setPlaying(false); setYear(Number(e.target.value)); }}
                  aria-label="Release year"
                  className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-white/15 accent-amber-300"
                />
                <span className="shrink-0 text-[11px] font-semibold text-muted">
                  {eraReadout ? `${eraReadout.lit.toLocaleString()} ignited` : ''}
                </span>
              </div>
              {eraReadout && (
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  <span className="font-semibold text-mist">{eraReadout.thisYear}</span> released this year
                  {eraReadout.bestCount > 0 && (
                    <> · <span style={{ color: eraReadout.cluster.color }}>{eraReadout.cluster.label}</span> leads it with {eraReadout.bestCount}</>
                  )}
                  {' '}· stars not yet born are drawn as dust
                </p>
              )}
            </div>
          )}          {!timeline && (
            <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-xl border border-line bg-midnight/85 px-3 py-2 text-[11px] font-semibold text-muted backdrop-blur">
              <Move className="h-3 w-3" aria-hidden /> drag · scroll · click
            </div>
          )}
        </div>

        <aside className="space-y-3">
          {tonight && sky && (
            <section className="rounded-2xl border border-line bg-panel/50 p-4" aria-label="Tonight's constellation">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Tonight&rsquo;s sky</p>
              <p className="font-display mt-1 text-lg font-black" style={{ color: tonight.cluster.color }}>{tonight.cluster.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                The {tonight.stars.length} brightest stars of this arm are ringed for {new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}. Same sky for everyone, everywhere — it turns at midnight UTC.
              </p>
              <ul className="mt-2 space-y-1">
                {tonight.stars.map((st) => {
                  const a = dataStore.byId.get(st.id);
                  return (
                    <li key={st.id} className="flex items-center gap-2 text-[11px]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: tonight.cluster.color }} aria-hidden />
                      {a
                        ? <Link to={`/anime/${a.slug}`} className="truncate text-slate-300 hover:text-electric">{a.title}</Link>
                        : <span className="truncate text-muted">{designation(st, tonight.cluster)}</span>}
                    </li>
                  );
                })}
              </ul>
              {soundOn && (
                <button
                  type="button"
                  onClick={() => audio.sequence(arpeggioVoices(tonight.stars, sky?.size || 1000), 300)}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-fuchsia-300/40 bg-fuchsia-300/10 px-3 py-2 text-[11px] font-bold text-mist transition hover:bg-fuchsia-300/20"
                >
                  <Volume2 className="h-3 w-3" aria-hidden /> Hear tonight&rsquo;s arc
                </button>
              )}
            </section>
          )}

          {selected && sky && (
            <section className="rounded-2xl border border-electric/40 bg-panel/60 p-4" aria-label="Selected star">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: clusters[selected.c]?.color }}>
                {clusters[selected.c]?.label} · {designation(selected, clusters[selected.c])}
              </p>
              <h2 className="font-display mt-1 text-lg font-black text-mist">{selectedAnime?.title || 'Resolving star…'}</h2>
              <p className="mt-1 text-xs text-muted">
                {selectedAnime ? `${selectedAnime.year || 'TBA'} · ${selectedAnime.format} · score ${selectedAnime.averageScore ? (selectedAnime.averageScore / 10).toFixed(1) : '—'} · ${selectedAnime.popularity.toLocaleString()} fans` : 'Title arrives with the full catalogue.'}
              </p>
              {selectedAnime && (
                <>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-300">{selectedAnime.shortOverview}</p>
                  <Link to={`/anime/${selectedAnime.slug}`} className="btn-primary mt-3 inline-flex w-full items-center justify-center rounded-xl px-4 py-2 text-sm font-bold">
                    Open {selectedAnime.title.slice(0, 22)}
                  </Link>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = new URLSearchParams(searchParams);
                      next.set('star', String(selected.id));
                      setSearchParams(next);
                      try {
                        await navigator.clipboard.writeText(window.location.href);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      } catch { /* clipboard blocked */ }
                    }}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line px-3 py-2 text-[11px] font-bold text-muted transition hover:text-mist"
                  >
                    <Link2 className="h-3 w-3" aria-hidden /> {copied ? 'Link copied' : 'Share this star'}
                  </button>
                </>
              )}
            </section>
          )}

          {drawMode && (
            <section className="rounded-2xl border border-electric/40 bg-panel/60 p-4" aria-label="Draw a constellation">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-electric">Drawing</p>
              <p className="mt-1 text-xs text-muted">{draft.length} star{draft.length === 1 ? '' : 's'} chosen. Click stars in the order you want them joined.</p>
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Name your constellation"
                maxLength={42}
                className="mt-2 w-full rounded-xl border border-line bg-black/30 px-3 py-2 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none"
              />
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={sealConstellation} disabled={draft.length < 2} className="btn-primary flex-1 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-40">Save</button>
                <button type="button" onClick={shareDraft} disabled={draft.length < 2} className="flex items-center justify-center gap-1 rounded-xl border border-line px-3 py-2 text-xs font-bold text-mist disabled:opacity-40"><Link2 className="h-3.5 w-3.5" aria-hidden /> {copied ? 'Copied' : 'Share'}</button>
              </div>
              <button type="button" onClick={() => setDraft([])} className="mt-2 text-[11px] font-semibold text-muted hover:text-mist">Clear ({draft.length})</button>
            </section>
          )}

          {showTaste && (
            <section className="rounded-2xl border border-electric/40 bg-panel/60 p-4" aria-label="Your taste signature">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-electric">Your taste signature</p>
              {taste ? (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    <span className="font-bold text-mist">{taste.count}</span> titles · {spreadLabel(taste.sigma)} · centred in{' '}
                    <span style={{ color: taste.dominant?.color }}>{taste.dominant?.label}</span>{' '}
                    ({Math.round((taste.dominantCount / taste.count) * 100)}%)
                  </p>
                  {taste.second && (
                    <p className="mt-1 text-[11px] text-muted">
                      Then {taste.second.cluster?.label} ({Math.round((taste.second.count / taste.count) * 100)}%) — your second home.
                    </p>
                  )}
                  {taste.centre && dataStore.byId.get(taste.centre.id) && (
                    <p className="mt-2 text-[11px] text-muted">
                      Centre of mass:{' '}
                      <Link to={`/anime/${dataStore.byId.get(taste.centre.id)?.slug}`} className="font-semibold text-electric hover:underline">
                        {dataStore.byId.get(taste.centre.id)?.title}
                      </Link>
                    </p>
                  )}
                  <p className="mt-2 text-[11px] leading-relaxed text-muted">The shaded territory is the outline of everything you have marked.</p>
                  <Link to="/my-universe" className="mt-2 inline-block text-[11px] font-semibold text-electric hover:underline">Open My Universe →</Link>
                  <button
                    type="button"
                    onClick={startTour}
                    disabled={tasteStars.length < 3}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-violet-300/40 bg-violet-300/10 px-3 py-2 text-[11px] font-bold text-mist transition hover:bg-violet-300/20 disabled:opacity-40"
                    title="Order your whole library into one route and walk it"
                  >
                    <Waypoints className="h-3 w-3" aria-hidden /> Walk my library
                  </button>
                  {soundOn && (
                    <button
                      type="button"
                      onClick={() => audio.chord(voicesFor([...tasteStars].sort((a, b) => b.b - a.b).slice(0, 10)), 0.09)}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-fuchsia-300/40 bg-fuchsia-300/10 px-3 py-2 text-[11px] font-bold text-mist transition hover:bg-fuchsia-300/20"
                    >
                      <Volume2 className="h-3 w-3" aria-hidden /> Hear your taste
                    </button>
                  )}
                </>
              ) : (
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Nothing marked yet. Add titles in{' '}
                  <Link to="/my-universe" className="font-semibold text-electric hover:underline">My Universe</Link>{' '}
                  and your library appears here as a shape against the whole medium.
                </p>
              )}
            </section>
          )}

          {tour && (
            <section className="rounded-2xl border border-violet-300/40 bg-panel/60 p-4" aria-label="Journey through your library">
              <div className="flex items-baseline justify-between">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-violet-200">Your journey</p>
                <span className="font-mono text-[11px] text-muted">{tourStop + 1}/{tour.order.length}</span>
              </div>
              {tour.order.length < 2 ? (
                <p className="mt-1 text-xs text-muted">Mark at least three titles in My Universe and the sky is walkable.</p>
              ) : (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {tour.used.toLocaleString()} stops{tour.total > tour.used ? ` (sampled from ${tour.total.toLocaleString()})` : ''} ·{' '}
                    average hop {Math.max(1, Math.round((tour.length / Math.max(tour.order.length - 1, 1) / ((sky?.size || 1000) * 1.414)) * 100))}% of the map ·{' '}
                    <span className="text-muted">{Math.round((1 - tour.length / Math.max(tour.greedyLength, 1)) * 100)}% shorter than a greedy path</span>
                  </p>
                  {(() => {
                    const now = dataStore.byId.get(tour.order[Math.min(tourStop, tour.order.length - 1)]);
                    return now ? (
                      <p className="mt-1 truncate text-[11px] text-violet-200">
                        Now visiting: <span className="font-semibold text-mist">{now.title}</span>
                      </p>
                    ) : null;
                  })()}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!tourPlaying && tourDist.current >= tour.length) { tourDist.current = 0; setTourStop(0); }
                        setTourPlaying((v) => !v);
                      }}
                      className="flex items-center gap-1.5 rounded-xl bg-violet-300/15 px-3 py-2 text-[11px] font-bold text-violet-100 ring-1 ring-violet-300/40 transition hover:bg-violet-300/25"
                    >
                      {tourPlaying ? <Pause className="h-3 w-3" aria-hidden /> : <Play className="h-3 w-3" aria-hidden />}
                      {tourPlaying ? 'Pause the walk' : 'Walk it'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        // name it after where the library lives, not after its size
                        const entry: PersonalConstellation = {
                          id: `c${Date.now()}`,
                          name: taste?.dominant?.label ? `The ${taste.dominant.label} Circuit` : `A ${tour.order.length}-stop circuit`,
                          stars: tour.order,
                          created: new Date().toISOString(),
                        };
                        const next = [...personal, entry];
                        setPersonal(next);
                        savePersonal(next);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="rounded-xl border border-line px-3 py-2 text-[11px] font-bold text-muted transition hover:text-mist"
                    >
                      {copied ? 'Saved' : 'Save circuit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setTour(null); setTourPlaying(false); tourDist.current = 0; setTourStop(0); requestDraw(); }}
                      className="flex items-center gap-1 rounded-xl px-2 py-2 text-[11px] font-semibold text-muted transition hover:text-mist"
                    >
                      <X className="h-3 w-3" aria-hidden /> Clear
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {compareMode && (
            <section className="rounded-2xl border border-amber-300/40 bg-panel/60 p-4" aria-label="Compare selection">
              <div className="flex items-baseline justify-between">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200">Comparing</p>
                <span className="font-mono text-[11px] text-muted">{compareIds.length}/8</span>
              </div>
              {compareIds.length === 0 && (
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Click two or more stars — anything from two to eight — and this panel names what they share, weighted by how rare it is in the catalogue.
                </p>
              )}
              {compareStars.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {compareStars.map((st) => {
                    const a = dataStore.byId.get(st.id);
                    return (
                      <li key={st.id}>
                        <button
                          type="button"
                          onClick={() => setCompareIds((ids) => ids.filter((id) => id !== st.id))}
                          className="flex max-w-[190px] items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 ring-1 ring-white/10 transition hover:ring-amber-300/50"
                          title="Remove from the selection"
                        >
                          <span className="truncate">{a?.title || designation(st, clusters[st.c])}</span>
                          <X className="h-3 w-3 shrink-0 text-muted" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {comparison && (
                <>
                  <p className="mt-3 text-xs font-semibold leading-relaxed text-mist">{comparison.headline}</p>
                  {comparison.shared.length > 0 && (
                    <>
                      <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted">In all {comparison.total}</p>
                      <ul className="mt-1 space-y-1">{comparison.shared.slice(0, 6).map((t) => <TokenRow key={t.key} token={t} total={comparison.total} />)}</ul>
                    </>
                  )}
                  {comparison.nearMiss.length > 0 && (
                    <>
                      <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted">All but one</p>
                      <ul className="mt-1 space-y-1">{comparison.nearMiss.slice(0, 4).map((t) => <TokenRow key={t.key} token={t} total={comparison.total} />)}</ul>
                    </>
                  )}
                  {comparison.rare.length > 0 && (
                    <>
                      <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted">Rare in the catalogue</p>
                      <ul className="mt-1 space-y-1">{comparison.rare.slice(0, 4).map((t) => <TokenRow key={t.key} token={t} total={comparison.total} />)}</ul>
                    </>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (compareIds.length < 2) return;
                        const titles = compareStars.map((st) => dataStore.byId.get(st.id)?.title || designation(st, clusters[st.c]));
                        const entry: PersonalConstellation = {
                          id: `c${Date.now()}`,
                          name: suggestName(comparison, titles),
                          stars: compareIds,
                          created: new Date().toISOString(),
                        };
                        const next = [...personal, entry];
                        setPersonal(next);
                        savePersonal(next);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="rounded-xl bg-amber-300/15 px-3 py-2 text-[11px] font-bold text-amber-100 ring-1 ring-amber-300/40 transition hover:bg-amber-300/25"
                    >
                      {copied ? 'Saved' : `Save as “${suggestName(comparison, compareStars.map((st) => dataStore.byId.get(st.id)?.title || ''))}”`}
                    </button>
                    {soundOn && (
                      <button
                        type="button"
                        onClick={() => audio.chord(voicesFor(compareStars), 0.08)}
                        className="flex items-center gap-1.5 rounded-xl border border-fuchsia-300/40 bg-fuchsia-300/10 px-3 py-2 text-[11px] font-bold text-mist transition hover:bg-fuchsia-300/20"
                      >
                        <Volume2 className="h-3 w-3" aria-hidden /> Hear this group
                      </button>
                    )}
                  </div>
                </>
              )}
              {compareIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-mist"
                >
                  <X className="h-3 w-3" aria-hidden /> Clear selection
                </button>
              )}
            </section>
          )}

          {pathMode && (
            <section className="rounded-2xl border border-emerald-400/40 bg-panel/60 p-4" aria-label="Starpath">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300">Starpath</p>
              {!pathStart && (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-muted">Click any star to set the origin.</p>
                  {journey && (
                    <button
                      type="button"
                      onClick={() => { setPathStart(journey.from); setPathEnd(journey.to); }}
                      className="mt-2 w-full rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-3 py-2 text-left text-[11px] font-semibold text-mist transition hover:bg-emerald-400/20"
                    >
                      Tonight&rsquo;s journey →{' '}
                      <span className="text-emerald-300">
                        {dataStore.byId.get(journey.from.id)?.title || designation(journey.from, clusters[journey.from.c])}
                      </span>{' '}
                      to{' '}
                      <span className="text-emerald-300">
                        {dataStore.byId.get(journey.to.id)?.title || designation(journey.to, clusters[journey.to.c])}
                      </span>
                    </button>
                  )}
                </>
              )}
              {pathStart && !pathEnd && (
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  From <span className="font-semibold text-mist">{dataStore.byId.get(pathStart.id)?.title || designation(pathStart, clusters[pathStart.c])}</span>. Now click the destination.
                </p>
              )}
              {pathStart && pathEnd && (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    <span className="font-bold text-mist">{routeStars.length}</span> hops ·{' '}
                    <span className="font-bold text-mist">{crossings}</span> family crossing{crossings === 1 ? '' : 's'} ·{' '}
                    <span className="font-bold text-mist">{waypoints.length}</span> waypoints ·{' '}
                    {Math.round(routeDistance(routeStars))} sky units
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">
                    Only the turns are listed; the full route is drawn on the map.
                  </p>
                  {routeStars.length === 0 && <p className="mt-1 text-xs text-muted">No route — those stars are in disconnected pockets. Try another pair.</p>}
                  <ol className="mt-2 max-h-52 space-y-1 overflow-y-auto pr-1">
                    {waypoints.slice(0, 24).map((st, i) => {
                      const a = dataStore.byId.get(st.id);
                      return (
                        <li key={`${st.id}-${i}`} className="flex items-center gap-2 text-[11px]">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: clusters[st.c]?.color }} aria-hidden />
                          <span className="w-4 shrink-0 text-right font-mono text-muted">{i + 1}</span>
                          {a ? (
                            <Link to={`/anime/${a.slug}`} className="truncate text-slate-300 hover:text-electric">{a.title}</Link>
                          ) : (
                            <span className="truncate text-muted">{designation(st, clusters[st.c])}</span>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </>
              )}
              {soundOn && waypoints.length > 1 && (
                <button
                  type="button"
                  onClick={() => audio.sequence(voicesFor(waypoints), 420)}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-fuchsia-300/40 bg-fuchsia-300/10 px-3 py-2 text-[11px] font-bold text-mist transition hover:bg-fuchsia-300/20"
                >
                  <Volume2 className="h-3 w-3" aria-hidden /> Hear the route
                </button>
              )}
              <button
                type="button"
                onClick={() => { setPathStart(null); setPathEnd(null); setPathMode(false); }}
                className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-mist"
              >
                <X className="h-3 w-3" aria-hidden /> Clear starpath
              </button>
            </section>
          )}

          <section className="rounded-2xl border border-line bg-panel/50 p-4" aria-label="Constellations">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Discovered constellations</p>
            <ul className="mt-2 space-y-1">
              {clusters.slice().sort((a, b) => b.count - a.count).map((c) => (
                <li key={c.i}>
                  {(() => {
                    const href = c.filter
                      ? c.filter.kind === 'genre'
                        ? `/library?genre=${encodeURIComponent(c.filter.value)}`
                        : `/library?themes=${encodeURIComponent(c.filter.value)}`
                      : '/library';
                    return (
                      <Link
                        to={href}
                        className="group flex items-center justify-between gap-2 rounded-lg px-1 py-1 text-xs transition hover:bg-white/5"
                        title={c.filter ? `Open the ${c.label} family in the Library` : undefined}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color, boxShadow: `0 0 8px ${c.color}` }} />
                          <span className="truncate text-slate-300 group-hover:text-electric">{c.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-muted">{c.count}</span>
                      </Link>
                    );
                  })()}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">Each family is named by the signal that separates it from the rest of the catalogue. Click one to open it in the Library.</p>
          </section>

          {personal.length > 0 && (
            <section className="rounded-2xl border border-brand/40 bg-panel/50 p-4" aria-label="Your constellations">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand">Your constellations</p>
              <ul className="mt-2 space-y-1.5">
                {personal.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-slate-200">{c.name} <span className="text-muted">· {c.stars.length}</span></span>
                    <button type="button" onClick={() => removeConstellation(c.id)} aria-label={`Delete ${c.name}`} className="rounded p-1 text-muted hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] text-muted">Saved in this browser only.</p>
            </section>
          )}

          <p className="px-1 text-[11px] leading-relaxed text-muted">
            {ready ? 'Star positions are rebuilt every sync from the live catalogue.' : 'Loading catalogue…'} Prefer a list? <Link to="/library" className="font-semibold text-electric hover:underline">Browse the library</Link>.
          </p>
          <span className="hidden" data-version={dataVersion} />
        </aside>
      </div>
    </div>
  );
}
