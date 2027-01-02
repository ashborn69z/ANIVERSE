import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Dices, Gift, Gem, GraduationCap, Play, RotateCcw, ChevronRight, CheckCircle2, XCircle } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Anime } from '../types/aniverse';
import { AnimeGridCard, RatingBadge } from '../components/AnimeCard';
import { Artwork } from '../components/Artwork';
import { PageHeader, PageShell } from '../components/Layout';
import { randomFrom } from '../utils/discovery';
import { fmtScore } from '../utils/format';

function shuffle<T>(arr: T[]): T[] { return [...arr].sort(() => Math.random() - 0.5); }

function RevealCard({ anime, label }: { anime: Anime; label: string }) {
  return (
    <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} className="mx-auto w-full max-w-sm rounded-3xl border border-brand/40 bg-panel/80 p-4 text-center shadow-glow">
      <p className="text-[11px] font-black uppercase tracking-[0.2em] text-electric">{label}</p>
      <Link to={`/anime/${anime.slug}`} className="group mt-3 block">
        <span className="mx-auto block aspect-[2/3] w-44 overflow-hidden rounded-2xl ring-1 ring-white/15"><Artwork src={anime.cover} title={anime.title} color={anime.coverColor} className="h-full w-full object-cover" /></span>
        <span className="font-display mt-3 block text-xl font-black text-mist group-hover:text-electric">{anime.title}</span>
      </Link>
      <p className="mt-1 text-xs text-muted">{anime.year || 'TBA'} · {anime.format} · {fmtScore(anime.averageScore)}/10 · {anime.genres.slice(0, 3).join(', ')}</p>
      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-300">{anime.shortOverview}</p>
    </motion.div>
  );
}

function Roulette({ pool }: { pool: Anime[] }) {
  const [current, setCurrent] = useState<Anime | null>(null);
  const [spinning, setSpinning] = useState(false);
  const timer = useRef<number | null>(null);

  const spin = () => {
    if (spinning || pool.length < 2) return;
    setSpinning(true);
    const finalPick = randomFrom(pool);
    let delay = 55;
    let elapsed = 0;
    const step = () => {
      setCurrent(randomFrom(pool));
      elapsed += delay;
      delay *= 1.22;
      if (elapsed < 1800) {
        timer.current = window.setTimeout(step, delay);
      } else {
        setCurrent(finalPick);
        setSpinning(false);
      }
    };
    step();
  };

  return (
    <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Anime roulette">
      <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><Dices className="h-5 w-5 text-neon" aria-hidden /> Anime Roulette</h2>
      <p className="mt-1 text-sm text-muted">Can't decide? Let the wheel of fate choose from the full indexed catalogue.</p>
      <div className="mt-4 min-h-[300px]">
        {current ? (
          spinning ? (
            <div className="mx-auto w-44">
              <div style={{ transform: `rotate(${(Math.random() * 6 - 3).toFixed(1)}deg)` }} className="aspect-[2/3] overflow-hidden rounded-2xl ring-1 ring-white/15 transition-transform duration-100">
                <Artwork src={current.cover} title={current.title} color={current.coverColor} className="h-full w-full object-cover" />
              </div>
              <p className="mt-3 truncate text-center text-sm font-semibold text-muted" aria-live="polite">{current.title}…</p>
            </div>
          ) : (
            <RevealCard anime={current} label="The wheel has spoken" />
          )
        ) : (
          <div className="flex h-[300px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line text-center">
            <Dices className="h-10 w-10 text-muted" aria-hidden />
            <p className="max-w-xs text-sm text-muted">Your next obsession is one spin away.</p>
          </div>
        )}
      </div>
      <button type="button" onClick={spin} disabled={spinning} className="btn-primary mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold disabled:opacity-60">
        {spinning ? 'Spinning…' : <><Play className="h-4 w-4 fill-white" aria-hidden /> Spin the Roulette</>}
      </button>
    </section>
  );
}

