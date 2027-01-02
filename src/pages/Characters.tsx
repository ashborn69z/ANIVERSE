import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Mic2, X } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Anime, CharacterRef } from '../types/aniverse';
import { Artwork } from '../components/Artwork';
import { PageHeader, PageShell } from '../components/Layout';

interface CharacterEntry {
  character: CharacterRef;
  appearances: Anime[];
  mainCount: number;
}

export function CharactersPage() {
  const { ready, settings, dataVersion } = useApp();
  const [entries, setEntries] = useState<CharacterEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      const pool = [...dataStore.publicCatalog(settings.showAdult)]
        .sort((a, b) => b.popularity - a.popularity)
        .slice(0, 90);
      const map = new Map<number, CharacterEntry>();
      for (let i = 0; i < pool.length; i += 10) {
        if (cancelled) return;
        const batch = pool.slice(i, i + 10);
        const details = await Promise.all(batch.map((a) => dataStore.getDetail(a.id)));
        batch.forEach((anime, idx) => {
          const detail = details[idx];
          if (!detail) return;
          for (const c of detail.characters) {
            const existing = map.get(c.id);
            if (existing) {
              if (!existing.appearances.some((x) => x.id === anime.id)) existing.appearances.push(anime);
              if (c.role === 'MAIN') existing.mainCount++;
            } else {
              map.set(c.id, { character: c, appearances: [anime], mainCount: c.role === 'MAIN' ? 1 : 0 });
            }
          }
        });
      }
      if (!cancelled) {
        setEntries([...map.values()].sort((a, b) => b.mainCount - a.mainCount || b.appearances.length - a.appearances.length || b.appearances[0].popularity - a.appearances[0].popularity));
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [ready, settings.showAdult, dataVersion]);

  const filtered = useMemo(() => {
    if (!query.trim()) return entries;
    const q = query.trim().toLowerCase();
    return entries.filter((e) =>
      e.character.name.toLowerCase().includes(q) ||
      (e.character.nativeName || '').toLowerCase().includes(q) ||
      e.appearances.some((a) => a.title.toLowerCase().includes(q)) ||
      e.character.voiceActors.some((v) => v.name.toLowerCase().includes(q)),
    );
  }, [entries, query]);

  const selected = entries.find((e) => e.character.id === selectedId);

  return (
    <PageShell>
      <PageHeader eyebrow="Character Encyclopedia" title="Characters" description="Cast records enriched from priority titles in the current sync — names, roles, artwork, associated anime and Japanese voice actors, exactly as catalogued by the source. No biographies or relationships are invented." />
      <label className="relative block max-w-lg">
        <span className="sr-only">Search characters</span>
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search character, anime, or voice actor…" className="w-full rounded-full border border-line bg-panel/70 py-2.5 pl-9 pr-4 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
      </label>
      <p className="mt-3 text-sm text-muted" role="status">
        {loading ? 'Gathering cast records from enriched titles…' : <><strong className="text-mist">{filtered.length.toLocaleString()}</strong> characters from {90} priority titles</>}
      </p>

      {selected && (
        <section className="mt-6 rounded-3xl border border-brand/40 bg-panel/70 p-5" aria-label={`${selected.character.name} details`}>
          <div className="flex flex-wrap gap-5">
            <div className="h-44 w-36 shrink-0 overflow-hidden rounded-2xl"><Artwork src={selected.character.image} title={selected.character.name} className="h-full w-full object-cover" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-black text-mist">{selected.character.name}</h2>
                  <p className="text-sm text-muted">{selected.character.nativeName || 'Native name not catalogued'} · {selected.character.role.toLowerCase().replace(/_/g, ' ')} role</p>
                </div>
                <button type="button" onClick={() => setSelectedId(null)} aria-label="Close character details" className="rounded-full border border-line p-2 text-muted hover:text-mist"><X className="h-4 w-4" aria-hidden /></button>
              </div>
              {selected.character.voiceActors.length > 0 && (
                <div className="mt-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted"><Mic2 className="h-3.5 w-3.5" aria-hidden /> Japanese voice actor{selected.character.voiceActors.length > 1 ? 's' : ''}</p>
                  <p className="mt-1 text-sm font-semibold text-mist">{selected.character.voiceActors.map((v) => v.name).join(' · ')}</p>
                </div>
              )}
              <p className="mt-4 text-xs font-bold uppercase tracking-wider text-muted">Appears in</p>
              <div className="mt-2 flex flex-wrap gap-3">
                {selected.appearances.map((a) => (
                  <Link key={a.id} to={`/anime/${a.slug}`} className="group w-24">
                    <span className="block h-32 overflow-hidden rounded-xl ring-1 ring-white/10"><Artwork src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" /></span>
                    <span className="mt-1 block truncate text-xs font-semibold text-slate-200 group-hover:text-electric" title={a.title}>{a.title}</span>
                  </Link>
                ))}
              </div>
              <a href={selected.character.siteUrl} target="_blank" rel="noreferrer" className="mt-4 inline-block text-xs font-bold text-electric hover:underline">Source character record ↗</a>
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5" aria-busy="true">
          {Array.from({ length: 10 }).map((_, i) => <div key={i}><div className="skeleton aspect-square rounded-2xl" /><div className="skeleton mt-2 h-4 w-3/4 rounded" /></div>)}
        </div>
      ) : filtered.length === 0 ? (
        <p className="mt-8 text-muted">No characters match “{query}” among enriched titles. Try a main character from a popular series.</p>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {filtered.slice(0, 120).map((e) => (
            <button key={e.character.id} type="button" onClick={() => setSelectedId(e.character.id)} aria-pressed={selectedId === e.character.id} className={`group overflow-hidden rounded-2xl bg-panel/60 text-left ring-1 transition hover:ring-brand ${selectedId === e.character.id ? 'ring-brand' : 'ring-white/5'}`}>
              <span className="block aspect-square"><Artwork src={e.character.image} title={e.character.name} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" /></span>
              <span className="block p-3">
                <span className="block truncate text-sm font-bold text-mist group-hover:text-electric" title={e.character.name}>{e.character.name}</span>
                <span className="block truncate text-xs text-muted">{e.appearances[0]?.title}</span>
                <span className="mt-0.5 block text-[11px] capitalize text-muted">{e.character.role.toLowerCase()}{e.character.voiceActors[0] ? ` · ${e.character.voiceActors[0].name}` : ''}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </PageShell>
  );
}
