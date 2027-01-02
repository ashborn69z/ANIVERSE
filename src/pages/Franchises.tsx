import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Search, ChevronRight, GitBranch, ListOrdered, Hourglass, Sparkles, CheckCircle2, Circle } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import type { Franchise } from '../types/aniverse';
import { AnimeGridCard, RatingBadge } from '../components/AnimeCard';
import { Artwork } from '../components/Artwork';
import { Carousel } from '../components/Carousel';
import { AnimeCard } from '../components/AnimeCard';
import { PageHeader, PageShell } from '../components/Layout';
import { fmtNumber } from '../utils/format';

type OrderName = 'releaseOrder' | 'chronologicalOrder' | 'recommendedOrder';

const ORDER_META: { id: OrderName; label: string; icon: typeof ListOrdered; blurb: string }[] = [
  { id: 'releaseOrder', label: 'Release Order', icon: ListOrdered, blurb: 'The order audiences actually experienced the franchise as entries premiered.' },
  { id: 'chronologicalOrder', label: 'Chronological Order', icon: Hourglass, blurb: 'Story timeline order reconstructed from prequel / sequel relationships only — never invented.' },
  { id: 'recommendedOrder', label: 'Recommended Order', icon: Sparkles, blurb: 'The core prequel–sequel spine first, with side stories, spin-offs and compilations after the main arc.' },
];

