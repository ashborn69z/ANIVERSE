import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Upload, Trash2, FolderPlus, ChevronRight, Star, UserRound } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Anime, LibraryStatus } from '../types/aniverse';
import { AnimeGridCard } from '../components/AnimeCard';
import { PageHeader, PageShell } from '../components/Layout';

const STATUSES: LibraryStatus[] = ['Plan to Watch', 'Watching', 'Completed', 'On Hold', 'Dropped'];

function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function MyUniversePage() {
  const { ready, personal, collections, createCollection, removeCollection, toggleInCollection, importPersonal, importCollections, dataVersion } = useApp();
  const [newName, setNewName] = useState('');
  const [openCollection, setOpenCollection] = useState<string | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const tracked = useMemo(() => Object.entries(personal)
    .map(([id, entry]) => ({ anime: dataStore.byId.get(Number(id)), entry }))
    .filter((x): x is { anime: Anime; entry: (typeof personal)[number] } => Boolean(x.anime)), [personal, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const byStatus = new Map<string, number>();
    const genreSet = new Set<string>();
    const decadeSet = new Set<string>();
    const studioCounts = new Map<string, number>();
    let movies = 0;
    let ratedSum = 0, ratedCount = 0;
    for (const { anime, entry } of tracked) {
      if (entry.status) byStatus.set(entry.status, (byStatus.get(entry.status) || 0) + 1);
      anime.genres.forEach((g) => genreSet.add(g));
      if (anime.decade) decadeSet.add(anime.decade);
      if (anime.format === 'Movie' && entry.status === 'Completed') movies++;
      if (entry.rating) { ratedSum += entry.rating; ratedCount++; }
      for (const s of anime.studios) studioCounts.set(s, (studioCounts.get(s) || 0) + 1);
    }
    const favStudio = [...studioCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      byStatus,
      total: tracked.length,
      genresExplored: genreSet.size,
      decadesExplored: decadeSet.size,
      movies,
      avgRating: ratedCount ? ratedSum / ratedCount : null,
      favStudio: favStudio?.[0] || null,
      completed: byStatus.get('Completed') || 0,
    };
  }, [tracked]);

  const franchiseProgress = useMemo(() => {
    const rows = (dataStore.franchises || []).map((f) => {
      const done = f.entries.filter((e) => personal[e.id]?.status === 'Completed').length;
      return { franchise: f, done, started: f.entries.some((e) => personal[e.id]) };
    }).filter((r) => r.started).sort((a, b) => b.done - a.done);
    return rows.slice(0, 6);
  }, [personal, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportJson = () => {
    download('aniverse-my-universe.json', JSON.stringify({ exportedAt: new Date().toISOString(), personal, collections }, null, 2), 'application/json');
  };

  const exportCsv = () => {
    const rows = [['Anime ID', 'Title', 'Status', 'Your Rating', 'Watched Episodes', 'Total Episodes', 'Notes']];
    for (const { anime, entry } of tracked) {
      rows.push([String(anime.id), anime.title, entry.status || '', entry.rating ? String(entry.rating) : '', String(entry.watchedEpisodes || 0), anime.episodes ? String(anime.episodes) : '', (entry.notes || '').replace(/\n/g, ' ')]);
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    download('aniverse-my-universe.csv', csv, 'text/csv');
  };

  const onImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      let countMsg = '';
      if (parsed && typeof parsed === 'object' && ('personal' in parsed || 'collections' in parsed)) {
        if (parsed.personal) { importPersonal(parsed.personal); countMsg = `Imported ${Object.keys(parsed.personal).length} personal entries.`; }
        if (Array.isArray(parsed.collections) && parsed.collections.length) { importCollections(parsed.collections); countMsg += ` Imported ${parsed.collections.length} collections.`; }
      } else if (parsed && typeof parsed === 'object') {
        importPersonal(parsed as typeof personal);
        countMsg = `Imported ${Object.keys(parsed).length} personal entries.`;
      } else {
        throw new Error('Unrecognized format');
      }
      setImportMessage(countMsg || 'Import complete.');
    } catch {
      setImportMessage('Import failed — please choose a JSON file exported from ANIVERSE.');
    }
  };

  const watching = tracked.filter((t) => t.entry.status === 'Watching');

  return (
    <PageShell>
      <PageHeader eyebrow="Personal Universe" title="My Universe" description="Your watchlist, ratings, progress and collections live only in this browser's local storage — no account, no tracking. Export a backup any time." />

      {!ready ? <p className="text-muted">Loading your universe…</p> : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Personal statistics">
            {[
              { label: 'Tracked titles', value: String(stats.total) },
              { label: 'Completed', value: String(stats.completed) },
              { label: 'Movies watched', value: String(stats.movies) },
              { label: 'Genres explored', value: String(stats.genresExplored) },
              { label: 'Decades explored', value: String(stats.decadesExplored) },
              { label: 'Your avg rating', value: stats.avgRating ? `${stats.avgRating.toFixed(1)} / 10` : '—' },
            ].map((s) => (
              <div key={s.label} className="rounded-3xl border border-line bg-panel/60 p-4 text-center">
                <p className="font-display text-2xl font-black text-mist">{s.value}</p>
                <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-muted">{s.label}</p>
              </div>
            ))}
          </section>
          {stats.favStudio && <p className="mt-3 text-sm text-muted">Most-tracked studio: <span className="font-semibold text-mist">{stats.favStudio}</span></p>}

          <div className="mt-6 flex flex-wrap gap-2">
            <button type="button" onClick={exportJson} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold text-mist transition hover:bg-white/15"><Download className="h-4 w-4" aria-hidden /> Export JSON</button>
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold text-mist transition hover:bg-white/15"><Download className="h-4 w-4" aria-hidden /> Export CSV</button>
            <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-bold text-mist transition hover:bg-white/15"><Upload className="h-4 w-4" aria-hidden /> Import JSON</button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label="Import personal data JSON" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImportFile(f); e.target.value = ''; }} />
            {importMessage && <p className="w-full text-sm text-electric" role="status">{importMessage}</p>}
          </div>

          {watching.length > 0 && (
            <section className="mt-10" aria-label="Continue watching">
              <h2 className="font-display text-xl font-bold text-mist">Continue Watching</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {watching.map(({ anime, entry }) => {
                  const pct = anime.episodes ? Math.min(100, Math.round(((entry.watchedEpisodes || 0) / anime.episodes) * 100)) : null;
                  return (
                    <Link key={anime.id} to={`/anime/${anime.slug}`} className="group flex items-center gap-3 rounded-2xl border border-line bg-panel/60 p-3 transition hover:border-brand">
                      <span className="min-w-0 flex-1">
                        <span className="font-display block truncate text-sm font-bold text-mist group-hover:text-electric">{anime.title}</span>
                        <span className="text-xs text-muted">{entry.watchedEpisodes || 0}{anime.episodes ? ` / ${anime.episodes} episodes` : ' episodes'} {pct != null ? `· ${pct}%` : ''}</span>
                        <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-black/40"><span className="block h-full bg-gradient-to-r from-brand to-electric" style={{ width: `${pct || 0}%` }} /></span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-electric" aria-hidden />
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {franchiseProgress.length > 0 && (
            <section className="mt-10" aria-label="Franchise completion">
              <h2 className="font-display text-xl font-bold text-mist">Franchise Completion</h2>
              <div className="mt-4 space-y-3">
                {franchiseProgress.map(({ franchise, done }) => (
                  <Link key={franchise.id} to={`/franchise/${franchise.id}`} className="group flex items-center gap-3 rounded-2xl border border-line bg-panel/60 px-4 py-3 transition hover:border-brand">
                    <span className="min-w-0 flex-1">
                      <span className="font-display block truncate text-sm font-bold text-mist group-hover:text-electric">{franchise.name}</span>
                      <span className="text-xs text-muted">{done} of {franchise.entryCount} entries completed</span>
                    </span>
                    <span className="hidden h-2 w-32 overflow-hidden rounded-full bg-black/40 sm:block"><span className="block h-full bg-gradient-to-r from-brand to-electric" style={{ width: `${franchise.entryCount ? (done / franchise.entryCount) * 100 : 0}%` }} /></span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-electric" aria-hidden />
                  </Link>
                ))}
              </div>
            </section>
          )}

          {STATUSES.map((status) => {
            const items = tracked.filter((t) => t.entry.status === status);
            if (!items.length) return null;
            return (
              <section key={status} className="mt-10" aria-label={status}>
                <h2 className="font-display text-xl font-bold text-mist">{status} <span className="text-sm font-medium text-muted">({items.length})</span></h2>
                <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
                  {items.map(({ anime, entry }) => (
                    <div key={anime.id} className="relative">
                      <AnimeGridCard anime={anime} />
                      {entry.rating != null && <p className="mt-1 flex items-center gap-1 px-0.5 text-xs font-bold text-amber-300"><Star className="h-3 w-3 fill-amber-300" aria-hidden /> Your {entry.rating.toFixed(1)}</p>}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          <section className="mt-12" aria-label="Custom collections">
            <h2 className="font-display text-xl font-bold text-mist">Custom Collections</h2>
            <p className="mt-1 text-sm text-muted">Create collections here, or add titles from any anime page.</p>
            <div className="mt-4 flex max-w-lg gap-2">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim()) { createCollection(newName.trim()); setNewName(''); } }} placeholder="e.g. Anime To Watch This Year" aria-label="New collection name" className="min-w-0 flex-1 rounded-xl border border-line bg-black/30 px-3.5 py-2.5 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
              <button type="button" onClick={() => { if (newName.trim()) { createCollection(newName.trim()); setNewName(''); } }} className="btn-primary inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"><FolderPlus className="h-4 w-4" aria-hidden /> Create</button>
            </div>
            {collections.length === 0 ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-muted"><UserRound className="h-4 w-4" aria-hidden /> No collections yet. Your universe awaits its first constellation.</p>
            ) : (
              <div className="mt-5 space-y-4">
                {collections.map((c) => {
                  const items = dataStore.byIds(c.animeIds);
                  const open = openCollection === c.id;
                  return (
                    <div key={c.id} className="rounded-3xl border border-line bg-panel/50 p-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <button type="button" onClick={() => setOpenCollection(open ? null : c.id)} aria-expanded={open} className="font-display text-left text-base font-bold text-mist hover:text-electric">
                          {c.name} <span className="ml-1 text-xs font-medium text-muted">{items.length} titles</span>
                        </button>
                        <button type="button" onClick={() => removeCollection(c.id)} className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-muted transition hover:border-rose-400 hover:text-rose-300" aria-label={`Delete collection ${c.name}`}><Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete</button>
                      </div>
                      {open && (
                        items.length === 0 ? <p className="mt-3 text-sm text-muted">Empty — add titles from their anime pages.</p> : (
                          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
                            {items.map((a) => (
                              <div key={a.id}>
                                <AnimeGridCard anime={a} />
                                <button type="button" onClick={() => toggleInCollection(c.id, a.id)} className="mt-1 text-xs font-semibold text-muted hover:text-rose-300">Remove</button>
                              </div>
                            ))}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {tracked.length === 0 && collections.length === 0 && (
            <div className="mt-10 rounded-3xl border border-dashed border-line px-6 py-14 text-center">
              <p className="font-display text-lg font-bold text-mist">Your universe is a blank star map</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">Open any anime page and choose a list status — Plan to Watch, Watching, Completed and more. Everything stays private on this device.</p>
              <Link to="/library" className="btn-primary mt-5 inline-block rounded-full px-6 py-3 text-sm font-bold">Explore the Library</Link>
            </div>
          )}
        </>
      )}
    </PageShell>
  );
}
