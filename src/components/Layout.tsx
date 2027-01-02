import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Search, Home, LibraryBig, CalendarClock, Layers, Building2, Clapperboard, Shuffle, GitCompareArrows, UserRound, Database, Settings2, X, Moon, Sun, Circle, Check, Telescope } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { dataStore } from '../services/dataService';
import { Artwork } from './Artwork';
import { fmtScore } from '../utils/format';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/library', label: 'Library', icon: LibraryBig },
  { to: '/upcoming', label: 'Upcoming', icon: CalendarClock },
  { to: '/seasons', label: 'Seasons', icon: Layers },
  { to: '/franchises', label: 'Franchises', icon: Clapperboard },
  { to: '/studios', label: 'Studios', icon: Building2 },
  { to: '/sky', label: 'The Sky', icon: Telescope },
  { to: '/discovery', label: 'Discovery', icon: Shuffle },
  { to: '/my-universe', label: 'My Universe', icon: UserRound },
];

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="ANIVERSE home">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-neon to-electric shadow-glow" aria-hidden>
        <span className="font-display text-lg font-black text-white">A</span>
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-electric ring-2 ring-ink" />
      </span>
      <span className="leading-none">
        <span className="font-display block text-[17px] font-black tracking-[0.18em] text-mist">ANI<span className="text-gradient">VERSE</span></span>
        <span className="mt-0.5 block text-[9px] font-semibold tracking-[0.22em] text-muted">EVERY STORY · EVERY WORLD</span>
      </span>
    </Link>
  );
}

function SearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { settings, ready, dataVersion } = useApp();

  useEffect(() => { if (open) { setQ(''); setTimeout(() => inputRef.current?.focus(), 60); } }, [open ]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Keep typing responsive: ranking runs on a deferred value over a corpus that
  // is precomputed once per catalogue version, so keystrokes never wait.
  const deferredQ = useDeferredValue(q);
  const results = useMemo(
    () => (open ? dataStore.search(deferredQ, 9, settings.showAdult).map((hit) => hit.anime) : []),
    [open, deferredQ, settings.showAdult, dataVersion],
  );
  const searchingFull = dataStore.phase !== 'full';

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Search ANIVERSE" onClick={onClose}>
      <div className="mx-auto mt-16 w-[min(680px,92vw)] overflow-hidden rounded-2xl border border-line bg-midnight shadow-2xl sm:mt-24" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Search className="h-5 w-5 text-muted" aria-hidden />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { onClose(); navigate(`/library?q=${encodeURIComponent(q.trim())}`); } }}
            placeholder="Search anime, Japanese titles, studios, genres…"
            className="w-full bg-transparent text-base text-mist placeholder:text-muted focus:outline-none"
            aria-label="Search query"
          />
          <button type="button" onClick={onClose} aria-label="Close search" className="rounded-full p-1.5 text-muted hover:bg-white/10 hover:text-mist"><X className="h-5 w-5" aria-hidden /></button>
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {q.trim().length >= 2 && results.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-muted">
              {!ready
                ? 'Loading the catalogue…'
                : searchingFull
                  ? 'No match in the fast index yet — the full catalogue is still streaming in. Try again in a moment.'
                  : 'No matches in the indexed catalogue. Try a Romaji or Japanese title.'}
            </p>
          )}
          {q.trim().length >= 2 && results.length > 0 && searchingFull && (
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted">Fast index · full library still loading</p>
          )}
          {results.map((a) => (
            <Link
              key={a.id}
              to={`/anime/${a.slug}`}
              onClick={onClose}
              onMouseEnter={() => dataStore.prefetchDetail(a.id)}
              onFocus={() => dataStore.prefetchDetail(a.id)}
              className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5"
            >
              <div className="h-14 w-10 shrink-0 overflow-hidden rounded-lg"><Artwork src={a.cover} title={a.title} color={a.coverColor} className="h-full w-full object-cover" /></div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-mist">{a.title}</p>
                <p className="truncate text-xs text-muted">{a.titles.romaji || a.titles.native} · {a.year || 'TBA'} · {a.genres.slice(0, 2).join(', ')}</p>
              </div>
              {a.averageScore != null && <span className="text-xs font-bold text-amber-300">{fmtScore(a.averageScore)}</span>}
            </Link>
          ))}
          {q.trim().length >= 2 && (
            <button type="button" onClick={() => { onClose(); navigate(`/library?q=${encodeURIComponent(q.trim())}`); }} className="mt-1 w-full rounded-xl bg-white/5 px-3 py-2.5 text-sm font-medium text-electric hover:bg-white/10">
              See all results for “{q.trim()}”
            </button>
          )}
          {q.trim().length < 2 && <p className="px-3 py-5 text-center text-sm text-muted">Tip: try “Frieren”, “進撃の巨人”, or a studio like “ufotable”.</p>}
        </div>
      </div>
    </div>
  );
}

