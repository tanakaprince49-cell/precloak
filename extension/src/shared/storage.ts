/**
 * Storage bridge for the extension.
 *
 * Chrome exposes `chrome.storage`; Firefox exposes the same API as `browser`.
 * Both are promise-capable in the versions we target, so this wrapper keeps the
 * rest of the extension free of namespace checks. If neither exists (unit tests,
 * non-extension contexts) it degrades to an in-memory Map so nothing throws.
 */

type StorageArea = {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  clear(): Promise<void>;
};

function resolveArea(): StorageArea | null {
  const g = globalThis as unknown as {
    chrome?: { storage?: { local?: StorageArea } };
    browser?: { storage?: { local?: StorageArea } };
  };
  const area = g.chrome?.storage?.local ?? g.browser?.storage?.local;
  return area && typeof area.get === 'function' ? area : null;
}

const memory = new Map<string, unknown>();

export async function getValue<T>(key: string, fallback: T): Promise<T> {
  const area = resolveArea();
  if (!area) return (memory.has(key) ? (memory.get(key) as T) : fallback);
  try {
    const record = await area.get(key);
    return (record?.[key] as T) ?? fallback;
  } catch {
    return fallback;
  }
}

export async function setValue(key: string, value: unknown): Promise<boolean> {
  const area = resolveArea();
  if (!area) {
    memory.set(key, value);
    return false;
  }
  try {
    await area.set({ [key]: value });
    return true;
  } catch {
    return false;
  }
}

export async function removeValue(key: string): Promise<void> {
  const area = resolveArea();
  if (!area) {
    memory.delete(key);
    return;
  }
  try {
    await area.remove(key);
  } catch {
    // ignore
  }
}

export async function getAll(): Promise<Record<string, unknown>> {
  const area = resolveArea();
  if (!area) return Object.fromEntries(memory.entries());
  try {
    return await area.get(null);
  } catch {
    return {};
  }
}

export async function clearAll(): Promise<void> {
  const area = resolveArea();
  if (!area) {
    memory.clear();
    return;
  }
  try {
    await area.clear();
  } catch {
    // ignore
  }
}

/** Rough byte footprint of everything Precloak has stored. */
export async function footprintBytes(): Promise<number> {
  const all = await getAll();
  try {
    return new Blob([JSON.stringify(all)]).size;
  } catch {
    return JSON.stringify(all).length;
  }
}
