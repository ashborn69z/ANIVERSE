import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Star, CalendarDays, Clock3, Layers3, Building2, BookOpen, Globe2, Users, Play, ExternalLink, Share2, Check, AlertTriangle, Flag, ChevronRight, MonitorPlay, Hash, BadgeCheck } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { AnimeDetail as DetailData, LibraryStatus } from '../types/aniverse';
import { Artwork } from '../components/Artwork';
import { SkyNeighbours } from '../components/SkyNeighbours';
import { AnimeCard, RatingBadge, StatusPill } from '../components/AnimeCard';
import { CountdownTimer } from '../components/Countdown';
import { similarAnime } from '../utils/discovery';
import { fmtDate, fmtDateTime, fmtNumber, fmtScore } from '../utils/format';

const TABS = ['Overview', 'Characters & Staff', 'Episodes', 'Relations', 'Similar', 'References'] as const;
type Tab = (typeof TABS)[number];

const LIBRARY_STATUSES: LibraryStatus[] = ['Plan to Watch', 'Watching', 'Completed', 'On Hold', 'Dropped'];

const RELATION_ORDER = ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SPIN_OFF', 'CHARACTER', 'ALTERNATIVE', 'ALTERNATIVE_TIMELINE', 'COMPILATION', 'SOURCE', 'CONTAINS'];