const ACCENTS = ['#8B5CF6', '#38BDF8', '#A855F7', '#F59E0B', '#10B981', '#F43F5E'];

function SettingsMenu() {
  const { settings, updateSettings } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Appearance and settings" aria-expanded={open} className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-panel/70 text-mist transition hover:border-brand hover:text-electric">
        <Settings2 className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-line bg-midnight p-4 shadow-2xl" role="menu" aria-label="Settings">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Theme</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {([
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'amoled', label: 'AMOLED', icon: Circle },
              { id: 'light', label: 'Light', icon: Sun },
            ] as const).map((t) => (
              <button key={t.id} type="button" onClick={() => updateSettings({ theme: t.id })} className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold ${settings.theme === t.id ? 'border-brand bg-brand/20 text-mist' : 'border-line text-muted hover:text-mist'}`} aria-pressed={settings.theme === t.id}>
                <t.icon className="h-4 w-4" aria-hidden /> {t.label}
              </button>
            ))}
          </div>
          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-muted">Accent colour</p>
          <div className="mt-2 flex gap-2">
            {ACCENTS.map((c) => (
              <button key={c} type="button" onClick={() => updateSettings({ accent: c })} aria-label={`Accent ${c}`} aria-pressed={settings.accent === c} className="flex h-8 w-8 items-center justify-center rounded-full ring-2 ring-transparent transition hover:scale-110" style={{ background: c, boxShadow: settings.accent === c ? `0 0 0 2px #080910, 0 0 0 4px ${c}` : undefined }}>
                {settings.accent === c && <Check className="h-4 w-4 text-white" aria-hidden />}
              </button>
            ))}
          </div>
          <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 text-sm text-mist">
            <span>Show adult-rated titles<span className="block text-xs text-muted">Metadata only. Off by default; adult content is never linked or hosted.</span></span>
            <input type="checkbox" checked={settings.showAdult} onChange={(e) => updateSettings({ showAdult: e.target.checked })} className="h-5 w-5 shrink-0" />
          </label>
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 text-sm text-mist">
            <span>Reduce motion</span>
            <input type="checkbox" checked={settings.reduceMotion} onChange={(e) => updateSettings({ reduceMotion: e.target.checked })} className="h-5 w-5 shrink-0" />
          </label>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const stats = dataStore.meta?.stats;

  useEffect(() => { window.scrollTo({ top: 0 }); }, [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="theme-surface min-h-screen bg-ink text-mist">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-white">Skip to content</a>
      <div className="pointer-events-none fixed inset-0 z-0" aria-hidden>
        <div className="absolute -top-40 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full opacity-25 blur-[120px]" style={{ background: 'radial-gradient(closest-side, #8B5CF6, transparent)' }} />
        <div className="absolute right-[-180px] top-1/3 h-[360px] w-[360px] rounded-full opacity-15 blur-[100px]" style={{ background: 'radial-gradient(closest-side, #38BDF8, transparent)' }} />
      </div>

      <header className="glass sticky top-0 z-40 border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Logo />
          <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Primary">
            {NAV.slice(0, 6).map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `rounded-full px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-white/10 text-mist' : 'text-muted hover:bg-white/5 hover:text-mist'}`}>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <NavLink
              to="/sky"
              aria-label="The Sky — every anime as a star"
              className="group flex h-10 items-center gap-2 rounded-full border border-brand/50 bg-brand/10 px-3 text-sm font-semibold text-mist transition hover:border-electric hover:bg-brand/20 hover:shadow-glow"
            >
              <Telescope className="h-4 w-4 shrink-0 text-electric transition group-hover:rotate-12" aria-hidden />
              <span className="hidden sm:inline">The Sky</span>
            </NavLink>
            <button type="button" onClick={() => setSearchOpen(true)} className="flex h-10 items-center gap-2 rounded-full border border-line bg-panel/70 px-3 text-sm text-muted transition hover:border-brand hover:text-mist sm:min-w-[220px] sm:justify-start" aria-label="Open search">
              <Search className="h-4 w-4 shrink-0" aria-hidden />
              <span className="hidden sm:inline">Search the universe…</span>
              <kbd className="ml-auto hidden rounded border border-line px-1.5 py-0.5 text-[10px] text-muted md:inline">Ctrl K</kbd>
            </button>
            <SettingsMenu />
          </div>
        </div>
      </header>

      <main id="main" className="relative z-10 pb-24 lg:pb-0">
        <Outlet />
      </main>

      <footer className="relative z-10 mt-20 border-t border-line bg-black/30">
        <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
          <div className="md:col-span-2">
            <Logo />
            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">
              ANIVERSE is an open anime encyclopedia, discovery engine and release archive. It indexes metadata from public sources and never hosts or streams copyrighted episodes. Cover artwork is hotlinked from rights-holder CDNs for identification only.
            </p>
            {stats && (
              <p className="mt-4 text-xs text-muted">
                {stats.publicIndexed.toLocaleString()} titles indexed · {stats.upcoming.toLocaleString()} upcoming · {stats.studios.toLocaleString()} studios · updated {dataStore.meta ? new Date(dataStore.meta.lastUpdated).toLocaleDateString() : '—'}
              </p>
            )}
          </div>
          <nav aria-label="Explore">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Explore</p>
            <ul className="mt-3 space-y-2 text-sm">
              {NAV.map((n) => <li key={n.to}><Link className="text-muted hover:text-electric" to={n.to}>{n.label}</Link></li>)}
            </ul>
          </nav>
          <nav aria-label="About">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">UNIVERSE</p>
            <ul className="mt-3 space-y-2 text-sm">
              <li><Link className="text-muted hover:text-electric" to="/compare">Comparison Lab</Link></li>
              <li><Link className="text-muted hover:text-electric" to="/characters">Characters</Link></li>
              <li><Link className="text-muted hover:text-electric" to="/knowledge">Knowledge Hub</Link></li>
              <li><Link className="text-muted hover:text-electric" to="/data-status">Data Status & Sources</Link></li>
              <li><Link className="text-muted hover:text-electric" to="/about">About & Attribution</Link></li>
            </ul>
          </nav>
        </div>
        <div className="border-t border-line py-4 text-center text-xs text-muted">
          EVERY STORY. EVERY WORLD. EVERY ANIME. · ANIVERSE is a fan-made informational archive and is not affiliated with AniList, studios, or publishers of the works indexed.
        </div>
      </footer>

      {/* Mobile bottom navigation */}
      <nav className="glass fixed bottom-0 left-0 right-0 z-40 border-t border-line lg:hidden" aria-label="Mobile">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {[
            { to: '/', label: 'Home', icon: Home, end: true },
            { to: '/library', label: 'Library', icon: LibraryBig },
            { to: '/sky', label: 'Sky', icon: Telescope },
            { to: '/discovery', label: 'Discover', icon: Shuffle },
            { to: '/my-universe', label: 'Mine', icon: UserRound },
          ].map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold ${isActive ? 'text-electric' : 'text-muted'}`}>
              <item.icon className="h-5 w-5" aria-hidden /> {item.label}
            </NavLink>
          ))}
        </div>
      </nav>

      <SearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">{children}</div>;
}

export function PageHeader({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: string }) {
  return (
    <header className="mb-6">
      {eyebrow && <p className="text-xs font-bold uppercase tracking-[0.2em] text-electric">{eyebrow}</p>}
      <h1 className="font-display mt-1 text-3xl font-black tracking-tight text-mist sm:text-4xl">{title}</h1>
      {description && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted sm:text-base">{description}</p>}
    </header>
  );
}