function MysteryBox({ pool }: { pool: Anime[] }) {
  const genres = useMemo(() => (dataStore.meta?.genres || []).slice(0, 18).map((g) => g.name), []);
  const [genre, setGenre] = useState('');
  const [maxEpisodes, setMaxEpisodes] = useState(24);
  const [minScore, setMinScore] = useState(70);
  const [opened, setOpened] = useState<Anime | null>(null);
  const [matchCount, setMatchCount] = useState<number | null>(null);

  const open = () => {
    const matches = pool.filter((a) =>
      (!genre || a.genres.includes(genre)) &&
      (a.episodes == null || a.episodes <= maxEpisodes) &&
      (a.averageScore || 0) >= minScore,
    );
    setMatchCount(matches.length);
    setOpened(randomFrom(matches));
  };

  return (
    <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Anime mystery box">
      <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><Gift className="h-5 w-5 text-electric" aria-hidden /> Anime Mystery Box</h2>
      <p className="mt-1 text-sm text-muted">Set preferences, then unwrap a random matching title. No peeking.</p>
      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor="mb-genre" className="text-xs font-bold uppercase tracking-wider text-muted">Genre preference</label>
          <select id="mb-genre" value={genre} onChange={(e) => setGenre(e.target.value)} className="mt-1.5 w-full rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none">
            <option value="">Surprise me</option>
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="mb-eps" className="flex justify-between text-xs font-bold uppercase tracking-wider text-muted"><span>Max episodes</span><span className="text-electric">{maxEpisodes}+ / any under</span></label>
          <input id="mb-eps" type="range" min={1} max={100} value={maxEpisodes} onChange={(e) => setMaxEpisodes(Number(e.target.value))} className="mt-1.5 w-full" />
        </div>
        <div>
          <label htmlFor="mb-score" className="flex justify-between text-xs font-bold uppercase tracking-wider text-muted"><span>Minimum rating</span><span className="text-electric">{(minScore / 10).toFixed(1)}+</span></label>
          <input id="mb-score" type="range" min={0} max={90} step={5} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="mt-1.5 w-full" />
        </div>
      </div>
      <div className="mt-4 min-h-[120px]">
        <AnimatePresence mode="wait">
          {opened ? <RevealCard key={opened.id} anime={opened} label="Inside the box" />
            : matchCount === 0 ? <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">The box is empty — no titles match all three preferences. Loosen a constraint.</p>
            : <div className="flex h-[120px] items-center justify-center rounded-2xl border border-dashed border-line text-4xl" aria-hidden>🎁</div>}
        </AnimatePresence>
      </div>
      <button type="button" onClick={open} className="btn-primary mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold">
        <Gift className="h-4 w-4" aria-hidden /> Open the Box
      </button>
    </section>
  );
}

interface QuizQuestion { prompt: string; options: string[]; answer: string; animeSlug: string }

function buildQuiz(pool: Anime[]): QuizQuestion[] {
  const withStudio = pool.filter((a) => a.studios.length && a.year && a.genres.length >= 2 && a.popularity > 20000);
  const picks = shuffle(withStudio).slice(0, 5);
  return picks.map((a) => {
    const kind = Math.floor(Math.random() * 4);
    if (kind === 0) {
      const others = [...new Set(pool.flatMap((x) => x.studios))].filter((s) => !a.studios.includes(s));
      const opts = shuffle([a.studios[0], ...shuffle(others).slice(0, 3)]);
      return { prompt: `Which studio animated “${a.title}”?`, options: opts, answer: a.studios[0], animeSlug: a.slug };
    }
    if (kind === 1) {
      const year = a.year as number;
      const opts = shuffle([String(year), String(year - 3), String(year + 2), String(year + 5)]);
      return { prompt: `In which year did “${a.title}” first release?`, options: [...new Set(opts)], answer: String(year), animeSlug: a.slug };
    }
    if (kind === 2) {
      const others = (dataStore.meta?.genres || []).map((g) => g.name).filter((g) => !a.genres.includes(g));
      const opts = shuffle([a.genres[0], ...shuffle(others).slice(0, 3)]);
      return { prompt: `Which of these genres is catalogued for “${a.title}”?`, options: opts, answer: a.genres[0], animeSlug: a.slug };
    }
    const formats = ['TV', 'Movie', 'OVA', 'ONA', 'Special'].filter((f) => f !== a.format);
    return { prompt: `What format is “${a.title}”?`, options: shuffle([a.format, ...shuffle(formats).slice(0, 3)]), answer: a.format, animeSlug: a.slug };
  });
}

