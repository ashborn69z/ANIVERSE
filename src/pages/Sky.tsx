import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Link2, Move, Plus, RotateCcw, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { dataStore } from '../services/dataService';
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

const designation = (star: SkyStar, cluster?: SkyCluster) => {
  const abbr = cluster?.abbr || 'SKY';
  const greek = ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ'][Math.min(star.rank - 1, 9)];
  return `${abbr}-${String(star.rank).padStart(3, '0')}${star.rank <= 10 ? ` ${greek}` : ''}`;
};

export function Sky() {
  const { ready, dataVersion } = useApp();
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
  const [copied, setCopied] = useState(false);

  const view = useRef({ scale: 1, tx: 0, ty: 0, fitted: false });
  const drag = useRef({ active: false, moved: false, x: 0, y: 0 });
  const pointer = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  const personalRef = useRef<PersonalConstellation[]>([]);
  const overlayRef = useRef<PersonalConstellation | null>(null);

  personalRef.current = personal;

  // --- load the map
  useEffect(() => {
    let cancelled = false;
    const base = `${import.meta.env.BASE_URL || '/'}data/`;
    fetch(`${base}sky.json`, { credentials: 'same-origin' })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((wire: { generated: string; count: number; size: number; clusters: SkyCluster[]; stars: number[][] }) => {
        // Stars travel as [id, x, y, r, b, c, rank] tuples to keep the payload
        // small (~490 KB for 8.7k stars); expand to objects for the renderer.
        const stars: SkyStar[] = wire.stars.map((row) => ({
          id: row[0], x: row[1], y: row[2], r: row[3], b: row[4], c: row[5], rank: row[6],
        }));
        if (!cancelled) setSky({ ...wire, stars });
      })
      .catch(() => { if (!cancelled) setLoadError(true); });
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
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      for (const c of sky.clusters) {
        const p = toScreen(c.cx, c.cy);
        if (p.x < -60 || p.y < -20 || p.x > w + 60 || p.y > h + 20) continue;
        ctx.fillStyle = `${c.color}cc`;
        ctx.globalAlpha = 0.75;
        ctx.fillText(c.label.toUpperCase().split('').join('\u200a'), p.x, p.y);
        ctx.globalAlpha = 1;
      }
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
    for (const s of sky.stars) {
      const p = toScreen(s.x, s.y);
      if (p.x < -margin || p.y < -margin || p.x > w + margin || p.y > h + margin) continue;
      const sprite = sprites.get(s.c);
      if (!sprite) continue;
      const size = Math.max(3, s.r * 2.9 * Math.max(v.scale, 0.28));
      ctx.globalAlpha = 0.34 + s.b * 0.62;
      ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // rings: hovered, selected, tonight
    const ring = (s: SkyStar, stroke: string, radius: number) => {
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
  }, [sky, clusters, sprites, toScreen, showLabels, personal, draft, hovered, selected, tonight, starById, fit]);

  const requestDraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      draw();
    });
  }, [draw]);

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
      setSelected(hit);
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
  }, [drawMode, hovered, nearest, requestDraw, selected, zoomAt]);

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
            neighbours in the sky are neighbours in taste. Constellations were discovered from the catalogue,
            not drawn by hand. Drag to travel, scroll to zoom, click a star to open it, or draw your own.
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
              onClick={() => setShowLabels((v) => !v)}
              aria-pressed={showLabels}
              className="rounded-xl border border-line bg-midnight/85 px-3 py-2 text-xs font-bold text-muted backdrop-blur transition hover:text-mist"
            >
              {showLabels ? 'Hide names' : 'Show names'}
            </button>
          </div>

          <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-xl border border-line bg-midnight/85 px-3 py-2 text-[11px] font-semibold text-muted backdrop-blur">
            <Move className="h-3 w-3" aria-hidden /> drag · scroll · click
          </div>
        </div>

        <aside className="space-y-3">
          {tonight && sky && (
            <section className="rounded-2xl border border-line bg-panel/50 p-4" aria-label="Tonight's constellation">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Tonight&rsquo;s sky</p>
              <p className="font-display mt-1 text-lg font-black" style={{ color: tonight.cluster.color }}>{tonight.cluster.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                The {tonight.stars.length} brightest stars of this arm are ringed for {new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}. Same sky for everyone, everywhere — it turns at midnight UTC.
              </p>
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

          <section className="rounded-2xl border border-line bg-panel/50 p-4" aria-label="Constellations">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Discovered constellations</p>
            <ul className="mt-2 space-y-1">
              {clusters.slice().sort((a, b) => b.count - a.count).map((c) => (
                <li key={c.i} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color, boxShadow: `0 0 8px ${c.color}` }} />
                    <span className="truncate text-slate-300">{c.label}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">{c.count}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">Each family is named by the signal that separates it from the rest of the catalogue.</p>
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
