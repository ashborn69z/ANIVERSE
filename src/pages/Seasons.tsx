import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import { AnimeGridCard } from '../components/AnimeCard';
import { Artwork } from '../components/Artwork';
import { PageHeader, PageShell } from '../components/Layout';
import { currentSeasonKey, seasonOf } from '../utils/format';

const SEASON_ORDER: Record<string, number> = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };

export function SeasonsIndex() {
  const { ready, settings, dataVersion } = useApp();
  const [query, setQuery] = useState('');
  const catalog = useMemo(() => dataStore.publicCatalog(settings.showAdult), [ready, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = dataStore.byId;

  const seasons = useMemo(() => {
    const allowed = new Set(catalog.map((a) => a.id));
    return (dataStore.seasons || [])
      .map((s) => ({ ...s, animeIds: s.animeIds.filter((id) => allowed.has(id)) }))
      .filter((s) => s.animeIds.length > 0)
      .filter((s) => !query || `${s.season} ${s.year}`.toLowerCase().includes(query.toLowerCase()));
  }, [catalog, query]);

  const currentKey = currentSeasonKey(0);
  const grouped = useMemo(() => {
    const m = new Map<number, typeof seasons>();
    for (const s of seasons) { const list = m.get(s.year) || []; list.push(s); m.set(s.year, list); }
    return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([year, list]) => [year, list.sort((a, b) => SEASON_ORDER[a.season] - SEASON_ORDER[b.season])] as const);
  }, [seasons]);

  return (
    <PageShell>
      <PageHeader eyebrow="Seasonal Anime Hub" title="Anime Seasons" description="Broadcast seasons organize every indexed year. Open a season to see its full line-up with artwork, studios, genres and ratings — including upcoming seasons with confirmed slates." />
      <label className="relative block max-w-md">
        <span className="sr-only">Search seasons</span>
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search seasons — e.g. Fall 2026" className="w-full rounded-full border border-line bg-panel/70 py-2.5 pl-9 pr-4 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
      </label>
      {!ready ? <p className="mt-8 text-muted">Loading seasons…</p> : grouped.length === 0 ? <p className="mt-8 text-muted">No seasons match “{query}”.</p> : grouped.map(([year, list]) => (
        <section key={year} className="mt-8" aria-label={`${year} seasons`}>
          <h2 className="font-display text-2xl font-black text-mist">{year}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {list.map((s) => {
              const titles = dataStore.byIds(s.animeIds).sort((a, b) => b.popularity - a.popularity).slice(0, 4);
              const isCurrent = s.key === currentKey;
              return (
                <Link key={s.key} to={`/season/${s.key}`} className="group overflow-hidden rounded-3xl border border-line bg-panel/60 transition hover:border-brand">
                  <div className="relative h-36">
                    <div className="grid h-full grid-cols-4">
                      {titles.map((a) => <Artwork key={a.id} src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" />)}
                      {titles.length === 0 && <div className="col-span-4 bg-panel" />}
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" aria-hidden />
                    {isCurrent && <span className="absolute right-3 top-3 rounded-full bg-emerald-500 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-white">Current season</span>}
                    <div className="absolute bottom-0 p-4">
                      <p className="font-display text-xl font-black text-white">{s.season} {s.year}</p>
                      <p className="text-xs text-white/70">{s.animeIds.length} titles</p>
                    </div>
                  </div>
                  <span className="flex items-center gap-1 px-4 py-3 text-xs font-bold text-electric">Enter {s.season} <ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
      <p className="mt-8 text-xs text-muted">Season assignments follow the source catalogue's broadcast season (Winter = Jan–Mar, Spring = Apr–Jun, Summer = Jul–Sep, Fall = Oct–Dec). Currently viewing: {seasonOf(new Date())} {new Date().getFullYear()}.</p>
    </PageShell>
  );
}

export function SeasonDetail() {
  const { key } = useParams();
  const { ready, settings, dataVersion } = useApp();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('popularity');

  const season = useMemo(() => (dataStore.seasons || []).find((s) => s.key === key), [key, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const titles = useMemo(() => {
    if (!season) return [];
    const allowed = settings.showAdult ? null : (a: { isAdult: boolean }) => !a.isAdult;
    let list = dataStore.byIds(season.animeIds).filter((a) => !allowed || allowed(a));
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((a) => [a.title, a.titles.romaji, a.genres.join(' '), a.allStudios.join(' ')].join(' ').toLowerCase().includes(q));
    }
    const sorters: Record<string, (a: (typeof list)[number], b: (typeof list)[number]) => number> = {
      popularity: (a, b) => b.popularity - a.popularity,
      rating: (a, b) => (b.averageScore || 0) - (a.averageScore || 0),
      alpha: (a, b) => a.title.localeCompare(b.title),
      date: (a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999')),
    };
    return [...list].sort(sorters[sort] || sorters.popularity);
  }, [season, query, sort, settings.showAdult]);

  useEffect(() => { if (season) document.title = `${season.season} ${season.year} Anime — ANIVERSE`; }, [season]);

  if (!ready) return <PageShell><p className="text-muted">Loading season…</p></PageShell>;
  if (!season) {
    return <PageShell><div className="py-16 text-center"><h1 className="font-display text-2xl font-black">Season not found</h1><p className="mt-2 text-muted">“{key}” is not in the current seasonal index.</p><Link to="/seasons" className="btn-primary mt-5 inline-block rounded-full px-5 py-2.5 text-sm font-bold">All seasons</Link></div></PageShell>;
  }

  const airing = titles.filter((a) => a.status === 'Airing').length;
  const upcoming = titles.filter((a) => a.status === 'Upcoming').length;
  const topRated = [...titles].sort((a, b) => (b.averageScore || 0) - (a.averageScore || 0))[0];
  const topPopular = [...titles].sort((a, b) => b.popularity - a.popularity)[0];

  return (
    <PageShell>
      <p className="text-xs font-semibold text-muted"><Link to="/seasons" className="hover:text-electric">Seasons</Link> <ChevronRight className="inline h-3 w-3" aria-hidden /> {season.season} {season.year}</p>
      <PageHeader eyebrow="Broadcast Season" title={`${season.season} ${season.year}`} description={`${titles.length} indexed titles · ${airing} airing · ${upcoming} upcoming${topPopular ? ` · most popular: ${topPopular.title}` : ''}${topRated?.averageScore ? ` · highest rated: ${topRated.title} (${(topRated.averageScore / 10).toFixed(1)})` : ''}.`} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <label className="relative flex-1 sm:max-w-sm">
          <span className="sr-only">Search within season</span>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search this season…" className="w-full rounded-full border border-line bg-panel/70 py-2.5 pl-9 pr-4 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none" aria-label="Sort season titles">
          <option value="popularity">Most Popular</option>
          <option value="rating">Highest Rated</option>
          <option value="date">Release Date</option>
          <option value="alpha">Alphabetical</option>
        </select>
      </div>
      {titles.length === 0 ? <p className="text-muted">No titles match.</p> : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {titles.map((a) => <AnimeGridCard key={a.id} anime={a} />)}
        </div>
      )}
    </PageShell>
  );
}