function Quiz({ pool }: { pool: Anime[] }) {
  const [round, setRound] = useState(0);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState(0);

  const start = () => { setQuestions(buildQuiz(pool)); setIndex(0); setPicked(null); setScore(0); setRound((r) => r + 1); };
  const q = questions[index];

  const choose = (option: string) => {
    if (picked) return;
    setPicked(option);
    if (option === q.answer) setScore((s) => s + 1);
  };

  return (
    <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Anime knowledge quiz" key={round}>
      <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><GraduationCap className="h-5 w-5 text-amber-300" aria-hidden /> Anime Knowledge Quiz</h2>
      <p className="mt-1 text-sm text-muted">Five questions generated from real catalogue facts — studios, years, genres and formats.</p>
      {!q ? (
        <div className="mt-4 text-center">
          <button type="button" onClick={start} className="btn-primary inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold"><Play className="h-4 w-4 fill-white" aria-hidden /> Start Quiz</button>
        </div>
      ) : (
        <div className="mt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Question {index + 1} of {questions.length} · Score {score}</p>
          <p className="mt-2 text-base font-semibold leading-relaxed text-mist">{q.prompt}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {q.options.map((o) => {
              const isAnswer = o === q.answer;
              const isPicked = o === picked;
              return (
                <button key={o} type="button" disabled={!!picked} onClick={() => choose(o)} aria-pressed={isPicked}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition ${
                    picked && isAnswer ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                    : picked && isPicked ? 'border-rose-400 bg-rose-500/15 text-rose-200'
                    : 'border-line bg-black/25 text-slate-200 hover:border-brand'}`}>
                  <span>{o}</span>
                  {picked && isAnswer && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />}
                  {picked && isPicked && !isAnswer && <XCircle className="h-4 w-4 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
          {picked && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted">{picked === q.answer ? 'Correct — the catalogue confirms it.' : `Correct answer: ${q.answer}.`} <Link to={`/anime/${q.animeSlug}`} className="font-semibold text-electric hover:underline">View source entry</Link></p>
              <button type="button" onClick={() => { setIndex((i) => i + 1); setPicked(null); }} className="ml-auto inline-flex items-center gap-1 rounded-full bg-white/10 px-4 py-2 text-sm font-bold text-mist hover:bg-white/15">
                {index + 1 >= questions.length ? 'See result' : 'Next'} <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          )}
          {!picked && index + 1 > questions.length && null}
        </div>
      )}
      {questions.length > 0 && index >= questions.length && (
        <div className="mt-4 rounded-2xl border border-line bg-black/25 p-4 text-center">
          <p className="font-display text-2xl font-black text-mist">You scored {score} / {questions.length}</p>
          <p className="mt-1 text-sm text-muted">{score === questions.length ? 'Perfect — certified archive navigator.' : score >= 3 ? 'Strong knowledge. The universe approves.' : 'The archive grows with every visit — try a new round.'}</p>
          <button type="button" onClick={start} className="btn-primary mt-3 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold"><RotateCcw className="h-4 w-4" aria-hidden /> New Round</button>
        </div>
      )}
    </section>
  );
}

function HiddenGemDetector({ pool }: { pool: Anime[] }) {
  const genres = useMemo(() => (dataStore.meta?.genres || []).slice(0, 18).map((g) => g.name), []);
  const [genre, setGenre] = useState('Fantasy');
  const [maxPopularity, setMaxPopularity] = useState(80000);
  const [results, setResults] = useState<Anime[] | null>(null);

  const detect = () => {
    const found = pool
      .filter((a) => a.genres.includes(genre) && (a.averageScore || 0) >= 74 && a.popularity < maxPopularity)
      .sort((a, b) => (b.averageScore || 0) - (a.averageScore || 0))
      .slice(0, 12);
    setResults(found);
  };

  return (
    <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Hidden gem detector">
      <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><Gem className="h-5 w-5 text-electric" aria-hidden /> Hidden Gem Detector</h2>
      <p className="mt-1 text-sm text-muted">Surface acclaimed titles below the mainstream radar, using real scores and popularity from the catalogue.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <label htmlFor="gem-genre" className="text-xs font-bold uppercase tracking-wider text-muted">Genre</label>
          <select id="gem-genre" value={genre} onChange={(e) => setGenre(e.target.value)} className="mt-1.5 w-full rounded-xl border border-line bg-black/30 px-3 py-2.5 text-sm text-mist focus:border-brand focus:outline-none">
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className="sm:w-56">
          <label htmlFor="gem-pop" className="flex justify-between text-xs font-bold uppercase tracking-wider text-muted"><span>Max popularity</span><span className="text-electric">under {maxPopularity.toLocaleString()}</span></label>
          <input id="gem-pop" type="range" min={15000} max={300000} step={5000} value={maxPopularity} onChange={(e) => setMaxPopularity(Number(e.target.value))} className="mt-2 w-full" />
        </div>
      </div>
      <button type="button" onClick={detect} className="btn-primary mt-4 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold"><Gem className="h-4 w-4" aria-hidden /> Detect Gems</button>
      {results && (
        results.length === 0 ? <p className="mt-4 text-sm text-muted">No titles pass both bars — raise the popularity ceiling.</p> : (
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {results.map((a) => (
              <div key={a.id}>
                <AnimeGridCard anime={a} />
                <p className="mt-1 flex items-center gap-1.5 px-0.5 text-[11px] text-muted"><RatingBadge score={a.averageScore} /> community score</p>
              </div>
            ))}
          </div>
        )
      )}
    </section>
  );
}

export function DiscoveryPage() {
  const { ready, settings, dataVersion } = useApp();
  const pool = useMemo(() => dataStore.publicCatalog(settings.showAdult).filter((a) => a.cover), [ready, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const [randomPick, setRandomPick] = useState<Anime | null>(null);

  return (
    <PageShell>
      <PageHeader eyebrow="Discovery Engine" title="Find Your Next Obsession" description="Four instruments for wandering the archive with intent: fate, preference, rarity and knowledge. Everything is drawn live from the indexed catalogue." />
      {!ready ? <p className="text-muted">Loading discovery instruments…</p> : pool.length === 0 ? <p className="text-muted">The catalogue is empty — run a sync first.</p> : (
        <div className="space-y-6">
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Roulette pool={pool} />
            <MysteryBox pool={pool} />
          </div>
          <Quiz pool={pool} />
          <HiddenGemDetector pool={pool} />
          <section className="rounded-3xl border border-line bg-panel/50 p-5 text-center" aria-label="Random anime">
            <h2 className="font-display text-lg font-bold text-mist">One Random Anime</h2>
            <p className="mt-1 text-sm text-muted">Pure chance, zero filters.</p>
            {randomPick && <div className="mt-4"><RevealCard anime={randomPick} label="Random pick" /></div>}
            <button type="button" onClick={() => setRandomPick(randomFrom(pool))} className="btn-primary mt-4 inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold"><Dices className="h-4 w-4" aria-hidden /> {randomPick ? 'Roll Again' : 'Surprise Me'}</button>
          </section>
        </div>
      )}
    </PageShell>
  );
}
