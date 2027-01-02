import type { SkyCluster, SkyData, SkyStar } from '../types/aniverse';

/** Wire format: stars travel as tuples to keep sky.json near 490 KB. */
interface SkyWire {
  generated: string;
  count: number;
  size: number;
  clusters: SkyCluster[];
  stars: number[][];
}

export function decodeSky(wire: SkyWire): SkyData {
  const stars: SkyStar[] = wire.stars.map((row) => ({
    id: row[0],
    x: row[1],
    y: row[2],
    r: row[3],
    b: row[4],
    c: row[5],
    rank: row[6],
    year: row[7] || 0,
  }));
  return { generated: wire.generated, count: wire.count, size: wire.size, clusters: wire.clusters, stars };
}

let cached: Promise<SkyData | null> | null = null;

/**
 * Loads the star map once per session. Several surfaces use it — the /sky page
 * and the neighbourhood card on every anime page — so the promise is shared
 * rather than re-fetched per component.
 */
export function loadSky(): Promise<SkyData | null> {
  if (!cached) {
    const base = `${import.meta.env.BASE_URL || '/'}data/`;
    cached = fetch(`${base}sky.json`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<SkyWire>;
      })
      .then((wire) => decodeSky(wire))
      .catch((err) => {
        console.warn('[ANIVERSE] sky.json unavailable:', err);
        return null;
      });
  }
  return cached;
}

/** Exact taste neighbours, aligned by index with `sky.stars`. Loaded on demand. */
export interface SkyLinks {
  k: number;
  links: number[][];
}

let cachedLinks: Promise<SkyLinks | null> | null = null;

export function loadSkyLinks(): Promise<SkyLinks | null> {
  if (!cachedLinks) {
    const base = `${import.meta.env.BASE_URL || '/'}data/`;
    cachedLinks = fetch(`${base}sky-links.json`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<SkyLinks>;
      })
      .catch((err) => {
        console.warn('[ANIVERSE] sky-links.json unavailable:', err);
        return null;
      });
  }
  return cachedLinks;
}