export function AnimeDetailPage() {
  const { slug } = useParams();
  const { ready, settings, personal, updatePersonal, collections, createCollection, toggleInCollection, dataVersion } = useApp();
  const [tab, setTab] = useState<Tab>('Overview');
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [playingTrailer, setPlayingTrailer] = useState(false);
  const [copied, setCopied] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [reportState, setReportState] = useState<'idle' | 'copied'>('idle');

  const anime = useMemo(() => {
    if (!slug) return undefined;
    return dataStore.bySlug.get(slug) || (/\d+/.test(slug) ? dataStore.byId.get(Number(slug)) : undefined);
  }, [slug, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.title = anime ? `${anime.title} — ANIVERSE` : 'ANIVERSE — Every Story. Every World. Every Anime.';
    const meta = document.querySelector('meta[name="description"]');
    if (meta && anime) meta.setAttribute('content', `${anime.title}: ${anime.shortOverview} Explore characters, staff, relations, watch order and similar anime on ANIVERSE.`);
    return () => { document.title = 'ANIVERSE — Every Story. Every World. Every Anime.'; };
  }, [anime]);

  useEffect(() => {
    if (!anime) return;
    let cancelled = false;
    setDetailLoading(true);
    dataStore.getDetail(anime.id).then((d) => { if (!cancelled) { setDetail(d); setDetailLoading(false); } });
    return () => { cancelled = true; };
  }, [anime]);

  const similar = useMemo(() => (anime ? similarAnime(anime, 12) : []), [anime]);
  const franchise = anime ? dataStore.franchiseForAnime(anime.id) : undefined;
  const entry = anime ? personal[anime.id] : undefined;

  if (!ready) {
    return (
      <div className="pb-16" aria-busy="true">
        <div className="skeleton h-[380px] w-full" />
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8"><div className="skeleton -mt-24 h-64 w-44 rounded-3xl" /></div>
      </div>
    );
  }

  if (!anime) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <h1 className="font-display text-3xl font-black">This title drifted out of the archive</h1>
        <p className="mt-3 text-muted">We couldn't find “{slug}” in the current index. It may have been renamed in the latest sync.</p>
        <Link to="/library" className="btn-primary mt-6 inline-block rounded-full px-6 py-3 font-bold">Browse the Library</Link>
      </div>
    );
  }

  const relationLabels = dataStore.meta?.taxonomy.relationLabels || {};
  const labelFor = (r: string) => relationLabels[r] || r.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
  const allRelations = detail?.relations ?? anime.relations ?? [];
  const allExternalLinks = detail?.externalLinks ?? anime.externalLinks ?? [];
  const fullDescription = detail?.description ?? anime.description ?? '';
  const groupedRelations = RELATION_ORDER
    .map((rel) => ({ rel, items: allRelations.filter((r) => r.relation === rel) }))
    .filter((g) => g.items.length > 0);
  const otherRelations = allRelations.filter((r) => !RELATION_ORDER.includes(r.relation));
  if (otherRelations.length) groupedRelations.push({ rel: 'OTHER', items: otherRelations });

  const isFutureConfirmed = anime.startDate && anime.startDatePrecision === 'day' && new Date(`${anime.startDate}T00:00:00`).getTime() > Date.now();
  const watched = entry?.watchedEpisodes || 0;
  const progress = anime.episodes ? Math.min(100, Math.round((watched / anime.episodes) * 100)) : null;

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard unavailable */ }
  };

  const copyReport = async () => {
    const report = { anime: anime.title, aniverseId: anime.id, slug: anime.slug, sourceUrl: anime.siteUrl, issue: 'Describe the inaccuracy here before submitting to the ANIVERSE repository.', generatedAt: new Date().toISOString() };
    try { await navigator.clipboard.writeText(JSON.stringify(report, null, 2)); setReportState('copied'); setTimeout(() => setReportState('idle'), 2500); } catch { setReportState('idle'); }
  };

  const createAndAdd = () => {
    const name = newCollectionName.trim();
    if (!name) return;
    const col = createCollection(name);
    toggleInCollection(col.id, anime.id);
    setNewCollectionName('');
  };

  const facts: { icon: typeof CalendarDays; label: string; value: React.ReactNode }[] = [
    { icon: CalendarDays, label: 'Released', value: anime.startDate ? fmtDate(anime.startDate) : (anime.year ? `${anime.season ? `${anime.season} ` : ''}${anime.year}` : 'TBA') },
    { icon: Layers3, label: 'Format', value: anime.format },
    { icon: MonitorPlay, label: 'Episodes', value: anime.episodes ? `${anime.episodes}${anime.duration ? ` · ~${anime.duration} min each` : ''}` : 'TBA' },
    { icon: BookOpen, label: 'Source', value: anime.source },
    { icon: Users, label: 'Demographic', value: anime.demographic },
    { icon: Globe2, label: 'Origin', value: anime.country === 'JP' ? 'Japan' : anime.country },
  ];

  return (
    <div className="pb-16">
      {/* BANNER */}
      <section className="relative" aria-label={`${anime.title} banner`}>
        <div className="relative h-[340px] overflow-hidden sm:h-[440px]">
          <Artwork src={anime.banner || anime.cover} title={anime.title} color={anime.coverColor} eager className="h-full w-full object-cover object-top" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080910] via-[#080910]/35 to-[#080910]/20" aria-hidden />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080910]/70 via-transparent to-transparent" aria-hidden />
        </div>
      </section>

      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative z-10 -mt-36 sm:-mt-44">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="w-40 shrink-0 overflow-hidden rounded-3xl shadow-poster ring-1 ring-white/20 sm:w-52">
              <div className="aspect-[2/3]"><Artwork src={anime.cover} title={anime.title} color={anime.coverColor} eager className="h-full w-full object-cover" /></div>
            </motion.div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={anime.status} />
                <RatingBadge score={anime.averageScore} />
                <span className="inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[11px] font-semibold text-white/85 backdrop-blur"><BadgeCheck className="h-3.5 w-3.5 text-electric" aria-hidden />{anime.statusDetail}</span>
                {anime.isAdult && <span className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-bold text-white">18+ Metadata</span>}
              </div>
              <h1 className="font-display mt-2 text-3xl font-black leading-tight tracking-tight text-mist sm:text-5xl">{anime.title}</h1>
              <p className="mt-1 text-sm text-muted">{[anime.titles.romaji, anime.titles.native].filter(Boolean).join(' · ')}</p>
              {anime.titles.synonyms.length > 0 && (
                <p className="mt-2 line-clamp-2 max-w-3xl text-xs text-muted"><span className="font-semibold text-slate-300">Also known as:</span> {anime.titles.synonyms.join(' · ')}</p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button type="button" onClick={copyLink} className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-4 py-2 text-sm font-semibold text-mist transition hover:border-brand hover:text-electric">
                  {copied ? <Check className="h-4 w-4 text-emerald-400" aria-hidden /> : <Share2 className="h-4 w-4" aria-hidden />} {copied ? 'Link copied' : 'Share'}
                </button>
                <a href={anime.trailer ? `https://www.youtube.com/watch?v=${anime.trailer.id}` : anime.siteUrl} target="_blank" rel="noreferrer" className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold">
                  <Play className="h-4 w-4 fill-white" aria-hidden /> {anime.trailer ? 'Watch Trailer' : 'Official Listing'}
                </a>
                {franchise && (
                  <Link to={`/franchise/${franchise.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-4 py-2 text-sm font-semibold text-mist transition hover:border-brand hover:text-electric">
                    Franchise & Watch Order <ChevronRight className="h-4 w-4" aria-hidden />
                  </Link>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:pb-1" aria-label="Community statistics">
              {[
                { label: 'Rating', value: fmtScore(anime.averageScore), icon: Star },
                { label: 'Popularity', value: fmtNumber(anime.popularity), icon: Hash },
                { label: 'Favourites', value: fmtNumber(anime.favourites), icon: Users },
              ].map((s) => (
                <div key={s.label} className="rounded-2xl border border-line bg-panel/70 px-3 py-2.5 text-center backdrop-blur">
                  <s.icon className="mx-auto h-4 w-4 text-electric" aria-hidden />
                  <p className="font-display mt-1 text-base font-black text-mist">{s.value}</p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">{s.label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {anime.isAdult && (
          <div className="mt-6 flex gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-100" role="note">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p>This catalog entry is metadata for an adult-rated (18+) work. ANIVERSE displays it for encyclopedic completeness only when you enable adult titles in settings, and never links to or hosts adult content.</p>
          </div>
        )}

        {isFutureConfirmed && anime.startDate && (
          <section className="mt-6 rounded-3xl border border-line bg-panel/60 p-5" aria-label="Release countdown">
            <div className="flex flex-wrap items-center gap-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-electric">Premieres {fmtDate(anime.startDate)}</p>
                <p className="font-display mt-1 text-xl font-bold text-mist">Countdown to {anime.title}</p>
              </div>
              <CountdownTimer targetIso={anime.startDate} />
            </div>
          </section>
        )}

        {/* ACTION + PERSONAL PANEL */}
        <section className="mt-6 grid gap-4 lg:grid-cols-[1fr_360px]" aria-label="Your universe controls">
          <div className="rounded-3xl border border-line bg-panel/50 p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Short overview <span className="normal-case">(spoiler-free, metadata-based)</span></p>
            <p className="mt-2 text-[15px] leading-relaxed text-slate-200">{anime.shortOverview}</p>
            <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Genres and themes">
              {anime.genres.map((g) => <Link key={g} to={`/library?genre=${encodeURIComponent(g)}`} className="rounded-full bg-brand/20 px-3 py-1 text-xs font-semibold text-violet-200 ring-1 ring-brand/40 transition hover:bg-brand/35">{g}</Link>)}
              {anime.themes.filter((t) => !anime.genres.includes(t)).slice(0, 8).map((t) => <Link key={t} to={`/library?themes=${encodeURIComponent(t)}`} className="rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 ring-1 ring-line transition hover:text-electric">{t}</Link>)}
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {facts.map((f) => (
                <div key={f.label} className="rounded-2xl bg-black/25 px-3.5 py-3 ring-1 ring-white/5">
                  <f.icon className="h-4 w-4 text-electric" aria-hidden />
                  <p className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">{f.label}</p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-mist" title={String(f.value)}>{f.value}</p>
                </div>
              ))}
              <div className="rounded-2xl bg-black/25 px-3.5 py-3 ring-1 ring-white/5">
                <Building2 className="h-4 w-4 text-electric" aria-hidden />
                <p className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">Studio</p>
                <p className="mt-0.5 text-sm font-semibold text-mist">
                  {anime.studios.length ? anime.studios.map((s, i) => (
                    <span key={s}>{i > 0 && ' / '}<Link to={`/studio/${s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`} className="hover:text-electric hover:underline">{s}</Link></span>
                  )) : 'Unknown'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-line bg-panel/50 p-5">
            <p className="flex items-center gap-2 text-sm font-bold text-mist"><Clock3 className="h-4 w-4 text-electric" aria-hidden /> My Universe</p>
            <p className="mt-1 text-xs text-muted">Stored privately on this device. No account needed.</p>

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-muted">List status</p>
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Personal list status">
              {LIBRARY_STATUSES.map((s) => (
                <button key={s} type="button" aria-pressed={entry?.status === s} onClick={() => updatePersonal(anime.id, { status: entry?.status === s ? undefined : s })} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${entry?.status === s ? 'bg-brand text-white' : 'bg-white/5 text-muted ring-1 ring-line hover:text-mist'}`}>{s}</button>
              ))}
            </div>

            <label htmlFor="personal-rating" className="mt-4 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted">
              <span>Your rating</span><span className="normal-case text-amber-300">{entry?.rating ? `${entry.rating.toFixed(1)} / 10` : 'Not rated'}</span>
            </label>
            <input id="personal-rating" type="range" min={0} max={10} step={0.5} value={entry?.rating || 0} onChange={(e) => updatePersonal(anime.id, { rating: Number(e.target.value) || undefined })} className="mt-1.5 w-full" />

            {anime.episodes != null && (
              <div className="mt-3">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted">
                  <span>Episodes watched</span><span className="normal-case text-mist">{watched} / {anime.episodes}{progress != null ? ` · ${progress}%` : ''}</span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button type="button" onClick={() => updatePersonal(anime.id, { watchedEpisodes: Math.max(0, watched - 1) })} className="h-9 w-9 rounded-xl border border-line text-mist hover:border-brand" aria-label="Decrease watched episodes">−</button>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-black/40" role="progressbar" aria-valuenow={progress || 0} aria-valuemin={0} aria-valuemax={100} aria-label="Watch progress">
                    <div className="h-full rounded-full bg-gradient-to-r from-brand to-electric transition-all" style={{ width: `${progress || 0}%` }} />
                  </div>
                  <button type="button" onClick={() => updatePersonal(anime.id, { watchedEpisodes: Math.min(anime.episodes as number, watched + 1) })} className="h-9 w-9 rounded-xl border border-line text-mist hover:border-brand" aria-label="Increase watched episodes">+</button>
                </div>
              </div>
            )}

            <label htmlFor="personal-notes" className="mt-4 block text-xs font-bold uppercase tracking-wider text-muted">Private notes</label>
            <textarea id="personal-notes" value={entry?.notes || ''} onChange={(e) => updatePersonal(anime.id, { notes: e.target.value })} rows={3} placeholder="Your thoughts, rewatch plans, favourite arcs…" className="mt-1.5 w-full rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-muted">Collections</p>
            <div className="mt-2 space-y-1.5">
              {collections.map((c) => {
                const inside = c.animeIds.includes(anime.id);
                return (
                  <button key={c.id} type="button" onClick={() => toggleInCollection(c.id, anime.id)} aria-pressed={inside} className="flex w-full items-center justify-between rounded-xl bg-black/25 px-3 py-2 text-left text-sm text-mist ring-1 ring-white/5 transition hover:ring-brand/50">
                    <span className="truncate">{c.name}</span>
                    <span className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${inside ? 'bg-brand text-white' : 'bg-white/10 text-muted'}`}>{inside ? 'Added' : 'Add'}</span>
                  </button>
                );
              })}
              {collections.length === 0 && <p className="text-xs text-muted">No collections yet — create one below or in My Universe.</p>}
            </div>
            <div className="mt-2 flex gap-2">
              <input value={newCollectionName} onChange={(e) => setNewCollectionName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') createAndAdd(); }} placeholder="New collection name" aria-label="New collection name" className="min-w-0 flex-1 rounded-xl border border-line bg-black/30 px-3 py-2 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
              <button type="button" onClick={createAndAdd} className="btn-primary shrink-0 rounded-xl px-3.5 py-2 text-sm font-bold">Create & add</button>
            </div>
          </div>
        </section>

        {/* TABS */}
        <div className="mt-8" role="tablist" aria-label="Anime sections">
          <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`relative shrink-0 rounded-t-xl px-4 py-3 text-sm font-semibold transition ${tab === t ? 'text-electric' : 'text-muted hover:text-mist'}`}>
                {t}
                {tab === t && <motion.span layoutId="tab-underline" className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-gradient-to-r from-brand to-electric" aria-hidden />}
              </button>
            ))}
          </div>

          <div className="pt-6">
            {tab === 'Overview' && (
              <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
                <section aria-label="Synopsis">
                  <h2 className="font-display text-xl font-bold text-mist">Synopsis</h2>
                  {fullDescription ? (
                    <div className="mt-3 space-y-4 text-[15px] leading-relaxed text-slate-200">
                      {fullDescription.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-muted">No synopsis is available from the source record for this title yet. The short overview above is generated strictly from verified metadata fields.</p>
                  )}
                  <p className="mt-4 text-xs text-muted">Synopsis text is provided by {anime.provenance.source} via its public API. ANIVERSE avoids major spoilers in its own summaries.</p>
                  <h3 className="font-display mt-8 text-lg font-bold text-mist">Production facts</h3>
                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    {[
                      ['Japanese title', anime.titles.native || '—'],
                      ['Romaji title', anime.titles.romaji || '—'],
                      ['Season', anime.season && anime.year ? `${anime.season} ${anime.year}` : '—'],
                      ['Start date', anime.startDate ? fmtDate(anime.startDate) : 'Unannounced'],
                      ['End date', anime.endDate ? fmtDate(anime.endDate) : '—'],
                      ['Content rating', anime.isAdult ? 'Adult (18+)' : 'General / Teen (see source listing)'],
                      ['Mean community score', anime.meanScore != null ? `${fmtScore(anime.meanScore)} / 10` : '—'],
                      ['Last source check', fmtDateTime(anime.provenance.checkedAt)],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-2xl bg-panel/60 px-4 py-3 ring-1 ring-white/5">
                        <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{k}</dt>
                        <dd className="mt-0.5 font-semibold text-mist">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
                <aside aria-label="Trailer">
                  <h2 className="font-display text-xl font-bold text-mist">Trailer</h2>
                  {anime.trailer ? (
                    playingTrailer ? (
                      <div className="mt-3 aspect-video overflow-hidden rounded-2xl ring-1 ring-white/10">
                        <iframe title={`${anime.title} trailer`} src={`https://www.youtube-nocookie.com/embed/${anime.trailer.id}?autoplay=1&rel=0`} className="h-full w-full" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
                      </div>
                    ) : (
                      <button type="button" onClick={() => setPlayingTrailer(true)} className="group relative mt-3 block aspect-video w-full overflow-hidden rounded-2xl ring-1 ring-white/10" aria-label={`Play ${anime.title} trailer`}>
                        <Artwork src={anime.trailer.thumbnail || anime.banner || anime.cover} title={anime.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                        <span className="absolute inset-0 bg-black/35 transition group-hover:bg-black/20" aria-hidden />
                        <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-brand/90 shadow-glow transition group-hover:scale-110" aria-hidden>
                          <Play className="ml-1 h-7 w-7 fill-white text-white" />
                        </span>
                      </button>
                    )
                  ) : (
                    <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">No official trailer is linked in the source record.</p>
                  )}
                  {anime.nextAiringEpisode && (
                    <div className="mt-4 rounded-2xl border border-line bg-panel/60 p-4 text-sm">
                      <p className="font-bold text-mist">Next episode</p>
                      <p className="mt-1 text-muted">Episode {anime.nextAiringEpisode.episode} · {fmtDateTime(new Date(anime.nextAiringEpisode.airingAt * 1000).toISOString())} (source timezone)</p>
                    </div>
                  )}
                  <div className="mt-4">
                    <SkyNeighbours animeId={anime.id} />
                  </div>
                </aside>
              </div>
            )}

            {tab === 'Characters & Staff' && (
              <section aria-label="Characters and staff">
                {detailLoading ? (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
                    {Array.from({ length: 8 }).map((_, i) => <div key={i}><div className="skeleton aspect-square rounded-2xl" /><div className="skeleton mt-2 h-4 w-3/4 rounded" /></div>)}
                  </div>
                ) : !detail || (detail.characters.length === 0 && detail.staff.length === 0) ? (
                  <div className="rounded-3xl border border-dashed border-line px-6 py-12 text-center">
                    <p className="font-display text-lg font-bold text-mist">Detailed cast & crew not enriched for this title</p>
                    <p className="mx-auto mt-2 max-w-lg text-sm text-muted">ANIVERSE enriches characters, voice actors and staff for priority titles during each sync. This title's detail record will appear here once enriched, or you can view the full cast at the source.</p>
                    <a href={anime.siteUrl} target="_blank" rel="noreferrer" className="btn-primary mt-4 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold">View source listing <ExternalLink className="h-4 w-4" aria-hidden /></a>
                  </div>
                ) : (
                  <>
                    <h2 className="font-display text-xl font-bold text-mist">Characters</h2>
                    <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                      {detail.characters.map((c) => (
                        <article key={c.id} className="overflow-hidden rounded-2xl bg-panel/60 ring-1 ring-white/5">
                          <div className="aspect-square"><Artwork src={c.image} title={c.name} className="h-full w-full object-cover" /></div>
                          <div className="p-3">
                            <p className="truncate text-sm font-bold text-mist" title={c.name}>{c.name}</p>
                            <p className="text-xs capitalize text-muted">{c.role.toLowerCase().replace(/_/g, ' ')}{c.nativeName ? ` · ${c.nativeName}` : ''}</p>
                            {c.voiceActors[0] && <p className="mt-1.5 truncate text-xs text-slate-300">Voice: <span className="text-electric">{c.voiceActors[0].name}</span></p>}
                          </div>
                        </article>
                      ))}
                    </div>
                    {detail.staff.length > 0 && (
                      <>
                        <h2 className="font-display mt-8 text-xl font-bold text-mist">Key Staff</h2>
                        <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                          {detail.staff.map((s) => (
                            <a key={s.id} href={s.siteUrl} target="_blank" rel="noreferrer" className="group overflow-hidden rounded-2xl bg-panel/60 ring-1 ring-white/5">
                              <div className="aspect-square"><Artwork src={s.image} title={s.name} className="h-full w-full object-cover" /></div>
                              <div className="p-3">
                                <p className="truncate text-sm font-bold text-mist group-hover:text-electric" title={s.name}>{s.name}</p>
                                <p className="truncate text-xs text-muted" title={s.role}>{s.role.replace(/_/g, ' ')}</p>
                              </div>
                            </a>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                )}
              </section>
            )}

            {tab === 'Episodes' && (
              <section aria-label="Episodes">
                <h2 className="font-display text-xl font-bold text-mist">Episode Guide</h2>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
                  {anime.episodes
                    ? `${anime.episodes} episode${anime.episodes === 1 ? '' : 's'} catalogued${anime.duration ? `, averaging ~${anime.duration} minutes each` : ''}${anime.season && anime.year ? `, first released in ${anime.season} ${anime.year}` : ''}. Episode titles are not published by the public source API, so ANIVERSE lists the verified count and your own progress rather than inventing episode names.`
                    : 'Episode count has not been officially catalogued for this title yet.'}
                </p>
                {anime.nextAiringEpisode && (
                  <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-300 ring-1 ring-emerald-400/30">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" aria-hidden />
                    Episode {anime.nextAiringEpisode.episode} scheduled — {fmtDateTime(new Date(anime.nextAiringEpisode.airingAt * 1000).toISOString())}
                  </p>
                )}
                {anime.episodes != null && anime.episodes > 0 && anime.episodes <= 500 && (
                  <div className="mt-5" aria-label="Episode progress grid">
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from({ length: anime.episodes }).map((_, i) => {
                        const ep = i + 1;
                        const isWatched = ep <= watched;
                        return (
                          <button key={ep} type="button" onClick={() => updatePersonal(anime.id, { watchedEpisodes: isWatched && ep === watched ? ep - 1 : ep })} aria-pressed={isWatched} aria-label={`Episode ${ep}${isWatched ? ' watched' : ''}`} className={`flex h-9 w-9 items-center justify-center rounded-lg text-xs font-bold transition ${isWatched ? 'bg-brand text-white' : 'bg-white/5 text-muted ring-1 ring-line hover:text-mist'}`}>{ep}</button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs text-muted">Tap an episode to mark progress up to that point. Stored only on this device.</p>
                  </div>
                )}
                {anime.episodes != null && anime.episodes > 500 && (
                  <p className="mt-3 text-sm text-muted">This is a long-running series ({anime.episodes} episodes). Use the progress stepper above to track your position.</p>
                )}
              </section>
            )}

            {tab === 'Relations' && (
              <section aria-label="Related anime and franchise">
                <h2 className="font-display text-xl font-bold text-mist">How this title connects</h2>
                {franchise && (
                  <div className="mt-3 rounded-2xl border border-brand/30 bg-brand/10 p-4 text-sm text-slate-200">
                    Part of the <Link to={`/franchise/${franchise.id}`} className="font-bold text-electric hover:underline">{franchise.name}</Link> franchise ({franchise.entryCount} indexed entries).{' '}
                    {franchise.ordersDiffer ? 'Release order and chronological order differ here — the franchise page explains both, plus a recommended viewing order.' : 'The franchise page offers release-order and recommended viewing paths.'}
                  </div>
                )}
                {groupedRelations.length === 0 ? (
                  <p className="mt-3 text-sm text-muted">No relation edges are recorded for this title in the current index.</p>
                ) : (
                  groupedRelations.map((group) => (
                    <div key={group.rel} className="mt-6">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-electric">{labelFor(group.rel)}s</h3>
                      <div className="no-scrollbar -mx-1 mt-3 flex gap-4 overflow-x-auto px-1 pb-2">
                        {group.items.map((r) => {
                          const related = dataStore.byId.get(r.id);
                          if (!related) return null;
                          return <AnimeCard key={r.id} anime={related} />;
                        })}
                      </div>
                    </div>
                  ))
                )}
                <button type="button" onClick={copyReport} className="mt-6 inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs font-semibold text-muted transition hover:border-amber-400 hover:text-amber-300">
                  <Flag className="h-3.5 w-3.5" aria-hidden /> {reportState === 'copied' ? 'Report copied — paste it into a GitHub issue' : 'Flag an incorrect relationship'}
                </button>
              </section>
            )}

            {tab === 'Similar' && (
              <section aria-label="Similar anime">
                <h2 className="font-display text-xl font-bold text-mist">Similar Anime</h2>
                <p className="mt-1 text-sm text-muted">Matched on genres, themes, format, source and studio — each card explains why it was chosen.</p>
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {similar.map((hit) => (
                    <Link key={hit.anime.id} to={`/anime/${hit.anime.slug}`} className="group flex gap-3 rounded-2xl border border-line bg-panel/60 p-3 transition hover:border-brand">
                      <div className="h-28 w-20 shrink-0 overflow-hidden rounded-xl"><Artwork src={hit.anime.cover} title={hit.anime.title} color={hit.anime.coverColor} className="h-full w-full object-cover" /></div>
                      <div className="min-w-0">
                        <p className="font-display truncate text-sm font-bold text-mist group-hover:text-electric" title={hit.anime.title}>{hit.anime.title}</p>
                        <p className="mt-0.5 text-xs text-muted">{hit.anime.year || 'TBA'} · {hit.anime.format} · {fmtScore(hit.anime.averageScore)}/10</p>
                        <ul className="mt-1.5 space-y-0.5">
                          {hit.reasons.map((r) => <li key={r} className="text-xs leading-snug text-slate-300">• {r}</li>)}
                        </ul>
                      </div>
                    </Link>
                  ))}
                  {similar.length === 0 && <p className="text-sm text-muted">Not enough metadata to compute confident recommendations for this title yet.</p>}
                </div>
              </section>
            )}

            {tab === 'References' && (
              <section aria-label="References and provenance">
                <h2 className="font-display text-xl font-bold text-mist">References & Provenance</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <a href={anime.siteUrl} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-2xl border border-line bg-panel/60 px-4 py-3.5 text-sm font-semibold text-mist transition hover:border-brand hover:text-electric">
                    Source listing (AniList #{anime.id}) <ExternalLink className="h-4 w-4" aria-hidden />
                  </a>
                  {allExternalLinks.filter((l) => l.url.startsWith('https://')).map((l, i) => (
                    <a key={`${l.site}-${i}`} href={l.url} target="_blank" rel="noreferrer" className="flex items-center justify-between truncate rounded-2xl border border-line bg-panel/60 px-4 py-3.5 text-sm font-semibold text-mist transition hover:border-brand hover:text-electric">
                      <span className="truncate">{l.site}{l.type ? <span className="ml-2 text-xs font-normal text-muted">{l.type}</span> : null}</span>
                      <ExternalLink className="ml-2 h-4 w-4 shrink-0" aria-hidden />
                    </a>
                  ))}
                </div>
                <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
                  <div className="rounded-2xl bg-panel/60 px-4 py-3 ring-1 ring-white/5"><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Data source</dt><dd className="mt-0.5 font-semibold text-mist">{anime.provenance.source}</dd></div>
                  <div className="rounded-2xl bg-panel/60 px-4 py-3 ring-1 ring-white/5"><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Last checked</dt><dd className="mt-0.5 font-semibold text-mist">{fmtDateTime(anime.provenance.checkedAt)}</dd></div>
                  <div className="rounded-2xl bg-panel/60 px-4 py-3 ring-1 ring-white/5"><dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Source updated</dt><dd className="mt-0.5 font-semibold text-mist">{fmtDateTime(anime.lastUpdatedAt)}</dd></div>
                </dl>
                <p className="mt-4 max-w-3xl text-xs leading-relaxed text-muted">Cover and banner artwork is served by the AniList CDN for identification. Copyright remains with the respective rights holders; ANIVERSE does not redistribute artwork files. See the About page for full attribution.</p>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
