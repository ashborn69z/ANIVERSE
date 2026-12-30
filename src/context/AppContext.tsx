import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { dataStore } from '../services/dataService';
import { useCollections, usePersonalLibrary, useSettings } from '../services/store';
import type { AppSettings, CustomCollection, PersonalEntry } from '../types/aniverse';

interface AppContextValue {
  ready: boolean;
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const { settings, update } = useSettings();
  const { personal, update: updatePersonalBase, remove: removePersonalBase, setPersonal } = usePersonalLibrary();
  const { collections, create, toggleInCollection, removeCollection, setCollections } = useCollections();

  useEffect(() => {
    let cancelled = false;
    dataStore.loadAll()
      .then(() => { if (!cancelled) setReady(true); })
      .catch((err) => { if (!cancelled) { setLoadError(String(err?.message || err)); setReady(true); } });
    return () => { cancelled = true; };
  }, []);

  const value: AppContextValue = {
    ready,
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
