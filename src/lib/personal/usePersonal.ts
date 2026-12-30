import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KEYS, clearPersonalStorage, readJson, storageAvailable, storageFootprintBytes, writeJson } from './storage.ts';
import { createDefaultPersonalRules, createDefaultPersonalSettings } from './engine.ts';
import type {
  MaskStyle,
  PersonalRules,
  PersonalSession,
  PersonalSettings,
  ShieldResult,
  VaultEntry,
} from './types.ts';

export interface SaveSessionInput {
  title: string;
  style: MaskStyle;
  result: ShieldResult;
}

export interface UsePersonalReturn {
  settings: PersonalSettings;
  updateSettings: (patch: Partial<PersonalSettings>) => void;
  updateRules: (patch: Partial<PersonalRules>) => void;
  resetSettings: () => void;

  sessions: PersonalSession[];
  activeSessionId: string | null;
  activeEntries: VaultEntry[];
  activeSession: PersonalSession | null;
  saveSession: (input: SaveSessionInput) => PersonalSession;
  deleteSession: (id: string) => void;
  selectSession: (id: string | null) => void;
  wipeEverything: () => void;

  storageReady: boolean;
  persisted: boolean;
  footprintBytes: number;
}

function loadSettings(): PersonalSettings {
  const stored = readJson<Partial<PersonalSettings> | null>(KEYS.SETTINGS_KEY, null);
  const base = createDefaultPersonalSettings();
  if (!stored) return base;

  return {
    style: stored.style ?? base.style,
    vaultMode: stored.vaultMode ?? base.vaultMode,
    restoreCategories: stored.restoreCategories ?? base.restoreCategories,
    rules: {
      ...createDefaultPersonalRules(),
      ...(stored.rules ?? {}),
      enabledCategories: {
        ...base.rules.enabledCategories,
        ...(stored.rules?.enabledCategories ?? {}),
      },
    },
  };
}

function loadSessions(settings: PersonalSettings): PersonalSession[] {
  if (settings.vaultMode !== 'device') return [];
  const stored = readJson<PersonalSession[]>(KEYS.SESSIONS_KEY, []);
  return Array.isArray(stored) ? stored.slice(0, KEYS.MAX_SESSIONS) : [];
}

function makeId(): string {
  const bytes = new Uint8Array(6);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `ps_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Single source of truth for the Personal workspace.
 *
 * Session mode keeps the vault in memory only; device mode mirrors it to
 * localStorage. Switching to session mode actively deletes what was on disk,
 * because "memory only" has to actually mean it.
 */
export function usePersonal(): UsePersonalReturn {
  const [settings, setSettings] = useState<PersonalSettings>(() => loadSettings());
  const [sessions, setSessions] = useState<PersonalSession[]>(() => loadSessions(loadSettings()));
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [footprintBytes, setFootprintBytes] = useState<number>(0);
  const storageReady = useMemo(() => storageAvailable(), []);
  const firstSettingsRun = useRef(true);

  const persistSettings = useCallback((next: PersonalSettings) => {
    if (next.vaultMode === 'device') {
      writeJson(KEYS.SETTINGS_KEY, next);
    } else {
      // Session mode promises a clean disk: remove any previously written rules.
      writeJson(KEYS.SETTINGS_KEY, { style: next.style, vaultMode: next.vaultMode });
    }
    setFootprintBytes(storageFootprintBytes());
  }, []);

  useEffect(() => {
    if (firstSettingsRun.current) {
      firstSettingsRun.current = false;
      return;
    }
    persistSettings(settings);
  }, [settings, persistSettings]);

  useEffect(() => {
    if (settings.vaultMode === 'device') {
      writeJson(KEYS.SESSIONS_KEY, sessions.slice(0, KEYS.MAX_SESSIONS));
    } else {
      writeJson(KEYS.SESSIONS_KEY, []);
    }
    setFootprintBytes(storageFootprintBytes());
  }, [sessions, settings.vaultMode]);

  const updateSettings = useCallback((patch: Partial<PersonalSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));

    // Leaving device mode must not leave readable values behind on disk.
    if (patch.vaultMode === 'session') {
      setSessions([]);
      setActiveSessionId(null);
    }
  }, []);

  const updateRules = useCallback((patch: Partial<PersonalRules>) => {
    setSettings((prev) => ({ ...prev, rules: { ...prev.rules, ...patch } }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings((prev) => ({ ...createDefaultPersonalSettings(), vaultMode: prev.vaultMode }));
  }, []);

  const saveSession = useCallback(({ title, style, result }: SaveSessionInput): PersonalSession => {
    const session: PersonalSession = {
      id: makeId(),
      title: title.trim() || 'Untitled session',
      createdAt: new Date().toISOString(),
      style,
      maskedText: result.maskedText,
      entries: result.entries,
      total: result.total,
      counts: result.counts,
    };
    setSessions((prev) => [session, ...prev].slice(0, KEYS.MAX_SESSIONS));
    setActiveSessionId(session.id);
    return session;
  }, []);

  const deleteSession = useCallback((id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    setActiveSessionId((prev) => (prev === id ? null : prev));
  }, []);

  const wipeEverything = useCallback(() => {
    clearPersonalStorage();
    setSessions([]);
    setActiveSessionId(null);
    setSettings((prev) => ({ ...createDefaultPersonalSettings(), vaultMode: prev.vaultMode }));
    setFootprintBytes(0);
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const activeEntries = useMemo(() => {
    if (activeSession) return activeSession.entries;
    return sessions[0]?.entries ?? [];
  }, [activeSession, sessions]);

  return {
    settings,
    updateSettings,
    updateRules,
    resetSettings,
    sessions,
    activeSessionId,
    activeEntries,
    activeSession,
    saveSession,
    deleteSession,
    selectSession: setActiveSessionId,
    wipeEverything,
    storageReady,
    persisted: storageReady && settings.vaultMode === 'device',
    footprintBytes,
  };
}
