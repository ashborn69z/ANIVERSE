import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Play, Pause, ChevronRight, Sparkles, Dices, Star, TrendingUp, CalendarClock, Trophy, Gem, History, Clapperboard, Shuffle, WandSparkles, Telescope } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Anime } from '../types/aniverse';
import { AnimeCard, RatingBadge, StatusPill } from '../components/AnimeCard';
import { Carousel, SectionSkeleton } from '../components/Carousel';
import { Artwork } from '../components/Artwork';
import { fmtNumber } from '../utils/format';

// Fixed scatter for the Sky teaser — deterministic so it never shifts on render.
const SKY_DOTS: [number, number, number, number][] = [
  [12, 22, 3, 0.9], [22, 68, 2, 0.6], [31, 38, 2, 0.7], [44, 78, 3, 0.5], [52, 18, 2, 0.8],
  [63, 54, 2, 0.6], [71, 30, 3, 0.9], [78, 72, 2, 0.55], [84, 44, 2, 0.75], [90, 20, 2, 0.5],
  [8, 48, 2, 0.5], [37, 86, 2, 0.45], [58, 88, 3, 0.6], [68, 10, 2, 0.7], [95, 62, 2, 0.45],
];

const byPop = (a: Anime, b: Anime) => b.popularity - a.popularity;
const byScore = (a: Anime, b: Anime) => (b.averageScore || 0) - (a.averageScore || 0) || b.popularity - a.popularity;

function useHero(base: Anime[]) {
  const featured = useMemo(() => {
    const ids = dataStore.meta?.featuredIds || [];
    const fromMeta = ids.map((id) => dataStore.byId.get(id)).filter((a): a is Anime => Boolean(a && a.banner));
    if (fromMeta.length >= 4) return fromMeta.slice(0, 8);
    return [...base].filter((a) => a.banner && (a.averageScore || 0) >= 80).sort(byPop).slice(0, 8);
  }, [base]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || featured.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % featured.length), 6500);
    return () => clearInterval(t);
  }, [paused, featured.length]);
  return { featured, index, setIndex, paused, setPaused };
}

