import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight, BadgeCheck, Clock3, HelpCircle, Hourglass, Ban } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Anime } from '../types/aniverse';
import { AnimeGridCard } from '../components/AnimeCard';
import { Artwork } from '../components/Artwork';
import { CountdownTimer } from '../components/Countdown';
import { PageHeader, PageShell } from '../components/Layout';
import { fmtDate, pad2 } from '../utils/format';

const CATEGORIES = [
  { id: 'all', label: 'All Upcoming' },
  { id: 'tv', label: 'TV Anime' },
  { id: 'movie', label: 'Movies' },
  { id: 'sequel', label: 'Sequels' },
  { id: 'adaptation', label: 'New Adaptations' },
  { id: 'ova-ona', label: 'OVA · ONA · Specials' },
] as const;

const CERTAINTY_STYLES: Record<string, { cls: string; icon: typeof BadgeCheck }> = {
  'Officially Confirmed': { cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/40', icon: BadgeCheck },
  'Confirmed Month': { cls: 'bg-sky-500/15 text-sky-300 ring-sky-400/40', icon: CalendarClock },
  'Confirmed Season': { cls: 'bg-violet-500/15 text-violet-300 ring-violet-400/40', icon: Clock3 },
  'Expected Year': { cls: 'bg-amber-500/15 text-amber-300 ring-amber-400/40', icon: Hourglass },
  'Release Date Unknown': { cls: 'bg-white/5 text-muted ring-line', icon: HelpCircle },
  'Delayed / Hiatus': { cls: 'bg-orange-500/15 text-orange-300 ring-orange-400/40', icon: Hourglass },
  'Cancelled': { cls: 'bg-rose-500/15 text-rose-300 ring-rose-400/40', icon: Ban },
  'Released': { cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/40', icon: BadgeCheck },
};

export function CertaintyBadge({ certainty }: { certainty: string }) {
  const s = CERTAINTY_STYLES[certainty] || CERTAINTY_STYLES['Release Date Unknown'];
  const Icon = s.icon;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${s.cls}`}><Icon className="h-3 w-3" aria-hidden />{certainty}</span>;
}

function matchesCategory(a: Anime, cat: string, sequelIds: Set<number>): boolean {
  switch (cat) {
    case 'tv': return a.format === 'TV';
    case 'movie': return a.format === 'Movie';
    case 'sequel': return sequelIds.has(a.id);
    case 'adaptation': return a.source !== 'Original' && a.source !== 'Unknown';
    case 'ova-ona': return ['OVA', 'ONA', 'Special', 'TV Short'].includes(a.format);
    default: return true;
  }
}

function ReleaseCalendar({ upcoming }: { upcoming: Anime[] }) {
  const today = new Date();
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, Anime[]>();
    for (const a of upcoming) {
      if (a.startDate && a.startDatePrecision === 'day') {
        const list = m.get(a.startDate) || [];
        list.push(a);
        m.set(a.startDate, list);
      }
    }
    return m;
  }, [upcoming]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const selected = selectedDay ? byDay.get(selectedDay) || [] : [];

  const move = (delta: number) => { setCursor((c) => new Date(c.getFullYear(), c.getMonth() + delta, 1)); setSelectedDay(null); };

  return (
    <section className="rounded-3xl border border-line bg-panel/50 p-4 sm:p-5" aria-label="Release calendar">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-mist">
          {cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </h2>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => move(-1)} aria-label="Previous month" className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-mist hover:border-brand"><ChevronLeft className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={() => { setCursor(new Date(today.getFullYear(), today.getMonth(), 1)); setSelectedDay(null); }} className="rounded-full border border-line px-3 text-xs font-bold text-mist hover:border-brand">Today</button>
          <button type="button" onClick={() => move(1)} aria-label="Next month" className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-mist hover:border-brand"><ChevronRight className="h-4 w-4" aria-hidden /></button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wider text-muted" aria-hidden>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Calendar days">
        {cells.map((day, i) => {
          if (day == null) return <span key={`x-${i}`} />;
          const iso = `${year}-${pad2(month + 1)}-${pad2(day)}`;
          const events = byDay.get(iso) || [];
          const isToday = iso === `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
          return (
            <button key={iso} type="button" disabled={!events.length} onClick={() => setSelectedDay(iso)} aria-label={`${iso}${events.length ? `, ${events.length} premiere${events.length > 1 ? 's' : ''}` : ''}`} aria-pressed={selectedDay === iso}
              className={`relative aspect-square rounded-xl text-sm font-semibold transition ${selectedDay === iso ? 'bg-brand text-white' : events.length ? 'bg-brand/15 text-mist ring-1 ring-brand/40 hover:bg-brand/30' : 'text-muted'} ${isToday && selectedDay !== iso ? 'ring-2 ring-electric' : ''}`}>
              {day}
              {events.length > 0 && <span className="absolute bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-electric" aria-hidden />}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted">Only day-confirmed premieres appear on the calendar. Times beyond the date are not published by the source, so none are invented here.</p>
      {selectedDay && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-sm font-bold text-mist">{fmtDate(selectedDay)}</p>
          {selected.length === 0 ? <p className="mt-1 text-sm text-muted">No indexed premieres on this day.</p> : (
            <ul className="mt-2 space-y-2">
              {selected.map((a) => (
                <li key={a.id}><Link to={`/anime/${a.slug}`} className="flex items-center gap-3 text-sm text-slate-200 hover:text-electric"><span className="h-9 w-7 shrink-0 overflow-hidden rounded"><Artwork src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" /></span><span className="truncate font-medium">{a.title}</span><span className="text-xs text-muted">{a.format}</span></Link></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function Upcoming() {
  const { ready, settings, dataVersion } = useApp();
  const { year: yearParam } = useParams();
  const [category, setCategory] = useState<string>('all');
  const [certainty, setCertainty] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(true);

  useEffect(() => { document.title = yearParam ? `Upcoming Anime ${yearParam} — ANIVERSE` : 'Upcoming Anime Command Center — ANIVERSE'; }, [yearParam]);

  const catalog = useMemo(() => dataStore.publicCatalog(settings.showAdult), [ready, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const sequelIds = useMemo(() => {
    const s = new Set<number>(dataStore.meta?.sequelIds || []);
    // Fallback for full (non-slim) catalogues or older datasets.
    for (const a of catalog) for (const r of a.relations || []) if (r.relation === 'SEQUEL') s.add(r.id);
    return s;
  }, [catalog]);

  const upcomingAll = useMemo(() => catalog.filter((a) => a.status === 'Upcoming' || a.statusDetail === 'Cancelled' || a.statusDetail === 'Delayed / Hiatus'), [catalog]);

  const filtered = useMemo(() => upcomingAll
    .filter((a) => matchesCategory(a, category, sequelIds))
    .filter((a) => !certainty || a.statusDetail === certainty)
    .filter((a) => !yearParam || a.year === Number(yearParam))
    .sort((a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999')) || b.popularity - a.popularity), [upcomingAll, category, certainty, sequelIds, yearParam]);

  const hero = useMemo(() => {
    const now = Date.now();
    return upcomingAll
      .filter((a) => a.startDate && a.startDatePrecision === 'day' && new Date(`${a.startDate}T00:00:00`).getTime() > now)
      .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)))[0];
  }, [upcomingAll]);

  const years = useMemo(() => {
    const counts = new Map<number, number>();
    for (const a of upcomingAll) if (a.year) counts.set(a.year, (counts.get(a.year) || 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0] - b[0]);
  }, [upcomingAll]);

  const certainties = useMemo(() => [...new Set(upcomingAll.map((a) => a.statusDetail))], [upcomingAll]);

  const grouped = useMemo(() => {
    const m = new Map<string, Anime[]>();
    for (const a of filtered) {
      const key = a.year ? String(a.year) : 'Date to be announced';
      const list = m.get(key) || [];
      list.push(a);
      m.set(key, list);
    }
    return [...m.entries()];
  }, [filtered]);

  return (
    <PageShell>
      <PageHeader
        eyebrow="Upcoming Anime Command Center"
        title={yearParam ? `Upcoming ${yearParam}` : 'On the Horizon'}
        description="Announced, confirmed and expected productions — with certainty labels that never dress speculation up as fact. Countdowns appear only when an exact release date is officially catalogued."
      />

      {hero && !yearParam && (
        <section className="relative mb-8 overflow-hidden rounded-3xl ring-1 ring-white/10" aria-label="Next confirmed premiere">
          <div className="relative h-[300px] sm:h-[340px]">
            <Artwork src={hero.banner || hero.cover} title={hero.title} color={hero.coverColor} className="h-full w-full object-cover object-top" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#080910] via-[#080910]/50 to-transparent" aria-hidden />
            <div className="absolute inset-0 flex flex-col justify-end p-5 sm:p-7">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-electric">Next confirmed premiere</p>
              <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-xl">
                  <Link to={`/anime/${hero.slug}`} className="font-display text-2xl font-black text-white hover:text-electric sm:text-4xl">{hero.title}</Link>
                  <p className="mt-1 text-sm text-white/75">Releases {fmtDate(hero.startDate)} · {hero.format} · {hero.studios[0] || 'Studio TBA'}</p>
                </div>
                {hero.startDate && <CountdownTimer targetIso={hero.startDate} />}
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Upcoming categories">
        {CATEGORIES.map((c) => (
          <button key={c.id} type="button" onClick={() => setCategory(c.id)} aria-pressed={category === c.id} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${category === c.id ? 'bg-brand text-white shadow-glow' : 'border border-line bg-panel/70 text-muted hover:text-mist'}`}>{c.label}</button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <span className="hidden sm:inline">Certainty</span>
          <select value={certainty} onChange={(e) => setCertainty(e.target.value)} className="rounded-xl border border-line bg-black/30 px-3 py-2 text-sm text-mist focus:border-brand focus:outline-none" aria-label="Filter by release certainty">
            <option value="">All levels</option>
            {certainties.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted" aria-label="Release certainty legend">
        {Object.entries(CERTAINTY_STYLES).slice(0, 6).map(([label, s]) => (
          <span key={label} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ring-1 ${s.cls}`}>{label}</span>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <div>
          <p className="mb-4 text-sm text-muted" role="status"><strong className="text-mist">{filtered.length.toLocaleString()}</strong> productions{yearParam ? ` expected in ${yearParam}` : ' in view'}</p>
          {!ready ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3" aria-busy="true">{Array.from({ length: 6 }).map((_, i) => <div key={i}><div className="skeleton aspect-[2/3] rounded-2xl" /><div className="skeleton mt-2 h-4 w-4/5 rounded" /></div>)}</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line px-6 py-14 text-center text-sm text-muted">No productions match this combination yet. Try another category or certainty level.</div>
          ) : grouped.map(([year, items]) => (
            <section key={year} className="mb-8" aria-label={`Expected ${year}`}>
              <div className="mb-3 flex items-baseline gap-3">
                <h2 className="font-display text-xl font-black text-mist">{year}</h2>
                <span className="text-xs text-muted">{items.length} title{items.length === 1 ? '' : 's'}</span>
                {/^\d{4}$/.test(year) && <Link to={`/upcoming/${year}`} className="text-xs font-semibold text-electric hover:underline">Dedicated {year} page</Link>}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
                {items.map((a) => (
                  <div key={a.id}>
                    <AnimeGridCard anime={a} />
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5">
                      <CertaintyBadge certainty={a.statusDetail} />
                      {a.startDate && a.startDatePrecision === 'day' && new Date(`${a.startDate}T00:00:00`).getTime() > Date.now() && <CountdownTimer targetIso={a.startDate} compact />}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-mist">Release Calendar</h2>
            <button type="button" onClick={() => setCalendarOpen((v) => !v)} aria-expanded={calendarOpen} className="text-xs font-bold text-electric hover:underline">{calendarOpen ? 'Hide' : 'Show'}</button>
          </div>
          {calendarOpen && <ReleaseCalendar upcoming={catalog.filter((a) => a.status === 'Upcoming')} />}

          <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Upcoming by year">
            <h2 className="font-display text-base font-bold text-mist">Browse by year</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {years.map(([y, count]) => (
                <Link key={y} to={`/upcoming/${y}`} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 transition ${Number(yearParam) === y ? 'bg-brand text-white ring-brand' : 'bg-white/5 text-slate-200 ring-line hover:ring-brand'}`}>{y} <span className="opacity-65">{count}</span></Link>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">Years beyond the current season reflect announced productions only. A title anchors to its expected year until an exact date is confirmed.</p>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
