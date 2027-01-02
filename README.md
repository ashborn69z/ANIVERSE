# ANIVERSE — Every Story. Every World. Every Anime.

ANIVERSE is a living anime encyclopedia, discovery engine and release archive.
It indexes anime metadata from the public **AniList GraphQL API**, normalizes it
into a provenance-tracked static dataset, and renders a cinematic, mobile-first
React application on **GitHub Pages** — with scheduled GitHub Actions keeping the
catalogue (including upcoming announcements) refreshed automatically.

> ANIVERSE is an informational encyclopedia. It does not host or stream
> copyrighted anime, and it hotlinks artwork from the source CDN for
> identification only. See [About & Attribution](https://example.invalid/about)
> in-app or `Legal & copyright` below.

## Quick start

```bash
npm ci            # install dependencies
npm run sync      # fetch + normalize + enrich + index the dataset into public/data/
npm run validate  # data-quality report (duplicates, dates, URLs, ranges)
npm test          # unit tests for the sync/index/validation pipeline
npm run dev       # http://localhost:5173 (binds 0.0.0.0)
npm run build     # production build (type-check + Vite)
npm run prerender # SEO shells + sitemap + 404 fallback (after build)
```

`npm run sync` needs no API key or secrets. It honourours AniList's published
rate limits (request pacing + exponential backoff on HTTP 429/5xx) and writes
the dataset atomically — if a sync fails, the previous snapshot stays live.

## What's inside

| Area | Implementation |
| --- | --- |
| **Homepage** | Rotating cinematic hero (pauseable), stats band, and carousels: Airing, Upcoming, Trending, Popular, Highest Rated, Hidden Masterpieces, Classics, Movies, Recently Completed/Announced/Added, Latest Sequels, Upcoming Adaptations, Recommended For You, Random Discovery, plus Explore by Genre / Studio / Decade. |
| **Library** (`/library`) | Full-text search (Fuse.js over English/Romaji/Japanese/synonyms, studios, genres) + combinable filters: genres (AND), themes, demographic, format, status, source, decade, studio, year range, minimum rating; 10 sort modes; URL-driven state (`?genre=Action&status=Airing&sort=rating`). |
| **Anime pages** (`/anime/:slug`) | Banner + poster, all title variants, spoiler-safe short overview, full synopsis, production facts, trailer (official YouTube embed, click-to-play), characters/voice actors & key staff, episode progress grid, relations grouped by type, metadata-based "Similar Anime" with reasons, provenance/references, last-checked timestamps. |
| **Franchises** (`/franchise/:id`) | Derived **only** from official media relations. Release-order, chronological (prequel/sequel DAG) and recommended (core spine first) watch orders, with an explanation when they differ, a relationship map, and personal completion tracking. |
| **Upcoming** (`/upcoming`, `/upcoming/:year`) | Category filters (TV, Movies, Sequels, Adaptations, OVA/ONA), release-certainty labels (Officially Confirmed → Release Date Unknown / Delayed / Cancelled), live countdowns **only** for day-confirmed dates, and an interactive release-calendar month view. Speculation is never presented as a confirmed date. |
| **Seasons** (`/season/fall-2026`) | Every broadcast season in the index with line-ups, search and sorting. |
| **Studios** (`/studio/ufotable`) | Studio/publication-company archives: descriptions, production timelines, counts, averages — all computed from indexed records. |
| **Characters** (`/characters`) | Cast encyclopedia aggregated from enriched detail records (role, artwork, Japanese VAs, appearances). Content is shown exactly as catalogued — nothing invented. |
| **Discovery** (`/discovery`) | Anime Roulette, Mystery Box (genre/episodes/rating preferences), Hidden Gem Detector, Random pick, and a knowledge quiz generated from real catalogue facts. |
| **My Universe** (`/my-universe`) | Local watchlist (Plan/Watching/Completed/On Hold/Dropped), personal 0–10 ratings, episode progress, notes, custom collections, franchise completion, personal statistics, JSON/CSV export & JSON import. Stored only in `localStorage`. |
| **Comparison Lab** (`/compare`) | Side-by-side comparison of up to 4 titles with shared-genre/theme analysis. Popularity is labelled as engagement, never quality. |
| **Data Status** (`/data-status`) | Last sync time, record counts, page errors/retries, coverage rates (artwork/scores), decade & taxonomy explorers, and the pipeline description. |
| **Knowledge Hub** (`/knowledge`) | Original articles: anime history, formats, demographics vs ratings, watch-order theory, adaptations, studios, terminology — with decade coverage charts from live data. |

### Theming & accessibility

Dark (default), AMOLED-black and light themes; six user accent colours;
reduced-motion support (plus `prefers-reduced-motion`); keyboard navigation,
visible focus rings, ARIA labels, skip link, labelled progress bars; lazy-loaded
artwork with a branded placeholder (never a broken-image icon).

## Data pipeline

```
AniList GraphQL (219 paged queries across popularity / score / trending /
status / format / year slices, 1960–2028)
  → normalize (titles, dates+precision, genres, themes, demography, studios,
    relations, artwork URLs, certainty derivation, provenance)
  → deduplicate by AniList ID, collision-free slugs (popularity wins)
  → enrich top ~360 titles (characters, Japanese VAs, staff, recommendations)
  → studio metadata for the ~90 most prolific credited companies
  → indexes: search-index, franchises, studios, seasons, editorial, meta/stats
  → validate (hard-fail on duplicates/bad URLs/bad scores/orphans)
  → atomic publish to public/data/ (staging dir swapped in only on success)
```

Generated files in `public/data/`: `catalog.json`, `search-index.json`,
`meta.json` (stats + taxonomy + attribution), `franchises.json`,
`studios.json`, `seasons.json`, `editorial.json`, `sync.json`, and
`details/<anilistId>.json` per enriched title. These are committed to the repo;
the site itself is fully static.

Honest limitations (by design — ANIVERSE does not invent data):

- **Episode titles** are not published by the public API, so the episode guide
  shows the verified count/duration, next-episode schedule when available, and
  the visitor's own progress.
- **Characters/staff** are enriched for a priority subset each sync (popularity,
  favourites, score, upcoming boost) — the Characters page states its coverage.
- **Chronological order** is reconstructed from recorded prequel/sequel
  relations only; unknown gaps fall back to release order and are labelled.
- **Synopses** come from the source record; ANIVERSE's own short overviews are
  assembled strictly from verified metadata fields and avoid spoilers.

## The Sky

`/sky` renders the whole catalogue as a navigable night sky. Star positions are not
hand-placed: every title becomes a weighted vector of genres, themes, studio, era,
format and source material, and `npm run sky` projects that matrix onto its two
strongest axes with a power-iteration PCA. Neighbours in the sky are therefore
neighbours in *taste*. Constellations are discovered by k-means over the same
vectors and named by the signal that distinguishes each family from the rest of
the catalogue, so they change as the archive grows.

![The Sky](documentation/sky-preview.png)

Interactions: drag to travel, scroll or `+`/`-` to zoom, arrow keys to pan, click a
star for its card, `Enter` to open it. **Draw constellation** chains stars into
your own constellation — saved locally and shareable by URL (`?sky=id,id,id`).
Tonight's arm is picked deterministically from the date, so every visitor sees the
same sky until midnight UTC.

### Your taste, drawn against the medium

Switch on **My taste** and every title you have marked in My Universe is plotted
against the whole catalogue: the outline of your library is drawn as territory, a
centroid marks **you**, and the panel reads back your signature — how many titles,
which constellation owns you (and your second home), whether your taste is *tightly
focused* or *eclectic to the point of chaos*, and the single title sitting closest
to your centre of mass.

### Starpath

Switch on **Starpath**, click an origin, then a destination. The page builds a
k-nearest-neighbour graph (spatial hash, k=14, ~52k edges) and runs Dijkstra with a
**semantic toll**: edges that leave a constellation cost 3× more, so the route
travels *through* families instead of teleporting across the map. The map draws
every hop; the itinerary shows only the waypoints where the journey turns
(Douglas–Peucker), plus a count of family crossings. Typical compute: **3–7 ms**.

Output contract: `public/data/sky.json`
`{ generated, count, size, clusters[], stars[[id,x,y,radius,brightness,cluster,rank]] }`
— compact tuples, ~490 KB for 8.7k stars. Regenerated by both workflows before every
build, so the sky never drifts from the data.

### Neighbours in taste, and back out into the site

Screen proximity is only an approximation of similarity, so the sky also ships
`sky-links.json`: an exact cosine k-NN (k = 8) over the full metadata vectors,
with a cap of two entries per franchise so a series cannot fill its own card.
Every anime page now carries a small map of its corner of the catalogue plus a
"Nearest in taste" list drawn from that index.

Constellations are also navigation: each one links to the Library filter it was
named after, so the sky is a doorway into the list view rather than a cul-de-sac.
The starpath panel offers a **Tonight's journey** — a deterministic pair of stars
from two symbols of the map, changing at midnight UTC.

### Walk your library

**Walk my library** orders everything you have marked into one route and plays it
back. Ordering a set of points so the path never doubles back is the travelling
salesman problem, which is NP-hard, so it does what a cartographer would: greedy
nearest-neighbour construction, then **2-opt** until no pair of edges can be
uncrossed for a shorter route — typically 20% shorter than greedy alone.

Two touches make it a journey rather than a loop: one of the closed tour's edges
is cut, so the route has a real beginning and end, and the cut is chosen so the
walk **starts near the library's centre of mass** — it opens at home, not at the
far edge. Libraries above 350 titles are sampled evenly, and the panel says so.

A walker then travels the route in about 24 seconds, naming each stop as it
arrives and plucking a note for it when Sound is on. The circuit can be saved as
a constellation under the name of your dominant family (*The Military Circuit*).

### Compare: what do these have in common?

**Compare** turns the map into a question. Click two to eight stars and the panel
names the signals they share — weighted by rarity, so the answer is *Steampunk ·
Military · Super Power* for Attack on Titan and Fullmetal Alchemist: Brotherhood,
not *TV · Manga*, which half the catalogue also is.

Three reads, each ranked by lift (share inside the selection over share of the
whole catalogue): **in all N**, **all but one** (a near miss is often the real
story), and **rare in the catalogue**. A label that arrives as both a genre and a
theme is named once. The selection can be saved as a constellation under a
suggested name (*The Steampunk Pair*), shared by permalink, or heard as a chord.

Base rates cost ~75 ms over 8,696 titles, so they are memoised until the dataset
changes and only computed when Compare is first opened.

### The sky plays

**Sound** turns the map into an instrument. The mapping is chosen so any
combination of stars is consonant: each of the sixteen families is a degree of
the pentatonic scale spread over four octaves (no semitone or tritone pairs
anywhere in the set), horizontal position becomes stereo pan, brightness becomes
loudness and decay, and the very brightest stars sound an octave up.

- clicking a star plucks it
- **Hear tonight's arc** walks the nine ringed stars as a rising pentatonic figure,
  so a single-family run still reads as a phrase
- **Hear the route** plays the starpath's waypoints in order — you hear the family
  crossings as changes of harmony
- **Hear your taste** strikes your whole library as one chord

The engine is a lazy `AudioContext` created on the first toggle (autoplay policy),
with a procedurally generated convolution tail instead of an audio asset, and it
suspends when the tab is hidden. It is written so that importing the module never
touches Web Audio, which keeps prerendering safe.

### Time machine

The catalogue carries its own history — 16 titles by 1963, 7,901 by 2026 — so the
map can replay it. **Timeline** adds a scrubber and a play button: stars that have
not been released yet are drawn as dust, every star flares for two years after it
appears, and the readout names the year, how many titles it released, which family
led it and the running total.

Playback is clamped to 64 ms per frame, so returning to a backgrounded tab does
not teleport the replay to 2033.

**Save image** exports the current view — a drawn constellation, your taste
territory, or a routed starpath — as a 1600 px PNG with a dated footer, so the
map can leave the browser without losing its labels.

## Deployment (GitHub Pages)

Two workflows are included in `.github/workflows/`:

- **`deploy.yml`** — on every push to `main`: test → validate committed dataset
  → build → prerender → deploy to GitHub Pages.
- **`sync-data.yml`** — every 12 hours (`cron: '0 */12 * * *'`) and on manual
  dispatch: run the sync, validate, commit `public/data/` if it changed, then
  rebuild + redeploy. A failed validation stops the run before any commit.

### Publishing steps

1. Create/select the target GitHub repository (ask the repo owner if unsure —
   never overwrite an unrelated existing project).
2. Push this project to the default branch (`main`).
3. In **Settings → Pages**, set the source to **GitHub Actions**.
4. Push to `main` (or run the workflow manually) and open the Pages URL printed
   in the workflow summary / repository **Environments → github-pages**.

Base-path handling is automatic: project sites (`owner.github.io/<repo>/`) get
`VITE_BASE_PATH=/<repo>/`; `<user>.github.io` root sites get `/`. For a custom
domain, set `VITE_BASE_PATH=/` and `ANIVERSE_SITE_URL=https://your-domain` in
the workflow env (see `deploy.yml`).

### Scheduled-sync caveats

- GitHub disables schedule triggers on forks and in public repos with no
  activity for 60 days — keep the repo active or run `sync-data.yml` manually.
- The sync uses only the public AniList API: **no secrets are required**.
- First sync takes several minutes (thousands of titles, rate-limit pacing);
  subsequent runs are identical in scope by design (full refreshed snapshot).

## SEO & prerendering

`npm run prerender` (after build) writes `dist/404.html` (GitHub Pages SPA
fallback so deep-link refreshes work), a metadata shell per anime at
`/anime/<slug>/` (unique title/description/Open Graph/canonical/JSON-LD), plus
franchise/studio/season shells and `dist/sitemap.xml` when
`ANIVERSE_SITE_URL` is set (CI sets it automatically). Routes are descriptive:
`/anime/attack-on-titan`, `/franchise/fate`, `/studio/ufotable`,
`/upcoming/2027`, `/season/fall-2026`, `/library?genre=Dark%20Fantasy`.

## Legal & copyright

- ANIVERSE hosts no episodes, embeds no unauthorized streams, and links no
  pirated sources. Mature/adult titles are hidden by default (Settings →
  "Show adult-rated titles"), shown as metadata only, and never linked to
  explicit content.
- Metadata via the AniList GraphQL API under its terms
  (https://anilist.co/api/v2/docs). Artwork is hotlinked from the AniList CDN;
  copyright remains with rights holders. Trailers are official YouTube embeds.
- Every record stores source name/ID/URL and last-checked time for provenance.

## Project structure

```
public/data/            generated dataset (committed)
scripts/sync/           AniList client, normalization, sync pipeline
scripts/indexing/       search/franchise/studio/season/editorial indexes + prerender
scripts/validation/     dataset validators (CLI: npm run validate)
src/
  components/           Layout (nav, search overlay, settings), cards, carousels, artwork, countdown
  pages/                Home, Library, AnimeDetail, Upcoming, Seasons, Franchises, Studios,
                        Characters, Discovery, MyUniverse, Compare, InfoPages
  services/             dataService (static JSON loader), store (localStorage library/settings)
  context/ utils/ types/
.github/workflows/      deploy.yml, sync-data.yml
tests/                  node:test unit tests for the data pipeline
```

## Development checklist (roadmap status)

Phases 1–15 from the master specification are implemented in the foundation
release: API research & licensing review, architecture/schema, import/sync,
visual identity, homepage & library, detail pages & artwork system, search &
filters, upcoming center & calendar, franchise/watch-order system, studio &
character archives, personal collections & comparison, SEO/accessibility/
performance, testing, GitHub Pages deployment workflows, and this
documentation. Future enhancements can layer on ML recommendations and cloud
sync without changing the static data contract.