export function Home() {
  const { ready, settings, personal, dataVersion } = useApp();
  const [randomSeed, setRandomSeed] = useState(0);

  const catalog = useMemo(() => dataStore.publicCatalog(settings.showAdult), [ready, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const { featured, index, setIndex, paused, setPaused } = useHero(catalog);
  const hero = featured[index % Math.max(featured.length, 1)];

  const sections = useMemo(() => {
    if (!catalog.length) return null;
    const pick = (pred: (a: Anime) => boolean, sort: (a: Anime, b: Anime) => number, limit = 18) =>
      catalog.filter(pred).sort(sort).slice(0, limit);
    const editorialById = new Map((dataStore.editorial || []).map((c) => [c.id, c]));
    const fromIds = (ids: number[] | undefined) => dataStore.byIds(ids || []).filter((a) => settings.showAdult || !a.isAdult);
    const now = new Date();
    const seasonYear = now.getFullYear();
    const sequelIdSet = new Set<number>(dataStore.meta?.sequelIds || []);

    const personalGenres = new Map<string, number>();
    for (const [idStr, entry] of Object.entries(personal)) {
      const anime = dataStore.byId.get(Number(idStr));
      if (!anime) continue;
      const weight = entry.status === 'Completed' ? 3 : entry.status === 'Watching' ? 2 : 1;
      for (const g of anime.genres) personalGenres.set(g, (personalGenres.get(g) || 0) + weight);
    }
    const topPersonalGenres = [...personalGenres.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);
    const recommended = topPersonalGenres.length
      ? pick((a) => a.genres.some((g) => topPersonalGenres.includes(g)) && !personal[a.id], byScore)
      : pick((a) => (a.averageScore || 0) >= 82 && a.popularity > 120000, byPop);

    return {
      airing: pick((a) => a.status === 'Airing', byPop),
      upcoming: pick((a) => a.status === 'Upcoming', (a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999')) || b.popularity - a.popularity),
      announced: pick((a) => a.status === 'Upcoming', (a, b) => String(b.lastUpdatedAt || '').localeCompare(String(a.lastUpdatedAt || ''))),
      popular: pick(() => true, byPop),
      rated: pick((a) => a.averageScore != null && a.popularity > 8000, byScore),
      hidden: fromIds(editorialById.get('hidden-masterpieces')?.ids),
      completed: pick((a) => a.status === 'Completed' && Boolean(a.endDate), (a, b) => String(b.endDate).localeCompare(String(a.endDate || ''))),
      recentlyAdded: pick(() => true, (a, b) => String(b.lastUpdatedAt || '').localeCompare(String(a.lastUpdatedAt || ''))),
      trending: pick((a) => a.trending > 0, (a, b) => b.trending - a.trending),
      classics: pick((a) => (a.year || 9999) <= 2009 && (a.averageScore || 0) >= 78, byPop),
      movies: pick((a) => a.format === 'Movie', byScore),
      sequels: pick((a) => sequelIdSet.has(a.id) || (a.relations || []).some((r) => r.relation === 'SEQUEL'), (a, b) => (b.year || 0) - (a.year || 0)),
      adaptations: pick((a) => a.status === 'Upcoming' && a.source !== 'Original' && a.source !== 'Unknown', byPop),
      recommended,
      seasonNow: pick((a) => a.year === seasonYear && a.status === 'Airing', byPop),
    };
  }, [catalog, personal, settings.showAdult]);

  const randomPicks = useMemo(() => {
    if (!catalog.length) return [];
    void randomSeed;
    const shuffled = [...catalog].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, 14);
  }, [catalog, randomSeed]);

  if (!ready) {
    return (
      <div className="space-y-10 py-8">
        <div className="skeleton mx-4 h-[420px] rounded-3xl sm:mx-6 lg:mx-auto lg:max-w-7xl" aria-label="Loading featured anime" />
        <SectionSkeleton />
        <SectionSkeleton />
      </div>
    );
  }

  if (!catalog.length) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-24 text-center">
        <Sparkles className="mx-auto h-10 w-10 text-electric" aria-hidden />
        <h1 className="font-display mt-4 text-3xl font-black">The archive is calibrating…</h1>
        <p className="mt-3 text-muted">ANIVERSE could not load its dataset. If you are self-hosting, run <code className="rounded bg-white/10 px-1.5 py-0.5">npm run sync</code> to generate <code className="rounded bg-white/10 px-1.5 py-0.5">public/data/</code>, or check the Data Status page.</p>
        <Link to="/data-status" className="btn-primary mt-6 inline-block rounded-full px-6 py-3 font-semibold">View data status</Link>
      </div>
    );
  }

  const stats = dataStore.meta?.stats;
  const genres = (dataStore.meta?.genres || []).slice(0, 12);
  const topStudios = [...dataStore.studios].filter((s) => s.animeIds.length >= 3).sort((a, b) => b.animeIds.length - a.animeIds.length).slice(0, 12);
  const decades = (dataStore.meta?.decades || []).filter((d) => d.count >= 5);

  return (
    <div className="space-y-12 pb-4">
      {/* CINEMATIC HERO */}
      {hero && (
        <section className="relative overflow-hidden" aria-label="Featured anime">
          <div className="relative h-[560px] sm:h-[520px]">
            <AnimatePresence mode="popLayout">
              <motion.div
                key={hero.id}
                initial={{ opacity: 0, scale: 1.04 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9 }}
                className="absolute inset-0"
              >
                <Artwork src={hero.banner || hero.cover} title={hero.title} color={hero.coverColor} eager className="h-full w-full object-cover object-top" />
              </motion.div>
            </AnimatePresence>
            <div className="absolute inset-0 bg-gradient-to-t from-[#080910] via-[#080910]/45 to-transparent" aria-hidden />
            <div className="absolute inset-0 bg-gradient-to-r from-[#080910]/85 via-transparent to-transparent" aria-hidden />
            <div className="relative z-10 mx-auto flex h-full w-full max-w-7xl flex-col justify-end px-4 pb-10 sm:px-6 lg:px-8">
              <AnimatePresence mode="wait">
                <motion.div key={hero.id} initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45 }} className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-electric backdrop-blur">Featured</span>
                    <StatusPill status={hero.status} />
                    <RatingBadge score={hero.averageScore} />
                    <span className="text-xs font-medium text-white/70">{hero.year || 'TBA'} · {hero.format} · {hero.episodes ? `${hero.episodes} episodes` : 'Episode count TBA'}</span>
                  </div>
                  <h1 className="font-display mt-3 text-4xl font-black leading-[1.02] tracking-tight text-white drop-shadow-lg sm:text-6xl">{hero.title}</h1>
                  {(hero.titles.romaji || hero.titles.native) && <p className="mt-1 text-sm text-white/70">{hero.titles.romaji} {hero.titles.native ? `· ${hero.titles.native}` : ''}</p>}
                  <p className="mt-3 line-clamp-3 max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">{hero.shortOverview}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {hero.genres.slice(0, 4).map((g) => <Link key={g} to={`/library?genre=${encodeURIComponent(g)}`} className="rounded-full border border-white/25 bg-black/30 px-2.5 py-1 text-xs font-medium text-white backdrop-blur hover:border-electric">{g}</Link>)}
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <Link to={`/anime/${hero.slug}`} className="btn-primary inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold">
                      <Play className="h-4 w-4 fill-white" aria-hidden /> View Details
                    </Link>
                    <Link to="/library" className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-6 py-3 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20">
                      Explore Anime <ChevronRight className="h-4 w-4" aria-hidden />
                    </Link>
                    <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} aria-label={paused ? 'Resume hero rotation' : 'Pause hero rotation'} className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-black/30 text-white backdrop-blur transition hover:bg-black/50">
                      {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
                    </button>
                  </div>
                </motion.div>
              </AnimatePresence>
              <div className="mt-6 flex items-center gap-2" role="tablist" aria-label="Featured anime selector">
                {featured.map((f, i) => (
                  <button key={f.id} type="button" role="tab" aria-selected={i === index} aria-label={`Feature ${f.title}`} onClick={() => setIndex(i)} className={`h-1.5 rounded-full transition-all ${i === index ? 'w-10 bg-electric' : 'w-5 bg-white/35 hover:bg-white/60'}`} />
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* THE SKY */}
      <section className="mx-auto mt-10 w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="The Sky">
          <Link
            to="/sky"
            className="group relative block overflow-hidden rounded-3xl border border-brand/40 bg-[#05060c] p-6 transition hover:border-electric/70 hover:shadow-glow sm:p-10"
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-80"
              aria-hidden
              style={{ background: 'radial-gradient(680px 320px at 85% 0%, #38BDF81f, transparent), radial-gradient(560px 300px at 5% 100%, #A855F71f, transparent)' }}
            />
            <div className="pointer-events-none absolute inset-0" aria-hidden>
              {SKY_DOTS.map(([x, y, size, alpha], i) => (
                <span
                  key={i}
                  className="absolute rounded-full bg-white"
                  style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, opacity: alpha, boxShadow: '0 0 7px rgba(226,240,255,0.75)' }}
                />
              ))}
            </div>
            <div className="relative max-w-2xl">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-electric">
                <Telescope className="h-3.5 w-3.5" aria-hidden /> New · The Sky
              </p>
              <h2 className="font-display mt-2 text-2xl font-black tracking-tight text-mist sm:text-3xl">
                Every anime is a star. The map is the medium.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {dataStore.publicCatalog(false).length.toLocaleString() || '8,600'} titles placed by their DNA — genres, themes,
                studio and era — with constellations discovered from the catalogue itself. Draw your own and share it as a link,
                see your library as territory, or route a path between any two stars.
              </p>
              <span className="btn-primary mt-4 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold">
                Enter the sky <ChevronRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden />
              </span>
            </div>
          </Link>
        </section>

      {/* STATS BAND */}
      {stats && (
        <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Archive statistics">
          <div className="glass grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-line sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Titles indexed', value: stats.publicIndexed },
              { label: 'Upcoming', value: stats.upcoming },
              { label: 'Airing now', value: stats.airing },
              { label: 'Studios', value: stats.studios },
              { label: 'Franchises', value: stats.franchises },
              { label: 'Movies', value: stats.movies },
            ].map((s) => (
              <div key={s.label} className="bg-panel/40 px-4 py-4 text-center">
                <p className="font-display text-2xl font-black text-mist">{fmtNumber(s.value)}</p>
                <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{s.label}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {sections && (
        <>
          <Carousel title="Currently Airing" subtitle="On screens right now — updated from source metadata" viewAllTo="/library?status=Airing">
            {sections.airing.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Upcoming Anime" subtitle="Announced and confirmed productions" viewAllTo="/upcoming">
            {sections.upcoming.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Trending This Season" subtitle="What the community is watching most right now" viewAllTo="/library?sort=popularity">
            {sections.trending.map((a, i) => <AnimeCard key={a.id} anime={a} rank={i + 1} />)}
          </Carousel>

          <Carousel title="Most Popular" subtitle="All-time community favourites by engagement" viewAllTo="/library?sort=popularity">
            {sections.popular.map((a, i) => <AnimeCard key={a.id} anime={a} rank={i < 10 ? i + 1 : undefined} />)}
          </Carousel>

          <Carousel title="Highest Rated" subtitle="Top average scores among widely tracked titles" viewAllTo="/library?sort=rating">
            {sections.rated.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Hidden Masterpieces" subtitle="Editorial picks: acclaimed but comparatively undiscovered" viewAllTo="/discovery">
            {sections.hidden.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Legendary Classics" subtitle="Foundational works from anime's golden eras" viewAllTo="/library?decade=1990s">
            {sections.classics.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Anime Movies" subtitle="Feature films, from classics to modern epics" viewAllTo="/library?format=Movie&sort=rating">
            {sections.movies.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Recently Completed" subtitle="Finished runs, newest first" viewAllTo="/library?status=Completed&sort=newest">
            {sections.completed.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Recently Announced" subtitle="Upcoming productions refreshed in the latest sync" viewAllTo="/upcoming">
            {sections.announced.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Latest Sequels" subtitle="Newest entries in ongoing franchises" viewAllTo="/franchises">
            {sections.sequels.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <Carousel title="Upcoming Adaptations" subtitle="Manga, light novel and game adaptations on the horizon" viewAllTo="/upcoming">
            {sections.adaptations.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Recommended for you">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display flex items-center gap-2 text-xl font-bold text-mist sm:text-2xl"><WandSparkles className="h-5 w-5 text-electric" aria-hidden /> Recommended For You</h2>
                <p className="mt-0.5 text-sm text-muted">{Object.keys(personal).length ? 'Based on genres in your personal universe — stored only on this device.' : 'Highly rated, widely loved starting points until you build your universe.'}</p>
              </div>
              <Link to="/my-universe" className="hidden shrink-0 items-center gap-1 text-sm font-medium text-electric hover:underline sm:inline-flex">My Universe <ChevronRight className="h-4 w-4" aria-hidden /></Link>
            </div>
            <div className="no-scrollbar -mx-4 mt-3 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
              {sections.recommended.map((a) => <AnimeCard key={a.id} anime={a} />)}
            </div>
          </section>

          <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Random discovery">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display flex items-center gap-2 text-xl font-bold text-mist sm:text-2xl"><Dices className="h-5 w-5 text-neon" aria-hidden /> Random Discovery</h2>
                <p className="mt-0.5 text-sm text-muted">A shuffled shelf from the full archive. Reshuffle for a new constellation.</p>
              </div>
              <button type="button" onClick={() => setRandomSeed((s) => s + 1)} className="btn-primary inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold">
                <Shuffle className="h-4 w-4" aria-hidden /> Reshuffle
              </button>
            </div>
            <div className="no-scrollbar -mx-4 mt-3 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
              {randomPicks.map((a) => <AnimeCard key={`${a.id}-${randomSeed}`} anime={a} />)}
            </div>
          </section>

          <Carousel title="Recently Added to ANIVERSE" subtitle="Records refreshed by the latest automated sync" viewAllTo="/library?sort=recentlyAdded">
            {sections.recentlyAdded.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>

          {/* EXPLORE BY GENRE */}
          <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Explore by genre">
            <h2 className="font-display text-xl font-bold text-mist sm:text-2xl">Explore by Genre</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {genres.map((g) => {
                const sample = catalog.find((a) => a.genres.includes(g.name) && a.cover);
                return (
                  <Link key={g.name} to={`/library?genre=${encodeURIComponent(g.name)}`} className="group relative overflow-hidden rounded-2xl ring-1 ring-white/10">
                    <div className="relative h-24 sm:h-28">
                      <Artwork src={sample?.banner || sample?.cover || null} title={g.name} color={sample?.coverColor} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" aria-hidden />
                      <div className="absolute bottom-0 left-0 p-3">
                        <p className="font-display text-base font-bold text-white">{g.name}</p>
                        <p className="text-xs text-white/65">{fmtNumber(g.count)} titles</p>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* EXPLORE BY STUDIO */}
          <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Explore by studio">
            <div className="flex items-end justify-between">
              <h2 className="font-display text-xl font-bold text-mist sm:text-2xl">Explore by Studio</h2>
              <Link to="/studios" className="inline-flex items-center gap-1 text-sm font-medium text-electric hover:underline">All studios <ChevronRight className="h-4 w-4" aria-hidden /></Link>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {topStudios.map((s) => (
                <Link key={s.name} to={`/studio/${s.slug}`} className="rounded-full border border-line bg-panel/70 px-4 py-2 text-sm font-medium text-mist transition hover:border-brand hover:text-electric">
                  {s.name} <span className="ml-1 text-xs text-muted">{s.animeIds.length}</span>
                </Link>
              ))}
            </div>
          </section>

          {/* EXPLORE BY DECADE */}
          <section className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="Explore by decade">
            <h2 className="font-display flex items-center gap-2 text-xl font-bold text-mist sm:text-2xl"><History className="h-5 w-5 text-electric" aria-hidden /> Explore by Decade</h2>
            <p className="mt-1 text-sm text-muted">Travel through anime history — from pioneering 1960s television to today's streaming era.</p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {decades.map((d) => (
                <Link key={d.name} to={`/library?decade=${encodeURIComponent(d.name)}`} className="group overflow-hidden rounded-2xl border border-line bg-panel/70 p-4 transition hover:border-brand">
                  <p className="font-display text-2xl font-black text-mist group-hover:text-electric">{d.name}</p>
                  <p className="mt-1 text-xs text-muted">{fmtNumber(d.count)} indexed titles</p>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-electric">Traverse <ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
                </Link>
              ))}
            </div>
          </section>

          {/* QUICK SIGNATURE CARDS */}
          <section className="mx-auto grid w-full max-w-7xl gap-4 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8" aria-label="Signature tools">
            {[
              { to: '/upcoming', icon: CalendarClock, title: 'Upcoming Command Center', text: 'Countdowns, certainty labels and a release calendar.' },
              { to: '/franchises', icon: Clapperboard, title: 'Franchise Explorer', text: 'Release, chronological and recommended watch orders.' },
              { to: '/discovery', icon: Gem, title: 'Discovery Engine', text: 'Roulette, mystery box, hidden gems and a knowledge quiz.' },
              { to: '/compare', icon: Trophy, title: 'Comparison Lab', text: 'Place any titles side by side and compare the facts.' },
            ].map((c) => (
              <Link key={c.to} to={c.to} className="group rounded-3xl border border-line bg-panel/60 p-5 transition hover:border-brand hover:bg-panel">
                <c.icon className="h-6 w-6 text-electric" aria-hidden />
                <h3 className="font-display mt-3 text-base font-bold text-mist group-hover:text-electric">{c.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{c.text}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-electric"><Star className="hidden" aria-hidden />Enter <ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
              </Link>
            ))}
          </section>

          <p className="mx-auto flex w-full max-w-7xl items-center gap-2 px-4 text-xs text-muted sm:px-6 lg:px-8">
            <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Editorial collections are labelled as such and use transparent criteria over real indexed metadata — popularity is never presented as a measure of quality.
          </p>
        </>
      )}
    </div>
  );
}
