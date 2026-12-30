# ANIVERSE Architecture Notes

## Data contract (public/data/*.json)

| File | Contents |
| --- | --- |
| `catalog.json` | Normalized anime records (schema: `src/types/aniverse.ts`). Includes AniList provenance per record. |
| `search-index.json` | Slim rows (`id, slug, t, a, g, th, s, y, f, st, sc, p, adult`) for lightweight clients. |
| `meta.json` | Coverage statistics, taxonomy counts, featured IDs, attribution. |
| `franchises.json` | Relation-derived components with release/chronological/recommended orders. |
| `studios.json` | Studios + production companies with `animeIds`. |
| `seasons.json` | Season indexes keyed `winter-2026` etc. |
| `editorial.json` | Labelled editorial collections (criteria documented in `scripts/indexing/build-indexes.mjs`). |
| `sync.json` | Last-sync telemetry: counts, duration, requests, retries, errors. |
| `details/<id>.json` | Per-title characters (with Japanese VAs), staff, recommendations. |

## Key algorithms

- **Certainty** (`scripts/sync/normalize.mjs`): derived only from status +
  date precision. Partial dates can never become "Officially Confirmed".
- **Franchises** (`scripts/indexing/build-indexes.mjs`): undirected connected
  components over official `relations` edges. Recommendations are *never*
  treated as relations. Chronological order is a Kahn topological sort over
  PREQUEL/SEQUEL edges with release-order fallback; recommended order puts the
  core spine first, side/compilation/alternate entries after.
- **Similar anime** (`src/utils/discovery.ts`): weighted overlap of genres,
  themes, studio, source, format, demographic, era — each hit carries reasons.
  Popularity is deliberately not a term.
- **Sync safety**: staging directory + atomic rename; validation hard-fails;
  CI commits only validated datasets.

## Frontend notes

- React 18 + Vite + TypeScript + Tailwind + Framer Motion + React Router.
- Route-level code splitting (`React.lazy`) and vendor chunks for react/motion/search.
- All personal data in `localStorage` (`aniverse.*.v1` keys); no backend, no accounts.
- Adult titles filtered client-side by default setting; never linked to explicit content.
