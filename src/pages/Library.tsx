import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, Search, X, ChevronDown } from 'lucide-react';
import Fuse from 'fuse.js';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import { applyFilters, DEFAULT_FILTERS, type LibraryFilters } from '../utils/discovery';
import { AnimeGridCard } from '../components/AnimeCard';
import { PageHeader, PageShell } from '../components/Layout';

const PAGE_SIZE = 48;

const SORT_OPTIONS = [
  { value: 'popularity', label: 'Most Popular' },
  { value: 'rating', label: 'Highest Rated' },
  { value: 'trending', label: 'Trending' },
  { value: 'newest', label: 'Newest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'alpha', label: 'Alphabetical' },
  { value: 'episodes', label: 'Most Episodes' },
  { value: 'recentlyAdded', label: 'Recently Added' },
  { value: 'upcoming', label: 'Upcoming Release Date' },
];

function filtersFromParams(params: URLSearchParams): LibraryFilters {
  return {
    ...DEFAULT_FILTERS,
    query: params.get('q') || '',
    genres: params.get('genre') ? [params.get('genre') as string] : (params.get('genres')?.split(',').filter(Boolean) || []),
    themes: params.get('themes')?.split(',').filter(Boolean) || [],
    demographic: params.get('demographic') || '',
    format: params.get('format') || '',
    status: params.get('status') || '',
    source: params.get('source') || '',
    decade: params.get('decade') || '',
    studio: params.get('studio') || '',
    minScore: Number(params.get('minScore') || 0),
    sort: params.get('sort') || 'popularity',
  };
}

export function Library() {
  const { ready, settings, dataVersion, dataPhase } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsString = searchParams.toString();
  const [filters, setFilters] = useState<LibraryFilters>(() => filtersFromParams(new URLSearchParams(paramsString)));
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    setFilters(filtersFromParams(new URLSearchParams(paramsString)));
    setVisible(PAGE_SIZE);
  }, [paramsString]);

  useEffect(() => { setVisible(PAGE_SIZE); }, [filters]);

  const catalog = useMemo(() => dataStore.publicCatalog(settings.showAdult), [ready, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing stays instant even while a 6k-title list is being filtered/sorted.
  const deferredQuery = useDeferredValue(filters.query);
  const meta = dataStore.meta;

  const results = useMemo(() => {
    const effective = { ...filters, query: deferredQuery };
    // 'trending' sort is handled as popularity with trending boost when no explicit handling exists.
    if (effective.sort === 'trending') {
      const filtered = applyFilters(catalog, { ...effective, sort: 'popularity' });
      return [...filtered].sort((a, b) => b.trending - a.trending || b.popularity - a.popularity);
    }
    return applyFilters(catalog, effective);
  }, [catalog, filters, deferredQuery, dataVersion]);

  const update = (patch: Partial<LibraryFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const toggleList = (key: 'genres' | 'themes', value: string) =>
    setFilters((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] }));

  const activeCount =
    filters.genres.length + filters.themes.length +
    [filters.demographic, filters.format, filters.status, filters.source, filters.decade, filters.studio].filter(Boolean).length +
    (filters.minScore ? 1 : 0);

  const clearAll = () => { setFilters(DEFAULT_FILTERS); setSearchParams({}); };

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? 'border-brand bg-brand/25 text-mist' : 'border-line bg-white/[0.03] text-muted hover:border-brand/60 hover:text-mist'}`;

  const filterPanel = (
    <div className="space-y-6">
      <div>
        <label htmlFor="lib-q" className="text-xs font-bold uppercase tracking-wider text-muted">Search titles</label>
        <div className="relative mt-2">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input id="lib-q" value={filters.query} onChange={(e) => update({ query: e.target.value })} placeholder="English, Romaji, Japanese…" className="w-full rounded-xl border border-line bg-black/30 py-2.5 pl-9 pr-8 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
          {filters.query && (
            <button type="button" onClick={() => update({ query: '' })} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:text-mist"><X className="h-4 w-4" aria-hidden /></button>
          )}
        </div>
      </div>

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-muted">Genres <span className="normal-case text-[10px]">(all selected must match)</span></p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(meta?.genres || []).slice(0, 28).map((g) => (
            <button key={g.name} type="button" onClick={() => toggleList('genres', g.name)} aria-pressed={filters.genres.includes(g.name)} className={chip(filters.genres.includes(g.name))}>{g.name} <span className="opacity-60">{g.count}</span></button>
          ))}
        </div>
      </div>

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-muted">Themes</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(meta?.themes || []).slice(0, 24).map((t) => (
            <button key={t.name} type="button" onClick={() => toggleList('themes', t.name)} aria-pressed={filters.themes.includes(t.name)} className={chip(filters.themes.includes(t.name))}>{t.name}</button>
          ))}
        </div>
      </div>

      {([
        { key: 'demographic', label: 'Demographic', options: (meta?.demographics || []).map((d) => d.name) },
        { key: 'format', label: 'Format', options: (meta?.formats || []).map((d) => d.name) },
        { key: 'status', label: 'Release status', options: (meta?.statuses || []).map((d) => d.name) },
        { key: 'source', label: 'Source material', options: (meta?.sources || []).map((d) => d.name) },
        { key: 'decade', label: 'Decade', options: (meta?.decades || []).map((d) => d.name) },
      ] as const).map((group) => (
        <div key={group.key}>
          <label htmlFor={`flt-${group.key}`} className="text-xs font-bold uppercase tracking-wider text-muted">{group.label}</label>
          <div className="relative mt-2">
            <select id={`flt-${group.key}`} value={filters[group.key]} onChange={(e) => update({ [group.key]: e.target.value } as Partial<LibraryFilters>)} className="w-full appearance-none rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none">
              <option value="">All</option>
              {group.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          </div>
        </div>
      ))}

      <div>
        <label htmlFor="flt-studio" className="text-xs font-bold uppercase tracking-wider text-muted">Studio contains</label>
        <input id="flt-studio" value={filters.studio} onChange={(e) => update({ studio: e.target.value })} placeholder="e.g. MAPPA, ufotable" className="mt-2 w-full rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
      </div>

      <div>
        <label htmlFor="flt-score" className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted">
          <span>Minimum rating</span><span className="normal-case text-electric">{filters.minScore ? `${(filters.minScore / 10).toFixed(1)}+` : 'Any'}</span>
        </label>
        <input id="flt-score" type="range" min={0} max={90} step={5} value={filters.minScore} onChange={(e) => update({ minScore: Number(e.target.value) })} className="mt-2 w-full" aria-valuetext={filters.minScore ? `${filters.minScore / 10} out of 10` : 'Any rating'} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="flt-from" className="text-xs font-bold uppercase tracking-wider text-muted">Year from</label>
          <input id="flt-from" type="number" min={1960} max={2035} value={filters.yearFrom ?? ''} onChange={(e) => update({ yearFrom: e.target.value ? Number(e.target.value) : null })} placeholder="Any" className="mt-2 w-full rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none" />
        </div>
        <div>
          <label htmlFor="flt-to" className="text-xs font-bold uppercase tracking-wider text-muted">Year to</label>
          <input id="flt-to" type="number" min={1960} max={2035} value={filters.yearTo ?? ''} onChange={(e) => update({ yearTo: e.target.value ? Number(e.target.value) : null })} placeholder="Any" className="mt-2 w-full rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none" />
        </div>
      </div>

      {(activeCount > 0 || filters.query) && (
        <button type="button" onClick={clearAll} className="w-full rounded-xl border border-line py-2.5 text-sm font-semibold text-muted transition hover:border-rose-400 hover:text-rose-300">Clear all filters</button>
      )}
    </div>
  );

  return (
    <PageShell>
      <PageHeader eyebrow="The Complete Library" title="Anime Library" description="Every indexed work in ANIVERSE — from pioneering 1960s television to today's announced premieres. Combine genres, themes, demographics, formats, studios and decades to carve your own path." />

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setMobileFiltersOpen((v) => !v)} aria-expanded={mobileFiltersOpen} className="inline-flex items-center gap-2 rounded-full border border-line bg-panel/80 px-4 py-2.5 text-sm font-semibold text-mist lg:hidden">
          <SlidersHorizontal className="h-4 w-4" aria-hidden /> Filters{activeCount ? ` (${activeCount})` : ''}
        </button>
        <p className="text-sm text-muted" role="status"><strong className="text-mist">{results.length.toLocaleString()}</strong> titles found</p>
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <span className="hidden sm:inline">Sort by</span>
          <select value={filters.sort} onChange={(e) => update({ sort: e.target.value })} className="rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none" aria-label="Sort results">
            {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>

      {(filters.genres.length > 0 || filters.themes.length > 0 || filters.status || filters.format || filters.decade) && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Active filters">
          {filters.genres.map((g) => <button key={g} type="button" onClick={() => toggleList('genres', g)} className={chip(true)} aria-label={`Remove genre ${g}`}>{g} ×</button>)}
          {filters.themes.map((t) => <button key={t} type="button" onClick={() => toggleList('themes', t)} className={chip(true)} aria-label={`Remove theme ${t}`}>{t} ×</button>)}
          {filters.status && <button type="button" onClick={() => update({ status: '' })} className={chip(true)}>{filters.status} ×</button>}
          {filters.format && <button type="button" onClick={() => update({ format: '' })} className={chip(true)}>{filters.format} ×</button>}
          {filters.decade && <button type="button" onClick={() => update({ decade: '' })} className={chip(true)}>{filters.decade} ×</button>}
        </div>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside className="hidden lg:block" aria-label="Library filters">
          <div className="sticky top-24 rounded-3xl border border-line bg-panel/50 p-5">{filterPanel}</div>
        </aside>

        <div>
          {mobileFiltersOpen && <div className="mb-6 rounded-3xl border border-line bg-panel/50 p-5 lg:hidden">{filterPanel}</div>}
          {ready && dataPhase !== 'full' && (
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-panel/60 px-3 py-1.5 text-xs font-semibold text-muted" aria-live="polite">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-electric" aria-hidden />
              Streaming the full catalogue — showing the most popular titles first
            </p>
          )}
          {!ready ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4" aria-busy="true">
              {Array.from({ length: 12 }).map((_, i) => <div key={i}><div className="skeleton aspect-[2/3] rounded-2xl" /><div className="skeleton mt-2 h-4 w-4/5 rounded" /></div>)}
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line px-6 py-16 text-center">
              <p className="font-display text-xl font-bold text-mist">No titles match that constellation</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">Try removing a filter — requiring every selected genre and theme can empty the results very quickly.</p>
              <button type="button" onClick={clearAll} className="btn-primary mt-5 rounded-full px-5 py-2.5 text-sm font-bold">Clear all filters</button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {results.slice(0, visible).map((a) => <AnimeGridCard key={a.id} anime={a} />)}
              </div>
              {visible < results.length && (
                <div className="mt-10 text-center">
                  <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="rounded-full border border-line bg-panel px-6 py-3 text-sm font-bold text-mist transition hover:border-brand hover:text-electric">
                    Load more — {(results.length - visible).toLocaleString()} remaining
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </PageShell>
  );
}
