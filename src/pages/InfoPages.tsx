import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, BookOpen, Database, ShieldCheck, RefreshCw, Scale, Telescope } from 'lucide-react';
import { dataStore } from '../services/dataService';
import { useApp } from '../context/AppContext';
import { PageHeader, PageShell } from '../components/Layout';
import { fmtDateTime, fmtNumber } from '../utils/format';

function BarRow({ label, count, max, to }: { label: string; count: number; max: number; to?: string }) {
  const pct = max > 0 ? Math.max(2, Math.round((count / max) * 100)) : 0;
  const inner = (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="truncate text-sm font-medium text-slate-200">{label}</span>
        <span className="text-xs tabular-nums text-muted">{fmtNumber(count)}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/40" aria-hidden>
        <div className="h-full rounded-full bg-gradient-to-r from-brand to-electric" style={{ width: `${pct}%` }} />
      </div>
    </>
  );
  return to ? <Link to={to} className="block rounded-xl px-2 py-1.5 transition hover:bg-white/5">{inner}</Link> : <div className="px-2 py-1.5">{inner}</div>;
}

export function DataStatusPage() {
  const { ready } = useApp();
  const meta = dataStore.meta;
  const sync = dataStore.sync;
  const [tab, setTab] = useState<'coverage' | 'taxonomy' | 'pipeline'>('coverage');

  const decadeMax = useMemo(() => Math.max(...(meta?.decades.map((d) => d.count) || [1])), [meta]);
  if (!ready) return <PageShell><p className="text-muted">Loading data status…</p></PageShell>;

  if (!meta || !sync) {
    return (
      <PageShell>
        <PageHeader eyebrow="Data Status" title="Synchronization Dashboard" description="No dataset has been published yet. Run the sync pipeline to generate one." />
        <div className="rounded-3xl border border-dashed border-line px-6 py-12 text-sm text-muted">
          Expected files: <code className="text-mist">public/data/catalog.json</code>, <code className="text-mist">meta.json</code> and <code className="text-mist">sync.json</code>. Generate them with <code className="text-mist">npm run sync</code>, validate with <code className="text-mist">npm run validate</code>.
        </div>
      </PageShell>
    );
  }

  const s = meta.stats;
  const coverage = [
    { label: 'Titles with cover artwork', value: s.withArtwork, total: s.publicIndexed },
    { label: 'Titles with banner artwork', value: s.withBanner, total: s.publicIndexed },
    { label: 'Titles with a community score', value: s.withScore, total: s.publicIndexed },
  ];

  return (
    <PageShell>
      <PageHeader eyebrow="Data Status & Explorer" title="How the Universe Is Maintained" description="ANIVERSE refreshes itself from public metadata sources on a schedule — no manual edits, no invented records. This page shows exactly what the last successful synchronization produced." />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Last synchronization">
        {[
          { label: 'Last successful update', value: fmtDateTime(sync.completedAt) },
          { label: 'Records fetched', value: sync.recordsFetched.toLocaleString() },
          { label: 'Detail records enriched', value: sync.enrichedRecords.toLocaleString() },
          { label: 'Sync duration', value: `${sync.durationSeconds}s` },
        ].map((c) => (
          <div key={c.label} className="rounded-3xl border border-line bg-panel/60 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted">{c.label}</p>
            <p className="font-display mt-1 text-lg font-black text-mist">{c.value}</p>
          </div>
        ))}
      </section>

      <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        Source: <a className="font-semibold text-electric hover:underline" href={sync.sourceUrl} target="_blank" rel="noreferrer">{sync.source}</a>
        · Started {fmtDateTime(sync.startedAt)} · {sync.apiRequests} API requests ({sync.retries} retries) · {sync.pageErrors} page errors · Status: <strong className="text-emerald-300">{sync.status}</strong>
      </p>

      <div className="mt-6 flex gap-2" role="tablist" aria-label="Data views">
        {([['coverage', 'Coverage'], ['taxonomy', 'Taxonomy Explorer'], ['pipeline', 'Update Pipeline']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-full px-4 py-2 text-sm font-bold transition ${tab === id ? 'bg-brand text-white' : 'border border-line bg-panel/70 text-muted hover:text-mist'}`}>{label}</button>
        ))}
      </div>

      {tab === 'coverage' && (
        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Catalogue completeness">
            <h2 className="font-display text-base font-bold text-mist">Is this everything?</h2>
            <p className="mt-1 text-xs text-muted">
              Every title is enumerated straight from AniList, partitioned by format and year so the 5,000-record
              ceiling its API imposes cannot truncate the sweep. This is what that covers.
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2">
              {[
                { label: 'Titles in catalogue', value: s.totalIndexed },
                { label: 'Visible in browse', value: s.publicIndexed },
                { label: 'Adult (kept, gated)', value: s.adultIndexed },
                { label: 'AniList announces at least', value: sync.partitionsAnnounced ?? s.totalIndexed },
              ].map((x) => (
                <div key={x.label} className="rounded-2xl bg-black/25 px-3 py-3 ring-1 ring-white/5">
                  <dd className="font-display text-lg font-black text-mist">{fmtNumber(x.value)}</dd>
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-muted">{x.label}</dt>
                </div>
              ))}
            </dl>
            {sync.partitionsAnnounced ? (
              <p className="mt-3 text-xs text-muted">
                {s.totalIndexed >= sync.partitionsAnnounced
                  ? `The sweep recovered more than the announced floor — ${fmtNumber(s.totalIndexed - sync.partitionsAnnounced)} titles the clamped counters never admitted to.`
                  : `Still short by ${fmtNumber(sync.partitionsAnnounced - s.totalIndexed)} of the announced floor.`}
                {sync.partitionsCapped?.length ? ` Partitions that hit the ceiling and were split further: ${sync.partitionsCapped.slice(0, 6).join(', ')}${sync.partitionsCapped.length > 6 ? '…' : ''}.` : ''}
              </p>
            ) : (
              <p className="mt-3 text-xs text-muted">The last sync ran in slice mode, so no partitioned count is available.</p>
            )}
          </section>
          <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Artwork and score coverage">
            <h2 className="font-display text-base font-bold text-mist">Metadata coverage</h2>
            <p className="mt-1 text-xs text-muted">Computed from actual indexed records — titles without artwork display a branded ANIVERSE placeholder.</p>
            <div className="mt-3 space-y-2">
              {coverage.map((c) => (
                <div key={c.label} className="px-2 py-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium text-slate-200">{c.label}</span>
                    <span className="text-xs tabular-nums text-muted">{fmtNumber(c.value)} / {fmtNumber(c.total)} ({c.total ? Math.round((c.value / c.total) * 100) : 0}%)</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/40" aria-hidden><div className="h-full rounded-full bg-gradient-to-r from-brand to-electric" style={{ width: `${c.total ? (c.value / c.total) * 100 : 0}%` }} /></div>
                </div>
              ))}
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                { label: 'Completed', value: s.completed },
                { label: 'Airing', value: s.airing },
                { label: 'Upcoming', value: s.upcoming },
                { label: 'Cancelled', value: s.cancelled },
                { label: 'Movies', value: s.movies },
                { label: 'Total indexed', value: s.totalIndexed },
              ].map((x) => (
                <div key={x.label} className="rounded-2xl bg-black/25 px-2 py-3 ring-1 ring-white/5">
                  <dd className="font-display text-lg font-black text-mist">{fmtNumber(x.value)}</dd>
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-muted">{x.label}</dt>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-3xl border border-line bg-panel/50 p-5" aria-label="Titles by decade">
            <h2 className="font-display text-base font-bold text-mist">Titles by decade</h2>
            <p className="mt-1 text-xs text-muted">From {s.earliestYear} to {s.latestYear}. Select a decade to enter the library inside it.</p>
            <div className="mt-3 space-y-1">
              {meta.decades.map((d) => <BarRow key={d.name} label={d.name} count={d.count} max={decadeMax} to={`/library?decade=${encodeURIComponent(d.name)}`} />)}
            </div>
          </section>
        </div>
      )}

      {tab === 'taxonomy' && (
        <div className="mt-5 grid gap-6 lg:grid-cols-3">
          {[
            { title: 'Genres', items: meta.genres, link: (n: string) => `/library?genre=${encodeURIComponent(n)}` },
            { title: 'Formats', items: meta.formats, link: (n: string) => `/library?format=${encodeURIComponent(n)}` },
            { title: 'Source material', items: meta.sources, link: (n: string) => `/library?source=${encodeURIComponent(n)}` },
          ].map((group) => (
            <section key={group.title} className="rounded-3xl border border-line bg-panel/50 p-5" aria-label={group.title}>
              <h2 className="font-display text-base font-bold text-mist">{group.title}</h2>
              <div className="mt-2 space-y-1">
                {group.items.slice(0, 14).map((d) => <BarRow key={d.name} label={d.name} count={d.count} max={group.items[0]?.count || 1} to={group.link(d.name)} />)}
              </div>
            </section>
          ))}
          <section className="rounded-3xl border border-line bg-panel/50 p-5 lg:col-span-3" aria-label="Themes">
            <h2 className="font-display text-base font-bold text-mist">Most common themes</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {meta.themes.slice(0, 30).map((t) => (
                <Link key={t.name} to={`/library?themes=${encodeURIComponent(t.name)}`} className="rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-brand hover:text-electric">{t.name} <span className="text-muted">{fmtNumber(t.count)}</span></Link>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'pipeline' && (
        <section className="mt-5 rounded-3xl border border-line bg-panel/50 p-5" aria-label="Synchronization pipeline">
          <h2 className="font-display flex items-center gap-2 text-base font-bold text-mist"><Database className="h-4 w-4 text-electric" aria-hidden /> The automatic update pipeline</h2>
          <ol className="mt-4 grid gap-3 text-sm leading-relaxed text-slate-200 sm:grid-cols-2 lg:grid-cols-3">
            {[
              'Fetch pages from the AniList GraphQL API with polite pacing and backoff.',
              'Normalize titles, dates, genres, studios, relations and artwork references.',
              'Deduplicate by stable source ID; assign collision-free slugs by popularity.',
              'Enrich priority titles with characters, voice actors, staff and recommendations.',
              'Derive franchises from official relations only — never from recommendations.',
              'Validate every record (duplicates, dates, URLs, score ranges) before publishing.',
              'Generate search indexes, seasonal indexes and coverage statistics.',
              'Atomically replace the dataset — a failed sync keeps the last good snapshot.',
              'Rebuild and redeploy the static site via GitHub Actions.',
            ].map((step, i) => (
              <li key={step} className="rounded-2xl bg-black/25 px-4 py-3 ring-1 ring-white/5"><span className="font-display mr-2 font-black text-electric">{String(i + 1).padStart(2, '0')}</span>{step}</li>
            ))}
          </ol>
          <p className="mt-4 max-w-3xl text-xs leading-relaxed text-muted">Schedule used in production: new announcements and upcoming releases every 12 hours; airing status, ratings and episode information daily; historical metadata and artwork validation weekly. No API credentials are required or exposed — the public AniList API is used within its published limits.</p>
        </section>
      )}
    </PageShell>
  );
}

export function AboutPage() {
  return (
    <PageShell>
      <PageHeader eyebrow="About ANIVERSE" title="Every Story. Every World. Every Anime." description="ANIVERSE is an open, automatically updated anime encyclopedia and discovery engine — built to give every work, from a 1963 broadcast pioneer to next year's announced premiere, a beautifully organized home." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-line bg-panel/50 p-6">
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><Telescope className="h-5 w-5 text-electric" aria-hidden /> What ANIVERSE is</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-200">
            <li>A searchable archive of anime metadata: titles in English, Romaji and Japanese, formats, studios, seasons, genres, themes, demographics and release status.</li>
            <li>A franchise explorer that maps sequels, prequels, spin-offs and alternate timelines from official relations, with release-order and chronological watch guides.</li>
            <li>An upcoming-release command center with honest certainty labels — “Confirmed Season” is never dressed up as an exact date.</li>
            <li>A personal universe: watchlists, ratings, episode progress, notes and collections stored privately in your browser.</li>
          </ul>
        </section>
        <section className="rounded-3xl border border-line bg-panel/50 p-6">
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><ShieldCheck className="h-5 w-5 text-emerald-300" aria-hidden /> What ANIVERSE is not</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-200">
            <li>Not a streaming service. ANIVERSE hosts no episodes and embeds no unauthorized streams.</li>
            <li>Not a file host. Cover and banner artwork is hotlinked from the source CDN purely to identify works; all copyrights remain with their owners.</li>
            <li>Not an adult-content portal. Adult-rated titles are excluded by default, shown as metadata only when you opt in, and never linked to explicit material.</li>
            <li>Not affiliated with AniList, any studio, publisher or rights holder. It is a fan-built informational archive.</li>
          </ul>
        </section>
        <section className="rounded-3xl border border-line bg-panel/50 p-6">
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><Database className="h-5 w-5 text-electric" aria-hidden /> Sources & attribution</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-200">
            Metadata: <a className="font-semibold text-electric hover:underline" href="https://anilist.co/api/v2/docs" target="_blank" rel="noreferrer">AniList GraphQL API</a> (public, no key required). Every record carries its source ID, source URL and last-checked timestamp; open any title's References tab to inspect provenance.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-slate-200">
            Artwork: served by the AniList CDN under the rights holders' respective licenses for identification purposes. Trailers, when present, are official YouTube embeds played on demand.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted">Editorial collections (Hidden Masterpieces, Essential Classics…) are ANIVERSE's own selections built with transparent criteria over real metadata, and are labelled “Editorial” wherever they appear.</p>
        </section>
        <section className="rounded-3xl border border-line bg-panel/50 p-6">
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-mist"><Scale className="h-5 w-5 text-amber-300" aria-hidden /> Privacy, corrections & contact</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-200">Your lists, ratings, notes and settings never leave this device unless you explicitly export them. There are no accounts, trackers-for-ads, or analytics cookies in ANIVERSE.</p>
          <p className="mt-2 text-sm leading-relaxed text-slate-200">Found an incorrect relationship or fact? Open the title, use <strong>Relations → Flag an incorrect relationship</strong> to copy a structured report, and file it as an issue in the ANIVERSE repository. Corrections flow back through the next scheduled sync.</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">Rights holders: if you represent a work and would prefer its artwork or data handled differently, please open an issue — it will be prioritized.</p>
        </section>
      </div>
    </PageShell>
  );
}

const ARTICLES: { id: string; title: string; body: string[] }[] = [
  {
    id: 'history', title: 'A Brief History of Anime',
    body: [
      'Japanese animation stretches back to the silent-film experiments of the 1910s, but the modern industry begins with Osamu Tezuka’s Astro Boy (1963), which established the television production model — limited animation, weekly schedules, and merchandising — that still shapes the medium.',
      'The 1970s brought mecha to the foreground with Mobile Suit Gundam (1979), while the 1980s produced landmark films and the OVA boom: Akira (1988) demonstrated to the world that animation could be operatic and adult. Video-store culture carried anime global through the 1990s, a decade crowned by Neon Genesis Evangelion (1995) and Pokémon’s worldwide phenomenon.',
      'Streaming in the 2010s made simulcasts a global morning ritual, and the 2020s turned anime into a theatrical arena — films routinely out-gross live-action releases. ANIVERSE indexes this entire arc: use Explore by Decade on the homepage to walk it yourself.',
    ],
  },
  {
    id: 'formats', title: 'Understanding Formats: TV, Movie, OVA, ONA & Specials',
    body: [
      'TV series are broadcast (or simulcast) in episodes — the backbone of seasonal anime. Movies are self-contained theatrical works, though some recap or reframe TV arcs. OVAs (“Original Video Animation”) were made for direct home-video release and often adapt manga chapters too explicit or niche for broadcast.',
      'ONAs (“Original Net Animation”) are produced for streaming platforms first; in the streaming era the line between TV and ONA has blurred, so ANIVERSE preserves the source classification rather than editorializing it.',
      'Specials are one-off episodes, often tie-ins or recaps. A “TV Short” runs only a few minutes per episode. When ANIVERSE labels a format, it is reporting the source catalogue’s classification.',
    ],
  },
  {
    id: 'demographics', title: 'Demographics Are Not Ratings',
    body: [
      'Japanese publishing uses magazine demographics — Shounen (young boys), Shoujo (young girls), Seinen (adult men), Josei (adult women), Kodomomuke (children) — based on the intended reader market segment, not on content intensity. A seinen title can be gentle; a shounen title can be brutal.',
      'Age ratings are a separate axis altogether. ANIVERSE keeps the two apart: demographic appears as its own fact on every title, while adult-rated (18+) works are flagged, hidden by default, and handled under the content policy in About.',
    ],
  },
  {
    id: 'watchorders', title: 'Release Order vs Chronological Order vs Recommended Order',
    body: [
      'Release order is history: the sequence in which audiences experienced each entry. It preserves intended reveals and production evolution, and is the safest default for most franchises.',
      'Chronological order follows the story’s internal timeline. Where a prequel was produced years later, chronological viewing front-loads spoilers for the original — thrilling for rewatchers, risky for newcomers.',
      'ANIVERSE’s Recommended order is a curated path: it follows the core prequel–sequel spine reconstructed from official relations, then places side stories, spin-offs and compilation films after the main arc. Whenever the orders diverge, the franchise page says so explicitly.',
    ],
  },
  {
    id: 'adaptations', title: 'Manga, Light Novels, Games: Where Anime Come From',
    body: [
      'Most television anime adapt existing works: manga (serialized comics), light novels (illustrated prose), visual novels and games, web novels, or fully original scripts. The source material field on every ANIVERSE page tells you which.',
      'Adaptations make creative changes — pacing, censorship, new scenes, condensed arcs. Knowing the source helps explain “the manga was better” debates: ANIVERSE links entries labelled SOURCE so you can trace an anime back to its literary origin.',
    ],
  },
  {
    id: 'studios', title: 'How Anime Studios Work',
    body: [
      'An animation studio is less a factory than a network: producers, directors, character designers, animators (often freelance), background artists and compositors collaborate per production. Famed names — Kyoto Animation, ufotable, MAPPA, Bones, Madhouse, Production I.G, Studio Ghibli, Toei — each carry recognizable craft signatures, from ufotable’s digital spectacle to Ghibli’s hand-drawn warmth.',
      'Credits matter: ANIVERSE studio pages gather every indexed production by a company so you can study a studio’s evolution — including the long-running, foundational work of houses like Toei Animation dating to 1956.',
    ],
  },
  {
    id: 'terminology', title: 'Terminology Field Guide',
    body: [
      'Simulcast — an episode released online worldwide at (nearly) the broadcast moment. Cour — a ~13-episode broadcast block; split-cour series pause between blocks. Key visual — the main promotional artwork. PV (promotional video) — a trailer.',
      'Mangaka — a manga artist. Seiyuu — a voice actor. OP/ED — opening/ending theme songs. Sakuga — celebrated, fluid animation sequences, especially in action scenes. Source material, demographic, format and season are used precisely throughout ANIVERSE; see the Glossary via any library filter.',
    ],
  },
];

export function KnowledgePage() {
  const { ready } = useApp();
  const [open, setOpen] = useState<string | null>('history');
  const decades = dataStore.meta?.decades || [];
  const max = Math.max(...decades.map((d) => d.count), 1);

  return (
    <PageShell>
      <PageHeader eyebrow="Knowledge Hub" title="Understanding Anime" description="Original guides to anime history, formats, demographics, watch orders and the studio system — with the archive's own coverage statistics woven in." />
      {!ready ? <p className="text-muted">Loading…</p> : (
        <>
          {decades.length > 0 && (
            <section className="mb-8 rounded-3xl border border-line bg-panel/50 p-5" aria-label="Indexed titles by decade">
              <h2 className="font-display text-base font-bold text-mist">The archive by decade</h2>
              <p className="mt-1 text-xs text-muted">Indexed titles per decade — modern streaming volume dwarfs earlier eras, which is precisely why preservation-minded discovery matters.</p>
              <div className="mt-3 space-y-1.5">
                {decades.map((d) => <BarRow key={d.name} label={d.name} count={d.count} max={max} to={`/library?decade=${encodeURIComponent(d.name)}`} />)}
              </div>
            </section>
          )}
          <div className="space-y-3">
            {ARTICLES.map((a) => {
              const isOpen = open === a.id;
              return (
                <article key={a.id} className="overflow-hidden rounded-3xl border border-line bg-panel/50">
                  <button type="button" onClick={() => setOpen(isOpen ? null : a.id)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-5 py-4 text-left">
                    <BookOpen className="h-5 w-5 shrink-0 text-electric" aria-hidden />
                    <span className="font-display flex-1 text-base font-bold text-mist">{a.title}</span>
                    <ChevronDown className={`h-5 w-5 shrink-0 text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                  </button>
                  {isOpen && (
                    <div className="space-y-3 px-5 pb-5 text-[15px] leading-relaxed text-slate-200">
                      {a.body.map((para, i) => <p key={i}>{para}</p>)}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <p className="mt-6 text-xs text-muted">Coverage statistics above are computed live from the indexed catalogue. Narrative content is original to ANIVERSE; facts are drawn from the same public sources credited on the About page.</p>
        </>
      )}
    </PageShell>
  );
}

export function NotFoundPage() {
  return (
    <PageShell>
      <div className="py-20 text-center">
        <p className="font-display text-gradient text-7xl font-black" aria-hidden>404</p>
        <h1 className="font-display mt-4 text-2xl font-black text-mist">This sector of the universe is uncharted</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">The page you're looking for may have moved, or the title may have been renamed in the latest sync. Try the library search instead.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/" className="btn-primary rounded-full px-6 py-3 text-sm font-bold">Return Home</Link>
          <Link to="/library" className="rounded-full border border-line bg-panel px-6 py-3 text-sm font-bold text-mist hover:border-brand">Browse Library</Link>
        </div>
      </div>
    </PageShell>
  );
}
