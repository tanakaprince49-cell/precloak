import type { AccountSummary } from './useAccount.ts';

/**
 * The browser half of the account.
 *
 * This build has no database: the gateway keeps accounts in memory, so a deploy
 * or a serverless cold start forgets them. The portal therefore mirrors its own
 * account here — profile, balance, keys, and a signed restore token — and hands it
 * back to `/api/auth/restore` when the server no longer recognises the session.
 *
 * What this is: the fix for "I signed up and it vanished".
 * What this is not: a security boundary. localStorage is readable by anything
 * running on this origin, so the mirrored key secrets and the local password
 * proof protect against a reload, not against an attacker on the machine. Keys are
 * still stored as SHA-256 digests server-side, and secrets are never restorable in
 * a response.
 */

const STORAGE_KEY = 'precloak.account.v1';

export interface MirrorKey {
  id: string;
  name: string;
  prefix: string;
  environment: 'live' | 'test';
  scopes: string[];
  secret: string;
  createdAt: string;
}

export interface MirrorSite {
  id: string;
  label: string;
  domain: string;
  createdAt: string;
}

export interface MirrorState {
  restoreToken: string | null;
  account: AccountSummary | null;
  keys: MirrorKey[];
  /** Badge sites, so an installed snippet keeps resolving after a cold start. */
  sites: MirrorSite[];
  /** Local convenience check so a returning visitor can unlock the mirror. */
  lock: { email: string; salt: string; hash: string } | null;
  savedAt: string;
}

function storage(): Storage | null {
  try {
    const probe = '__pc_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    // Sandboxed iframe, private mode, or storage disabled: stay in memory.
    return null;
  }
}

let memoryFallback: MirrorState | null = null;

export function readMirror(): MirrorState | null {
  const store = storage();
  if (!store) return memoryFallback;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MirrorState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      restoreToken: typeof parsed.restoreToken === 'string' ? parsed.restoreToken : null,
      account: (parsed.account as AccountSummary) ?? null,
      keys: Array.isArray(parsed.keys) ? (parsed.keys as MirrorKey[]) : [],
      sites: Array.isArray(parsed.sites) ? (parsed.sites as MirrorSite[]) : [],
      lock: (parsed.lock as MirrorState['lock']) ?? null,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeMirror(next: Omit<MirrorState, 'savedAt'>): void {
  const value: MirrorState = { ...next, savedAt: new Date().toISOString() };
  const store = storage();
  if (!store) {
    memoryFallback = value;
    return;
  }
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    memoryFallback = value;
  }
}

export function patchMirror(patch: Partial<Omit<MirrorState, 'savedAt'>>): void {
  const current = readMirror();
  if (!current) return;
  writeMirror({ ...current, ...patch });
}

export function clearMirror(): void {
  const store = storage();
  memoryFallback = null;
  try {
    store?.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to clear */
  }
}

/* ------------------------------------------------------------ local unlock */

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function digest(salt: string, email: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${email.trim().toLowerCase()}:${password}`);
  if (globalThis.crypto?.subtle) {
    return toHex(await globalThis.crypto.subtle.digest('SHA-256', data));
  }
  // No WebCrypto (insecure origin): a weak but deterministic fallback that only
  // ever gates this browser's own mirror.
  let hash = 0;
  for (const byte of data) hash = (hash * 31 + byte) % 0xffffffff;
  return hash.toString(16);
}

export async function makeLock(email: string, password: string): Promise<MirrorState['lock']> {
  const salt =
    globalThis.crypto?.getRandomValues
      ? toHex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer)
      : Math.random().toString(16).slice(2);
  return { email: email.trim().toLowerCase(), salt, hash: await digest(salt, email, password) };
}

export async function verifyLock(
  lock: MirrorState['lock'],
  email: string,
  password: string
): Promise<boolean> {
  if (!lock) return false;
  if (lock.email !== email.trim().toLowerCase()) return false;
  return (await digest(lock.salt, email, password)) === lock.hash;
}

export function newLocalId(prefix: string): string {
  const bytes = globalThis.crypto?.getRandomValues
    ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)))
    : Array.from({ length: 6 }, () => Math.floor(Math.random() * 256));
  return `${prefix}_${bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
