import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Telescope } from 'lucide-react';
import { loadSky, loadSkyLinks } from '../utils/sky';
import { dataStore } from '../services/dataService';
import type { SkyData } from '../types/aniverse';
import type { SkyLinks } from '../utils/sky';

/**
 * A small map of where one title sits in the sky, shown on every anime page.
 * Draws a dust sample of the whole catalogue for context, then the 160 nearest
 * neighbours by sky distance — so the card answers "what lives next to this?"
 * without a chart of its own.
 */
export function SkyNeighbours({ animeId }: { animeId: number }) {
  const [sky, setSky] = useState<SkyData | null>(null);
  const [tasteNear, setTasteNear] = useState<number[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadSky().then((data) => { if (!cancelled) setSky(data); });
    return () => { cancelled = true; };
  }, []);

  // Exact taste neighbours (cosine over the full DNA vector), computed at build
  // time. Screen proximity is only approximate, so this is the honest list.
  useEffect(() => {
    let cancelled = false;
    // dataStore is a plain Map (not reactive), so make sure the catalogue is in
    // place before the id list lands and titles have to resolve.
    Promise.all([loadSky(), loadSkyLinks(), dataStore.loadCore()]).then(([data, links]: [SkyData | null, SkyLinks | null, void]) => {
      if (cancelled || !data || !links) return;
      const idx = data.stars.findIndex((s) => s.id === animeId);
      if (idx < 0) return;
      const rows = links.links[idx] || [];
      setTasteNear(rows.map((j) => data.stars[j]?.id).filter((id): id is number => typeof id === 'number'));
    });
    return () => { cancelled = true; };
  }, [animeId]);

  const focus = useMemo(() => sky?.stars.find((s) => s.id === animeId) || null, [sky, animeId]);

  const neighbours = useMemo(() => {
    if (!sky || !focus) return [];
    return sky.stars
      .filter((s) => s.id !== focus.id)
      .map((s) => ({ s, d: (s.x - focus.x) ** 2 + (s.y - focus.y) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 160)
      .map((o) => o.s);
  }, [sky, focus]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !focus || !sky) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const points = [focus, ...neighbours];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = 14;
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const ox = (w - spanX * scale) / 2 - minX * scale;
    const oy = (h - spanY * scale) / 2 - minY * scale;
    const place = (p: { x: number; y: number }) => ({ x: p.x * scale + ox, y: p.y * scale + oy });

    // distant catalogue as dust, sampled so the card stays cheap
    ctx.globalAlpha = 0.16;
    for (let i = 0; i < sky.stars.length; i += 7) {
      const s = sky.stars[i];
      const p = place(s);
      if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
      const cluster = sky.clusters[s.c];
      ctx.fillStyle = cluster?.color || '#94a3b8';
      ctx.fillRect(p.x, p.y, 1, 1);
    }
    ctx.globalAlpha = 1;

    // neighbourhood, coloured by family
    ctx.globalCompositeOperation = 'lighter';
    for (const s of neighbours) {
      const p = place(s);
      const cluster = sky.clusters[s.c];
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.1 + s.r * 0.9, 0, Math.PI * 2);
      ctx.fillStyle = cluster?.color || '#94a3b8';
      ctx.globalAlpha = 0.35 + s.b * 0.5;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // threads to the six nearest
    ctx.strokeStyle = 'rgba(226,240,255,0.16)';
    ctx.lineWidth = 1;
    for (const s of neighbours.slice(0, 6)) {
      const a = place(focus);
      const b = place(s);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // the title itself
    const centre = place(focus);
    const colour = sky.clusters[focus.c]?.color || '#38bdf8';
    const glow = ctx.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, 16);
    glow.addColorStop(0, '#ffffff');
    glow.addColorStop(0.35, colour);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }, [focus, neighbours, sky]);

  if (!sky || !focus) return null;

  const cluster = sky.clusters[focus.c];

  return (
    <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Location in the sky">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-wider text-muted">In the sky</p>
        <p className="text-[11px] font-semibold" style={{ color: cluster?.color }}>{cluster?.label}</p>
      </div>
      <canvas ref={canvasRef} className="mt-3 h-[150px] w-full rounded-2xl bg-[#05060c]" aria-hidden />
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Placed against {sky.count.toLocaleString()} titles by metadata DNA — this is the corner of the map it occupies.
      </p>
      {tasteNear.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Nearest in taste</p>
          <ul className="mt-1.5 space-y-1">
            {tasteNear.slice(0, 5).map((id) => {
              const a = dataStore.byId.get(id);
              return a ? (
                <li key={id} className="truncate text-[11px]">
                  <Link to={`/anime/${a.slug}`} className="text-slate-300 transition hover:text-electric">{a.title}</Link>
                </li>
              ) : null;
            })}
          </ul>
        </div>
      )}
      <Link
        to={`/sky?star=${animeId}`}
        className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-bold text-muted transition hover:border-electric/60 hover:text-mist"
      >
        <Telescope className="h-3.5 w-3.5" aria-hidden /> Open in the sky
      </Link>
    </section>
  );
}
