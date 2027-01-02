import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { dataStore, type DataPhase } from '../services/dataService';
import { useCollections, usePersonalLibrary, useSettings } from '../services/store';
import type { AppSettings, CustomCollection, PersonalEntry } from '../types/aniverse';

interface AppContextValue {
  ready: boolean;
  /** Bumped whenever more catalogue data lands, so memos can recompute. */
  dataVersion: number;
  /** `core` = fast subset painted, `full` = complete catalogue loaded. */
  dataPhase: DataPhase;
  loadError: string | null;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  personal: Record<number, PersonalEntry>;
  updatePersonal: (id: number, patch: Partial<PersonalEntry>) => void;
  removePersonal: (id: number) => void;
  importPersonal: (data: Record<number, PersonalEntry>) => void;
  collections: CustomCollection[];
  createCollection: (name: string) => CustomCollection;
  toggleInCollection: (collectionId: string, animeId: number) => void;
  removeCollection: (id: string) => void;
  importCollections: (cols: CustomCollection[]) => void;
}

const Ctx = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const [dataPhase, setDataPhase] = useState<DataPhase>('idle');
  const [loadError, setLoadError] = useState<string | null>(null);
  const { settings, update } = useSettings();
  const { personal, update: updatePersonalBase, remove: removePersonalBase, setPersonal } = usePersonalLibrary();
  const { collections, create, toggleInCollection, removeCollection, setCollections } = useCollections();

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = dataStore.subscribe(() => {
      setDataVersion(dataStore.version);
      setDataPhase(dataStore.phase);
    });
    // Paint as soon as the slim catalogue is in; the full library streams in
    // afterwards and pages update through dataVersion.
    dataStore
      .loadCore()
      .then(() => {
        if (cancelled) return;
        setReady(true);
        setDataPhase(dataStore.phase);
        return dataStore.loadAll().then(() => { if (!cancelled) setDataPhase(dataStore.phase); });
      })
      .catch((err) => {
        if (!cancelled) { setLoadError(String(err?.message || err)); setReady(true); }
      });
    return () => { cancelled = true; unsubscribe(); };
  }, []);

  const value: AppContextValue = {
    ready,
    dataVersion,
    dataPhase,
    loadError,
    settings,
    updateSettings: update,
    personal,
    updatePersonal: updatePersonalBase,
    removePersonal: removePersonalBase,
    importPersonal: (data) => setPersonal((prev) => ({ ...prev, ...data })),
    collections,
    createCollection: create,
    toggleInCollection,
    removeCollection,
    importCollections: (cols) => setCollections((prev) => [...cols, ...prev]),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
