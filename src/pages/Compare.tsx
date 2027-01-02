import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, X, GitCompareArrows } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Anime } from '../types/aniverse';
import { Artwork } from '../components/Artwork';
import { PageHeader, PageShell } from '../components/Layout';
import { fmtDate, fmtNumber, fmtScore } from '../utils/format';

const MAX_COMPARE = 4;

export function ComparePage() {
  const { ready, settings, dataVersion } = useApp();
  const [ids, setIds] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);

  const suggestions = useMemo(() => {
    if (!focused || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase();
    return dataStore.publicCatalog(settings.showAdult)
      .filter((a) => !ids.includes(a.id) && [a.title, a.titles.romaji, a.titles.native].join(' ').toLowerCase().includes(q))
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 7);
  }, [query, focused, ids, settings.showAdult, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = dataStore.byIds(ids);
  const add = (a: Anime) => { setIds((prev) => (prev.includes(a.id) || prev.length >= MAX_COMPARE ? prev : [...prev, a.id])); setQuery(''); };
  const remove = (id: number) => setIds((prev) => prev.filter((x) => x !== id));

  const maxOf = (fn: (a: Anime) => number) => Math.max(...selected.map(fn), 0);
  const sharedGenres = selected.length ? selected[0].genres.filter((g) => selected.every((a) => a.genres.includes(g))) : [];
  const sharedThemes = selected.length ? selected[0].themes.filter((t) => selected.every((a) => a.themes.includes(t))) : [];

  const rows: { label: string; value: (a: Anime) => React.ReactNode; numeric?: (a: Anime) => number; note?: string }[] = [
    { label: 'Community rating', value: (a) => `${fmtScore(a.averageScore)} / 10`, numeric: (a) => a.averageScore || 0 },
    { label: 'Popularity', value: (a) => fmtNumber(a.popularity), numeric: (a) => a.popularity, note: 'Engagement, not quality' },
    { label: 'Favourites', value: (a) => fmtNumber(a.favourites), numeric: (a) => a.favourites },
    { label: 'Trending now', value: (a) => fmtNumber(a.trending), numeric: (a) => a.trending },
    { label: 'Released', value: (a) => a.startDate ? fmtDate(a.startDate) : a.year ? `${a.season ? `${a.season} ` : ''}${a.year}` : 'TBA' },
    { label: 'Status', value: (a) => `${a.status} · ${a.statusDetail}` },
    { label: 'Format', value: (a) => a.format },
    { label: 'Episodes', value: (a) => a.episodes ? `${a.episodes}${a.duration ? ` (~${a.duration} min)` : ''}` : 'TBA', numeric: (a) => a.episodes || 0 },
    { label: 'Studio', value: (a) => a.studios.join(' / ') || 'Unknown' },
    { label: 'Source material', value: (a) => a.source },
    { label: 'Demographic', value: (a) => a.demographic },
    { label: 'Genres', value: (a) => a.genres.join(', ') || '—' },
    { label: 'Themes', value: (a) => a.themes.slice(0, 8).join(', ') || '—' },
  ];

  return (
    <PageShell>
      <PageHeader eyebrow="Comparison Lab" title="Compare Anime" description="Place up to four titles side by side. Highest values are highlighted for orientation — popularity measures attention, never storytelling quality." />

      <div className="relative max-w-xl">
        <label htmlFor="compare-search" className="sr-only">Search anime to compare</label>
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input id="compare-search" value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 180)} placeholder={ids.length >= MAX_COMPARE ? 'Maximum of four titles reached' : 'Search anime to add…'} disabled={ids.length >= MAX_COMPARE} className="w-full rounded-full border border-line bg-panel/70 py-3 pl-9 pr-4 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-50" />
        {suggestions.length > 0 && (
          <ul className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-line bg-midnight shadow-2xl" aria-label="Suggestions">
            {suggestions.map((a) => (
              <li key={a.id}>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); add(a); }} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-white/5">
                  <span className="h-11 w-8 shrink-0 overflow-hidden rounded"><Artwork src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" /></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-semibold text-mist">{a.title}</span><span className="block text-xs text-muted">{a.year || 'TBA'} · {a.format}</span></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected.length === 0 ? (
        <div className="mt-10 rounded-3xl border border-dashed border-line px-6 py-16 text-center">
          <GitCompareArrows className="mx-auto h-10 w-10 text-muted" aria-hidden />
          <p className="font-display mt-4 text-lg font-bold text-mist">Nothing to compare yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">Search above to add your first title — for example, a classic versus its modern remake, or two seasonal rivals.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {[...dataStore.publicCatalog(settings.showAdult)].sort((a, b) => b.popularity - a.popularity).slice(0, 4).map((a) => (
              <button key={a.id} type="button" onClick={() => add(a)} className="rounded-full border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-mist hover:border-brand hover:text-electric">Add {a.title}</button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-2" aria-label="Selected anime">
            {selected.map((a) => (
              <span key={a.id} className="inline-flex items-center gap-2 rounded-full bg-brand/20 py-1.5 pl-4 pr-1.5 text-sm font-semibold text-mist ring-1 ring-brand/40">
                {a.title}
                <button type="button" onClick={() => remove(a.id)} aria-label={`Remove ${a.title} from comparison`} className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 hover:bg-rose-500"><X className="h-3.5 w-3.5" aria-hidden /></button>
              </span>
            ))}
            <button type="button" onClick={() => setIds([])} className="rounded-full border border-line px-3.5 py-1.5 text-sm font-semibold text-muted hover:text-mist">Clear all</button>
          </div>

          {selected.length > 1 && (sharedGenres.length > 0 || sharedThemes.length > 0) && (
            <p className="mt-4 rounded-2xl border border-line bg-panel/50 px-4 py-3 text-sm text-slate-200">
              <strong className="text-mist">Shared ground:</strong>{' '}
              {sharedGenres.length > 0 && <span>genres {sharedGenres.join(', ')}.</span>}{' '}
              {sharedThemes.length > 0 && <span>themes {sharedThemes.slice(0, 5).join(', ')}.</span>}
            </p>
          )}

          <div className="mt-6 overflow-x-auto rounded-3xl border border-line">
            <table className="w-full min-w-[640px] border-collapse bg-panel/40 text-sm" aria-label="Anime comparison table">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 w-36 bg-[#12141f] px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-muted">Attribute</th>
                  {selected.map((a) => (
                    <th key={a.id} scope="col" className="px-4 py-3 text-left align-top">
                      <Link to={`/anime/${a.slug}`} className="group block">
                        <span className="block h-36 w-24 overflow-hidden rounded-xl ring-1 ring-white/10"><Artwork src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" /></span>
                        <span className="font-display mt-2 block text-base font-bold text-mist group-hover:text-electric">{a.title}</span>
                        <span className="text-xs font-medium text-muted">{a.titles.romaji || a.titles.native}</span>
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const max = row.numeric ? maxOf(row.numeric) : 0;
                  return (
                    <tr key={row.label} className="border-t border-line/70">
                      <th scope="row" className="sticky left-0 bg-[#12141f] px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-muted">{row.label}{row.note && <span className="block normal-case tracking-normal text-[10px] font-medium">{row.note}</span>}</th>
                      {selected.map((a) => {
                        const isMax = row.numeric != null && selected.length > 1 && max > 0 && row.numeric(a) === max;
                        return <td key={a.id} className={`px-4 py-3 font-medium ${isMax ? 'bg-brand/15 text-mist' : 'text-slate-300'}`}>{row.value(a)}{isMax && <span className="ml-2 rounded-full bg-brand px-1.5 py-0.5 text-[9px] font-black uppercase text-white">Highest</span>}</td>;
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </PageShell>
  );
}
