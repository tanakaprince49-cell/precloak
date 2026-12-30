/**
 * Local-only persistence for Precloak Personal.
 *
 * Personal never talks to a server, so the two supported vault modes are:
 *   - `session` (default): everything lives in React memory, gone on reload.
 *   - `device`           : written to this browser's localStorage only.
 *
 * Every access is wrapped: sandboxed iframes and locked-down browsers throw on
 * `localStorage`, and a privacy product must degrade to memory-only rather than
 * crash or silently claim it saved something.
 */

const SETTINGS_KEY = 'precloak.personal.settings.v1';
const SESSIONS_KEY = 'precloak.personal.sessions.v1';
const MAX_SESSIONS = 25;

const memoryFallback = new Map<string, string>();
let availability: boolean | null = null;

function getLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** True when this browser context can actually persist anything. */
export function storageAvailable(): boolean {
  if (availability !== null) return availability;
  const store = getLocalStorage();
  if (!store) {
    availability = false;
    return availability;
  }
  try {
    const probe = '__precloak_probe__';
    store.setItem(probe, '1');
    store.removeItem(probe);
    availability = true;
  } catch {
    availability = false;
  }
  return availability;
}

export function readLocal(key: string): string | null {
  if (storageAvailable()) {
    const store = getLocalStorage();
    try {
      return store ? store.getItem(key) : null;
    } catch {
      return null;
    }
  }
  return memoryFallback.get(key) ?? null;
}

export function writeLocal(key: string, value: string): boolean {
  if (storageAvailable()) {
    const store = getLocalStorage();
    try {
      store?.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
  memoryFallback.set(key, value);
  return false;
}

export function removeLocal(key: string): void {
  memoryFallback.delete(key);
  const store = getLocalStorage();
  try {
    store?.removeItem(key);
  } catch {
    // ignore
  }
}

export function clearPersonalStorage(): void {
  memoryFallback.clear();
  removeLocal(SETTINGS_KEY);
  removeLocal(SESSIONS_KEY);
}

/** Approximate bytes Precloak Personal occupies on this device. */
export function storageFootprintBytes(): number {
  const settings = readLocal(SETTINGS_KEY) ?? '';
  const sessions = readLocal(SESSIONS_KEY) ?? '';
  return new Blob([settings, sessions]).size;
}

export const KEYS = { SETTINGS_KEY, SESSIONS_KEY, MAX_SESSIONS } as const;

export function readJson<T>(key: string, fallback: T): T {
  const raw = readLocal(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): boolean {
  try {
    return writeLocal(key, JSON.stringify(value));
  } catch {
    return false;
  }
}
