import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Search, ChevronRight, ExternalLink, Building2 } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import { AnimeGridCard } from '../components/AnimeCard';
import { Artwork } from '../components/Artwork';
import { PageHeader, PageShell } from '../components/Layout';
import { fmtNumber, fmtScore } from '../utils/format';

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function StudiosIndex() {
  const { ready, settings, dataVersion } = useApp();
  const [query, setQuery] = useState('');

  const studios = useMemo(() => {
    const allowed = new Set(dataStore.publicCatalog(settings.showAdult).map((a) => a.id));
    let list = (dataStore.studios || [])
      .map((s) => ({ ...s, animeIds: s.animeIds.filter((id) => allowed.has(id)) }))
      .filter((s) => s.animeIds.length > 0)
      .sort((a, b) => b.animeIds.length - a.animeIds.length);
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((s) => s.name.toLowerCase().includes(q));
    }
    return list;
  }, [ready, query, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageShell>
      <PageHeader eyebrow="Studios & Creators" title="Animation Studios" description="The workshops behind the worlds. Every studio page gathers its indexed productions, from earliest experiments to current seasons." />
      <label className="relative block max-w-md">
        <span className="sr-only">Search studios</span>
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search studios — e.g. MAPPA, ufotable, Ghibli" className="w-full rounded-full border border-line bg-panel/70 py-2.5 pl-9 pr-4 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
      </label>
      <p className="mt-3 text-sm text-muted" role="status"><strong className="text-mist">{studios.length.toLocaleString()}</strong> studios in the index</p>
      {!ready ? <p className="mt-6 text-muted">Loading studios…</p> : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {studios.slice(0, 120).map((s) => {
            const covers = dataStore.byIds(s.animeIds).sort((a, b) => b.popularity - a.popularity).slice(0, 4);
            return (
              <Link key={s.name} to={`/studio/${s.slug || slugify(s.name)}`} className="group overflow-hidden rounded-3xl border border-line bg-panel/60 transition hover:border-brand">
                <div className="grid h-28 grid-cols-4">
                  {covers.map((a) => <Artwork key={a.id} src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" />)}
                  {covers.length === 0 && <div className="col-span-4 flex items-center justify-center bg-panel"><Building2 className="h-8 w-8 text-muted" aria-hidden /></div>}
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div className="min-w-0">
                    <p className="font-display truncate text-base font-bold text-mist group-hover:text-electric">{s.name}</p>
                    <p className="text-xs text-muted">{s.animeIds.length} indexed productions{!s.isAnimationStudio ? ' · production company' : ''}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-electric" aria-hidden />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}

export function StudioDetail() {
  const { slug } = useParams();
  const { ready, settings, dataVersion } = useApp();
  const [sort, setSort] = useState('popularity');

  const studio = useMemo(() => {
    const target = (slug || '').toLowerCase();
    return (dataStore.studios || []).find((s) => (s.slug || slugify(s.name)) === target || slugify(s.name) === target);
  }, [slug, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const productions = useMemo(() => {
    if (!studio) return [];
    const allowed = new Set(dataStore.publicCatalog(settings.showAdult).map((a) => a.id));
    const list = dataStore.byIds(studio.animeIds).filter((a) => allowed.has(a.id));
    const sorters: Record<string, (a: (typeof list)[number], b: (typeof list)[number]) => number> = {
      popularity: (a, b) => b.popularity - a.popularity,
      rating: (a, b) => (b.averageScore || 0) - (a.averageScore || 0),
      newest: (a, b) => (b.year || 0) - (a.year || 0),
      oldest: (a, b) => (a.year || 9999) - (b.year || 9999),
      alpha: (a, b) => a.title.localeCompare(b.title),
    };
    return [...list].sort(sorters[sort] || sorters.popularity);
  }, [studio, sort, settings.showAdult]);

  useEffect(() => { if (studio) document.title = `${studio.name} — Studio Archive | ANIVERSE`; }, [studio]);

  if (!ready) return <PageShell><p className="text-muted">Loading studio…</p></PageShell>;
  if (!studio) {
    return <PageShell><div className="py-16 text-center"><h1 className="font-display text-2xl font-black">Studio not found</h1><p className="mt-2 text-muted">“{slug}” is not in the current studio index.</p><Link to="/studios" className="btn-primary mt-5 inline-block rounded-full px-5 py-2.5 text-sm font-bold">All studios</Link></div></PageShell>;
  }

  const years = productions.map((a) => a.year).filter((y): y is number => y != null);
  const movies = productions.filter((a) => a.format === 'Movie').length;
  const scored = productions.filter((a) => a.averageScore != null);
  const avg = scored.length ? scored.reduce((s, a) => s + (a.averageScore || 0), 0) / scored.length : null;
  const top = [...productions].sort((a, b) => b.popularity - a.popularity)[0];

  return (
    <PageShell>
      <p className="text-xs font-semibold text-muted"><Link to="/studios" className="hover:text-electric">Studios</Link> <ChevronRight className="inline h-3 w-3" aria-hidden /> {studio.name}</p>
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          <h1 className="font-display text-3xl font-black text-mist sm:text-4xl">{studio.name}</h1>
          {studio.description ? <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-slate-200">{studio.description}</p>
            : <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">Studio overview text is not published for this production company in the source record. The archive below lists every indexed production credited to {studio.name}.</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white/5 px-3 py-1.5 text-xs font-bold text-mist ring-1 ring-line">{productions.length} indexed productions</span>
            <span className="rounded-full bg-white/5 px-3 py-1.5 text-xs font-bold text-mist ring-1 ring-line">{movies} movies</span>
            {years.length > 0 && <span className="rounded-full bg-white/5 px-3 py-1.5 text-xs font-bold text-mist ring-1 ring-line">{Math.min(...years)} — {Math.max(...years)}</span>}
            {avg != null && <span className="rounded-full bg-white/5 px-3 py-1.5 text-xs font-bold text-amber-300 ring-1 ring-line">Avg {fmtScore(Math.round(avg))}/10</span>}
            {studio.siteUrl && <a href={studio.siteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-brand/20 px-3 py-1.5 text-xs font-bold text-violet-200 ring-1 ring-brand/40 hover:bg-brand/30">Official/ Source page <ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>}
          </div>
          {top && (
            <Link to={`/anime/${top.slug}`} className="group mt-6 flex items-center gap-4 rounded-3xl border border-line bg-panel/60 p-4 transition hover:border-brand">
              <span className="h-24 w-[72px] shrink-0 overflow-hidden rounded-xl"><Artwork src={top.cover} title={top.title} color={top.coverColor} className="h-full w-full object-cover" /></span>
              <span>
                <span className="text-[11px] font-bold uppercase tracking-wider text-electric">Most popular production</span>
                <span className="font-display block text-lg font-bold text-mist group-hover:text-electric">{top.title}</span>
                <span className="text-xs text-muted">{top.year || 'TBA'} · {fmtNumber(top.popularity)} popularity · {fmtScore(top.averageScore)}/10</span>
              </span>
            </Link>
          )}
        </div>
        <aside className="h-fit rounded-3xl border border-line bg-panel/50 p-5" aria-label="Studio facts">
          <h2 className="font-display text-base font-bold text-mist">At a glance</h2>
          <dl className="mt-3 space-y-3 text-sm">
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Type</dt><dd className="font-semibold text-mist">{studio.isAnimationStudio ? 'Animation studio' : 'Production company'}</dd></div>
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Country</dt><dd className="font-semibold text-mist">{studio.country === 'JP' ? 'Japan' : studio.country}</dd></div>
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Source</dt><dd className="font-semibold text-mist">{studio.source}</dd></div>
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Coverage note</dt><dd className="text-muted">Counts reflect ANIVERSE's indexed catalogue, not the studio's complete filmography.</dd></div>
          </dl>
        </aside>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl font-bold text-mist">Productions</h2>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="ml-auto rounded-xl border border-line bg-black/30 px-3 py-2 text-sm text-mist focus:border-brand focus:outline-none" aria-label="Sort productions">
          <option value="popularity">Most Popular</option>
          <option value="rating">Highest Rated</option>
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="alpha">Alphabetical</option>
        </select>
      </div>
      {productions.length === 0 ? <p className="mt-4 text-muted">No productions are currently visible under your content settings.</p> : (
        <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {productions.map((a) => <AnimeGridCard key={a.id} anime={a} />)}
        </div>
      )}
    </PageShell>
  );
}
