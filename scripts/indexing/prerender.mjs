#!/usr/bin/env node
/**
 * Post-build prerendering for GitHub Pages:
 *  1. Copies dist/index.html to dist/404.html (SPA deep-link fallback).
 *  2. Emits a metadata-rich HTML shell per anime at /anime/<slug>/index.html
 *     (unique <title>, description, Open Graph, canonical, JSON-LD) so shared
 *     links and search engines get meaningful previews even though rendering
 *     is client-side. The React app boots normally from the same shell.
 *  3. Generates dist/sitemap.xml when ANIVERSE_SITE_URL is configured.
 *
 * Run AFTER `npm run build`:  npm run prerender
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const DATA = path.join(DIST, 'data');
const SITE = (process.env.ANIVERSE_SITE_URL || '').replace(/\/+$/, '');

const escAttr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escText = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function animeShell(template, anime) {
  const title = `${anime.title} — ANIVERSE`;
  const description = (anime.shortOverview || 'Explore this anime on ANIVERSE.').slice(0, 300);
  const url = SITE ? `${SITE}/anime/${anime.slug}` : `/anime/${anime.slug}`;
  const image = anime.banner || anime.cover || '';
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TVSeries',
    name: anime.title,
    alternateName: [anime.titles?.romaji, anime.titles?.native].filter(Boolean),
    description: anime.description?.slice(0, 500) || description,
    image: image || undefined,
    datePublished: anime.startDate || anime.year ? String(anime.year || '') : undefined,
    genre: anime.genres || [],
    numberOfEpisodes: anime.episodes || undefined,
    url,
  }).replace(/</g, '\\u003c');

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escText(title)}</title>`);
  html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${escAttr(description)}" />`);
  html = html.replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${escAttr(title)}" />`);
  html = html.replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${escAttr(description)}" />`);
  html = html.replace(/<meta property="og:type"[^>]*>/, `<meta property="og:type" content="video.tv_series" />`);
  const headExtras = [
    `<meta property="og:url" content="${escAttr(url)}" />`,
    image ? `<meta property="og:image" content="${escAttr(image)}" />` : '',
    `<link rel="canonical" href="${escAttr(url)}" />`,
    `<script type="application/ld+json">${jsonLd}</script>`,
  ].filter(Boolean).join('\n    ');
  html = html.replace('</head>', `    ${headExtras}\n  </head>`);
  return html;
}

async function main() {
  const templatePath = path.join(DIST, 'index.html');
  let template;
  try {
    template = await fs.readFile(templatePath, 'utf8');
  } catch {
    console.error('[prerender] dist/index.html not found — run `npm run build` first.');
    process.exit(1);
  }

  // 1) SPA fallback for GitHub Pages deep links / refreshes.
  await fs.writeFile(path.join(DIST, '404.html'), template);

  // 2) Per-anime shells.
  let catalog = [];
  try {
    catalog = JSON.parse(await fs.readFile(path.join(DATA, 'catalog.json'), 'utf8'));
  } catch {
    console.warn('[prerender] dist/data/catalog.json missing — emitting fallback only.');
  }
  const publicAnime = catalog.filter((a) => !a.isAdult && a.slug);
  let written = 0;
  const BATCH = 250;
  for (let i = 0; i < publicAnime.length; i += BATCH) {
    const batch = publicAnime.slice(i, i + BATCH);
    await Promise.all(batch.map(async (anime) => {
      const dir = path.join(DIST, 'anime', anime.slug);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'index.html'), animeShell(template, anime));
      written++;
    }));
  }
  console.log(`[prerender] Wrote ${written} anime shells + 404 fallback.`);

  // 3) Franchise/studio/season shells (metadata only, same mount point).
  const extra = async (sections) => {
    let count = 0;
    try {
      const items = JSON.parse(await fs.readFile(path.join(DATA, sections.file), 'utf8'));
      for (const item of items) {
        const seg = sections.segment(item);
        if (!seg) continue;
        const dir = path.join(DIST, sections.dir, seg);
        await fs.mkdir(dir, { recursive: true });
        let html = template.replace(/<title>[\s\S]*?<\/title>/, `<title>${escText(sections.title(item))} — ANIVERSE</title>`);
        html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${escAttr(sections.description(item))}" />`);
        await fs.writeFile(path.join(dir, 'index.html'), html);
        count++;
      }
    } catch { /* optional */ }
    return count;
  };
  const franchises = await extra({
    file: 'franchises.json', dir: 'franchise',
    segment: (f) => f.id, title: (f) => `${f.name} Franchise & Watch Order`,
    description: (f) => `${f.name}: ${f.entryCount} anime entries with release-order, chronological and recommended watch orders on ANIVERSE.`,
  });
  const studios = await extra({
    file: 'studios.json', dir: 'studio',
    segment: (s) => s.slug, title: (s) => `${s.name} — Studio Archive`,
    description: (s) => `${s.name}: ${s.animeIds?.length || 0} indexed productions on ANIVERSE.`,
  });
  const seasons = await extra({
    file: 'seasons.json', dir: 'season',
    segment: (s) => s.key, title: (s) => `${s.season} ${s.year} Anime`,
    description: (s) => `Every ${s.season} ${s.year} anime in the ANIVERSE index: artwork, studios, genres and ratings.`,
  });
  console.log(`[prerender] Franchise shells: ${franchises}, studio shells: ${studios}, season shells: ${seasons}.`);

  // 3b) The Sky gets its own shell so a shared link previews properly.
  try {
    const dir = path.join(DIST, 'sky');
    await fs.mkdir(dir, { recursive: true });
    const description = 'Every anime as a star: positions computed from each title\'s genres, themes, studio and era, with constellations discovered from the catalogue. Draw and share your own.';
    let html = template.replace(/<title>[\s\S]*?<\/title>/, '<title>The Sky — Every Anime Is a Star | ANIVERSE</title>');
    html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${escAttr(description)}" />`);
    html = html.replace(/<meta property="og:title"[^>]*>/, '<meta property="og:title" content="The Sky — Every Anime Is a Star" />');
    html = html.replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${escAttr(description)}" />`);
    await fs.writeFile(path.join(dir, 'index.html'), html);
    console.log('[prerender] Wrote /sky shell.');
  } catch (err) {
    console.warn('[prerender] /sky shell failed:', err.message);
  }

  // 4) Sitemap (absolute URLs require ANIVERSE_SITE_URL).
  if (SITE) {
    const urls = ['', 'library', 'upcoming', 'seasons', 'franchises', 'studios', 'characters', 'discovery', 'compare', 'my-universe', 'sky', 'data-status', 'about', 'knowledge'];
    for (const a of publicAnime) urls.push(`anime/${a.slug}`);
    try {
      const fr = JSON.parse(await fs.readFile(path.join(DATA, 'franchises.json'), 'utf8'));
      for (const f of fr) urls.push(`franchise/${f.id}`);
      const st = JSON.parse(await fs.readFile(path.join(DATA, 'studios.json'), 'utf8'));
      for (const s of st) if (s.slug) urls.push(`studio/${s.slug}`);
      const se = JSON.parse(await fs.readFile(path.join(DATA, 'seasons.json'), 'utf8'));
      for (const s of se) urls.push(`season/${s.key}`);
    } catch { /* optional */ }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}/${u}</loc></url>`).join('\n')}\n</urlset>\n`;
    await fs.writeFile(path.join(DIST, 'sitemap.xml'), xml);
    console.log(`[prerender] Wrote sitemap.xml (${urls.length} URLs) for ${SITE}.`);
  } else {
    console.warn('[prerender] ANIVERSE_SITE_URL not set — skipping sitemap.xml (set it in CI; see README).');
  }
}

main().catch((err) => { console.error('[prerender] FATAL:', err); process.exit(1); });