export function FranchisesIndex() {
  const { ready, settings, dataVersion } = useApp();
  const [query, setQuery] = useState('');
  const [onlyMulti, setOnlyMulti] = useState(false);

  const list = useMemo(() => {
    const allowed = new Set(dataStore.publicCatalog(settings.showAdult).map((a) => a.id));
    let f = (dataStore.franchises || []).filter((fr) => fr.entries.some((e) => allowed.has(e.id)));
    if (onlyMulti) f = f.filter((fr) => fr.entryCount >= 4);
    if (query) {
      const q = query.toLowerCase();
      f = f.filter((fr) => fr.name.toLowerCase().includes(q) || fr.entries.some((e) => e.title.toLowerCase().includes(q)));
    }
    return f;
  }, [ready, query, onlyMulti, settings.showAdult, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageShell>
      <PageHeader eyebrow="Franchise Explorer" title="Franchises & Watch Orders" description="Connected universes, mapped from official media relations. Open a franchise for release-order, chronological and recommended viewing paths — with an explanation whenever they differ." />
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-[240px] flex-1 sm:max-w-md">
          <span className="sr-only">Search franchises</span>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search franchises or any entry…" className="w-full rounded-full border border-line bg-panel/70 py-2.5 pl-9 pr-4 text-sm text-mist placeholder:text-muted focus:border-brand focus:outline-none" />
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={onlyMulti} onChange={(e) => setOnlyMulti(e.target.checked)} className="h-4 w-4" /> 4+ entries only
        </label>
        <p className="text-sm text-muted" role="status"><strong className="text-mist">{list.length}</strong> franchises</p>
      </div>

      {!ready ? <p className="mt-8 text-muted">Loading franchises…</p> : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.slice(0, 90).map((f) => (
            <Link key={f.id} to={`/franchise/${f.id}`} className="group overflow-hidden rounded-3xl border border-line bg-panel/60 transition hover:border-brand">
              <div className="relative h-36">
                <Artwork src={f.artwork} title={f.name} className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-105" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" aria-hidden />
                <div className="absolute bottom-0 p-4">
                  <p className="font-display truncate text-lg font-black text-white">{f.name}</p>
                  <p className="text-xs text-white/70">{f.entryCount} entries · flagship by popularity</p>
                </div>
                {f.ordersDiffer && <span className="absolute right-3 top-3 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-black text-black">ORDERS DIFFER</span>}
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="flex -space-x-2" aria-hidden>
                  {f.entries.slice(0, 4).map((e) => (
                    <span key={e.id} className="h-9 w-7 overflow-hidden rounded-md ring-2 ring-panel"><Artwork src={e.cover} title={e.title} className="h-full w-full object-cover" /></span>
                  ))}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-electric"><GitBranch className="h-3.5 w-3.5" aria-hidden /> Explore <ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {ready && list.length > 90 && <p className="mt-4 text-sm text-muted">Showing the 90 largest franchises — refine your search to surface the rest.</p>}
    </PageShell>
  );
}

function TimelineList({ franchise, order, personal }: { franchise: Franchise; order: OrderName; personal: Record<number, { status?: string }> }) {
  const byEntryId = new Map(franchise.entries.map((e) => [e.id, e]));
  const ids = franchise.orders[order];
  return (
    <ol className="relative space-y-3 border-l-2 border-dashed border-brand/40 pl-5" aria-label={`${order} timeline`}>
      {ids.map((id, i) => {
        const e = byEntryId.get(id);
        if (!e) return null;
        const done = personal[id]?.status === 'Completed';
        return (
          <li key={`${order}-${id}`} className="relative">
            <span className={`absolute -left-[29px] top-4 flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black text-white ${done ? 'bg-emerald-500' : 'bg-brand'}`} aria-hidden>{i + 1}</span>
            <Link to={`/anime/${e.slug}`} className="group flex items-center gap-3 rounded-2xl border border-line bg-panel/60 p-3 transition hover:border-brand">
              <span className="h-16 w-12 shrink-0 overflow-hidden rounded-lg"><Artwork src={e.cover} title={e.title} className="h-full w-full object-cover" /></span>
              <span className="min-w-0 flex-1">
                <span className="font-display block truncate text-sm font-bold text-mist group-hover:text-electric" title={e.title}>{e.title}</span>
                <span className="text-xs text-muted">{e.year || 'TBA'} · {e.format} · {e.status}</span>
              </span>
              <RatingBadge score={e.averageScore} />
              {done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" aria-label="Completed in your list" /> : <Circle className="h-5 w-5 shrink-0 text-muted" aria-hidden />}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function FranchiseDetail() {
  const { id } = useParams();
  const { ready, personal, dataVersion } = useApp();
  const [order, setOrder] = useState<OrderName>('recommendedOrder');

  const franchise = useMemo(() => {
    if (!id) return undefined;
    return (dataStore.franchises || []).find((f) => f.id === id || String(f.flagshipId) === id || f.entries.some((e) => e.slug === id));
  }, [id, ready, dataVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (franchise) document.title = `${franchise.name} — Franchise & Watch Order | ANIVERSE`; }, [franchise]);

  if (!ready) return <PageShell><p className="text-muted">Loading franchise…</p></PageShell>;
  if (!franchise) {
    return <PageShell><div className="py-16 text-center"><h1 className="font-display text-2xl font-black">Franchise not found</h1><Link to="/franchises" className="btn-primary mt-5 inline-block rounded-full px-5 py-2.5 text-sm font-bold">All franchises</Link></div></PageShell>;
  }

  const completedCount = franchise.entries.filter((e) => personal[e.id]?.status === 'Completed').length;
  const relationshipLabels = dataStore.meta?.taxonomy.relationLabels || {};
  const labelFor = (r: string) => relationshipLabels[r] || r.replace(/_/g, ' ').toLowerCase();
  const byEntryId = new Map(franchise.entries.map((e) => [e.id, e]));

  const entriesAsAnime = franchise.entries
    .map((e) => dataStore.byId.get(e.id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
    .sort((a, b) => b.popularity - a.popularity);

  return (
    <div className="pb-16">
      <section className="relative" aria-label={`${franchise.name} franchise artwork`}>
        <div className="relative h-[320px] overflow-hidden sm:h-[400px]">
          <Artwork src={franchise.artwork} title={franchise.name} eager className="h-full w-full object-cover object-top" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080910] via-[#080910]/45 to-transparent" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-electric">Franchise Explorer</p>
            <h1 className="font-display mt-1 text-3xl font-black text-white sm:text-5xl">{franchise.name}</h1>
            <p className="mt-2 text-sm text-white/75">{franchise.entryCount} indexed entries · {fmtNumber(franchise.totalPopularity)} combined popularity · {franchise.provenance}</p>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        {franchise.description && <p className="mt-6 max-w-4xl text-[15px] leading-relaxed text-slate-200">{franchise.description.split(/\n{2,}/)[0]}</p>}

        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Franchise progress">
          <span className="rounded-full bg-white/5 px-3.5 py-1.5 text-xs font-bold text-mist ring-1 ring-line">Your progress: {completedCount}/{franchise.entryCount} completed</span>
          {franchise.ordersDiffer && <span className="rounded-full bg-amber-500/15 px-3.5 py-1.5 text-xs font-bold text-amber-300 ring-1 ring-amber-400/40">Release and chronological orders differ for this franchise</span>}
        </div>
        <div className="mt-2 h-2.5 max-w-md overflow-hidden rounded-full bg-black/40" role="progressbar" aria-valuenow={franchise.entryCount ? Math.round((completedCount / franchise.entryCount) * 100) : 0} aria-valuemin={0} aria-valuemax={100} aria-label="Franchise completion">
          <div className="h-full bg-gradient-to-r from-brand to-electric transition-all" style={{ width: `${franchise.entryCount ? (completedCount / franchise.entryCount) * 100 : 0}%` }} />
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
          <section aria-label="Watch orders">
            <h2 className="font-display text-xl font-bold text-mist">Watch Order Guide</h2>
            <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Watch order type">
              {ORDER_META.map((o) => (
                <button key={o.id} type="button" role="tab" aria-selected={order === o.id} onClick={() => setOrder(o.id)} className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition ${order === o.id ? 'bg-brand text-white shadow-glow' : 'border border-line bg-panel/70 text-muted hover:text-mist'}`}>
                  <o.icon className="h-4 w-4" aria-hidden /> {o.label}
                </button>
              ))}
            </div>
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">{ORDER_META.find((o) => o.id === order)?.blurb}</p>
            {order === 'chronologicalOrder' && franchise.ordersDiffer && (
              <p className="mt-2 max-w-3xl rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">Why it differs: prequels were released after the originals they precede in story time. Release order preserves the historical reveal; chronological order watches the story unfold as it happens.</p>
            )}
            <div className="mt-5 max-w-2xl"><TimelineList franchise={franchise} order={order} personal={personal} /></div>
          </section>

          <aside aria-label="Relationship map summary">
            <h2 className="font-display text-lg font-bold text-mist">Relationship Map</h2>
            <p className="mt-1 text-xs text-muted">Direct connections recorded in official source relations. Select any entry to open its encyclopedia page.</p>
            <ul className="mt-3 space-y-2">
              {franchise.relationships.slice(0, 24).map((r, i) => {
                const from = byEntryId.get(r.from);
                const to = byEntryId.get(r.to);
                if (!from || !to) return null;
                return (
                  <li key={`${r.from}-${r.to}-${i}`} className="rounded-2xl bg-panel/60 px-3.5 py-2.5 text-xs leading-relaxed ring-1 ring-white/5">
                    <Link to={`/anime/${from.slug}`} className="font-semibold text-slate-200 hover:text-electric">{from.title}</Link>
                    <span className="mx-1.5 text-brand" aria-hidden>—{r.types.map(labelFor).join(' / ')}→</span>
                    <Link to={`/anime/${to.slug}`} className="font-semibold text-slate-200 hover:text-electric">{to.title}</Link>
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>

        <section className="mt-12" aria-label="All franchise entries">
          <Carousel title="Every Entry" subtitle="Sorted by popularity — use the watch-order guide above for sequence">
            {entriesAsAnime.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </Carousel>
        </section>

        <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {entriesAsAnime.slice(0, 12).map((a) => <AnimeGridCard key={a.id} anime={a} />)}
        </div>
      </div>
    </div>
  );
}
