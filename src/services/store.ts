import { useCallback, useEffect, useState } from 'react';
import type { AppSettings, CustomCollection, PersonalEntry } from '../types/aniverse';

const LS_PERSONAL = 'aniverse.personal.v1';
const LS_COLLECTIONS = 'aniverse.collections.v1';
const LS_SETTINGS = 'aniverse.settings.v1';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  accent: '#8B5CF6',
  showAdult: false,
  reduceMotion: false,
};

export function usePersonalLibrary() {
  const [personal, setPersonal] = useState<Record<number, PersonalEntry>>(() => read(LS_PERSONAL, {}));
  useEffect(() => write(LS_PERSONAL, personal), [personal]);

  const update = useCallback((id: number, patch: Partial<PersonalEntry>) => {
    setPersonal((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), ...patch, updatedAt: new Date().toISOString() },
    }));
  }, []);

  const remove = useCallback((id: number) => {
    setPersonal((prev) => { const next = { ...prev }; delete next[id]; return next; });
  }, []);

  return { personal, update, remove, setPersonal };
}

export function useCollections() {
  const [collections, setCollections] = useState<CustomCollection[]>(() => read(LS_COLLECTIONS, []));
  useEffect(() => write(LS_COLLECTIONS, collections), [collections]);

  const create = useCallback((name: string) => {
    const col: CustomCollection = {
      id: `col-${Date.now()}`, name, animeIds: [], createdAt: new Date().toISOString(),
    };
    setCollections((prev) => [col, ...prev]);
    return col;
  }, []);

  const toggleInCollection = useCallback((collectionId: string, animeId: number) => {
    setCollections((prev) => prev.map((c) => {
      if (c.id !== collectionId) return c;
      const has = c.animeIds.includes(animeId);
      return { ...c, animeIds: has ? c.animeIds.filter((x) => x !== animeId) : [...c.animeIds, animeId] };
    }));
  }, []);

  const removeCollection = useCallback((id: string) => {
    setCollections((prev) => prev.filter((c) => c.id !== id));
  }, []);

  return { collections, create, toggleInCollection, removeCollection, setCollections };
}

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings>(() => ({ ...DEFAULT_SETTINGS, ...read(LS_SETTINGS, {}) }));
  useEffect(() => {
    write(LS_SETTINGS, settings);
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.style.setProperty('--accent', settings.accent);
    root.classList.toggle('reduce-motion', settings.reduceMotion);
  }, [settings]);
  const update = useCallback((patch: Partial<AppSettings>) => setSettings((p) => ({ ...p, ...patch })), []);
  return { settings, update };
}
