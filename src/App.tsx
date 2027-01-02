import { Component, Suspense, lazy, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { Layout } from './components/Layout';
import { Home } from './pages/Home';
import { NotFoundPage } from './pages/InfoPages';

const Library = lazy(() => import('./pages/Library').then((m) => ({ default: m.Library })));
const AnimeDetailPage = lazy(() => import('./pages/AnimeDetail').then((m) => ({ default: m.AnimeDetailPage })));
const Upcoming = lazy(() => import('./pages/Upcoming').then((m) => ({ default: m.Upcoming })));
const SeasonsIndex = lazy(() => import('./pages/Seasons').then((m) => ({ default: m.SeasonsIndex })));
const SeasonDetail = lazy(() => import('./pages/Seasons').then((m) => ({ default: m.SeasonDetail })));
const FranchisesIndex = lazy(() => import('./pages/Franchises').then((m) => ({ default: m.FranchisesIndex })));
const FranchiseDetail = lazy(() => import('./pages/Franchises').then((m) => ({ default: m.FranchiseDetail })));
const StudiosIndex = lazy(() => import('./pages/Studios').then((m) => ({ default: m.StudiosIndex })));
const StudioDetail = lazy(() => import('./pages/Studios').then((m) => ({ default: m.StudioDetail })));
const CharactersPage = lazy(() => import('./pages/Characters').then((m) => ({ default: m.CharactersPage })));
const DiscoveryPage = lazy(() => import('./pages/Discovery').then((m) => ({ default: m.DiscoveryPage })));
const MyUniversePage = lazy(() => import('./pages/MyUniverse').then((m) => ({ default: m.MyUniversePage })));
const ComparePage = lazy(() => import('./pages/Compare').then((m) => ({ default: m.ComparePage })));
const SkyPage = lazy(() => import('./pages/Sky').then((m) => ({ default: m.Sky })));
const DataStatusPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.DataStatusPage })));
const AboutPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.AboutPage })));
const KnowledgePage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.KnowledgePage })));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[ANIVERSE] Render error:', error); }
  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-xl px-4 py-24 text-center">
          <h1 className="font-display text-2xl font-black text-mist">A cosmic disturbance occurred</h1>
          <p className="mt-2 text-sm text-muted">Something on this page failed to render. Reloading usually restores the universe.</p>
          <div className="mt-6 flex justify-center gap-3">
            <button type="button" onClick={() => window.location.reload()} className="btn-primary rounded-full px-6 py-3 text-sm font-bold">Reload Page</button>
            <Link to="/" className="rounded-full border border-line bg-panel px-6 py-3 text-sm font-bold text-mist">Go Home</Link>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageFallback() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8" aria-busy="true" aria-label="Loading page">
      <div className="skeleton h-10 w-64 rounded-xl" />
      <div className="skeleton mt-4 h-5 w-full max-w-xl rounded" />
      <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => <div key={i}><div className="skeleton aspect-[2/3] rounded-2xl" /><div className="skeleton mt-2 h-4 w-4/5 rounded" /></div>)}
      </div>
    </div>
  );
}

export function App() {
  const base = import.meta.env.BASE_URL || '/';
  const basename = base === '/' ? undefined : base.replace(/\/+$/, '');
  return (
    <BrowserRouter basename={basename}>
      <AppProvider>
        <ErrorBoundary>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Home />} />
                <Route path="library" element={<Library />} />
                <Route path="anime/:slug" element={<AnimeDetailPage />} />
                <Route path="upcoming" element={<Upcoming />} />
                <Route path="upcoming/:year" element={<Upcoming />} />
                <Route path="seasons" element={<SeasonsIndex />} />
                <Route path="season/:key" element={<SeasonDetail />} />
                <Route path="seasons/:key" element={<SeasonDetail />} />
                <Route path="franchises" element={<FranchisesIndex />} />
                <Route path="franchise/:id" element={<FranchiseDetail />} />
                <Route path="franchises/:id" element={<FranchiseDetail />} />
                <Route path="studios" element={<StudiosIndex />} />
                <Route path="studio/:slug" element={<StudioDetail />} />
                <Route path="studios/:slug" element={<StudioDetail />} />
                <Route path="characters" element={<CharactersPage />} />
                <Route path="discovery" element={<DiscoveryPage />} />
                <Route path="my-universe" element={<MyUniversePage />} />
                <Route path="compare" element={<ComparePage />} />
                <Route path="sky" element={<SkyPage />} />
                <Route path="data-status" element={<DataStatusPage />} />
                <Route path="about" element={<AboutPage />} />
                <Route path="knowledge" element={<KnowledgePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </AppProvider>
    </BrowserRouter>
  );
}
