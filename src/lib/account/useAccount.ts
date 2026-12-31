import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearMirror,
  makeLock,
  patchMirror,
  readMirror,
  verifyLock,
  writeMirror,
  type MirrorKey,
} from './mirror.ts';

export interface AccountSummary {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  plan: 'trial' | 'team';
  credits: number;
  creditsGranted: number;
  creditsUsed: number;
  settings: { lowCreditAlertPct: number; workspace: string };
}

interface Result {
  ok: boolean;
  error?: string;
}

async function postJson(path: string, body: unknown): Promise<{ status: number; data: unknown }> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function errorMessage(data: unknown, fallback: string): string {
  const message = (data as { error?: { message?: string } })?.error?.message;
  return typeof message === 'string' && message.length > 0 ? message : fallback;
}

/**
 * Session state for the customer portal.
 *
 * The session itself lives in an httpOnly cookie, so this hook only ever holds
 * the account projection — never a token… except the restore token, which is not
 * a credential for the API but a signed statement of "this browser owns account
 * X", used to hand the account back after a restart wipes server memory.
 *
 * Order of operations on load:
 *   1. Whatever localStorage remembers, immediately (so the UI never flashes the
 *      signup form at a signed-in person).
 *   2. `GET /api/auth/me`, which is authoritative when the server still knows us.
 *   3. Otherwise `POST /api/auth/restore`, replaying the mirror.
 */
export function useAccount() {
  const [account, setAccountState] = useState<AccountSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const restoreTokenRef = useRef<string | null>(null);
  const accountRef = useRef<AccountSummary | null>(null);

  const persist = useCallback((next: AccountSummary | null) => {
    setAccountState(next);
    if (next) patchMirror({ account: next });
  }, []);

  /** Makes sure the server knows this account again, then returns its view. */
  const ensureServerSession = useCallback(async (): Promise<boolean> => {
    try {
      const me = await fetch('/api/auth/me');
      if (me.ok) return true;
    } catch {
      /* offline: fall through to a restore attempt */
    }

    const mirror = readMirror();
    const token = restoreTokenRef.current ?? mirror?.restoreToken ?? null;
    if (!mirror?.account || !token) return false;

    try {
      const { status, data } = await postJson('/api/auth/restore', {
        restoreToken: token,
        state: {
          ...mirror.account,
          keys: mirror.keys,
          sites: mirror.sites,
        },
      });
      if (status === 200 || status === 201) {
        const body = data as { account: AccountSummary; restoreToken?: string };
        accountRef.current = body.account;
        setAccountState(body.account);
        patchMirror({ account: body.account, restoreToken: body.restoreToken ?? token });
        return true;
      }
    } catch {
      /* fall through */
    }
    return false;
  }, []);

  const ensureRef = useRef(ensureServerSession);
  ensureRef.current = ensureServerSession;

  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      const mirror = readMirror();
      if (mirror?.restoreToken) restoreTokenRef.current = mirror.restoreToken;
      if (mirror?.account && !cancelled) {
        // Optimistic sign-in from the mirror; the server check below corrects it.
        setAccountState(mirror.account);
        accountRef.current = mirror.account;
      }

      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (cancelled) return;
        if (res.ok) {
          const data = (await res.json()) as { account: AccountSummary };
          setAccountState(data.account);
          accountRef.current = data.account;
          patchMirror({ account: data.account });
          return;
        }
        if (res.status === 401) {
          await ensureRef.current();
        }
      } catch {
        /* keep the mirror view */
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const rememberSession = useCallback((body: unknown, lock?: { email: string; password: string }) => {
    const data = body as { account?: AccountSummary; restoreToken?: string };
    if (!data?.account) return;
    const previous = readMirror();
    writeMirror({
      restoreToken: data.restoreToken ?? previous?.restoreToken ?? null,
      account: data.account,
      keys: previous?.keys ?? [],
      sites: previous?.sites ?? [],
      lock: previous?.lock ?? null,
    });
    restoreTokenRef.current = data.restoreToken ?? previous?.restoreToken ?? null;
    setAccountState(data.account);
    accountRef.current = data.account;
    if (lock) {
      void makeLock(lock.email, lock.password).then((created) => {
        if (created) patchMirror({ lock: created });
      });
    }
  }, []);

  const signup = useCallback(
    async (email: string, name: string, password: string): Promise<Result> => {
      try {
        const { status, data } = await postJson('/api/auth/signup', { email, name, password });
        if (status === 201) {
          rememberSession(data, { email, password });
          return { ok: true };
        }
        return { ok: false, error: errorMessage(data, 'Could not create the account.') };
      } catch {
        return { ok: false, error: 'Network error. Try again.' };
      }
    },
    [rememberSession]
  );

  const login = useCallback(
    async (email: string, password: string): Promise<Result> => {
      try {
        const { status, data } = await postJson('/api/auth/login', { email, password });
        if (status === 200) {
          rememberSession(data, { email, password });
          return { ok: true };
        }
        if (status === 401) {
          // The server may have simply forgotten this account. If this browser
          // holds the mirror and the same password, put it back instead of
          // telling the customer their credentials are wrong.
          const mirror = readMirror();
          if (mirror?.restoreToken && mirror.account && (await verifyLock(mirror.lock, email, password))) {
            const restored = await postJson('/api/auth/restore', {
              restoreToken: mirror.restoreToken,
              state: { ...mirror.account, keys: mirror.keys, sites: mirror.sites },
            });
            if (restored.status === 200 || restored.status === 201) {
              rememberSession(restored.data);
              return { ok: true };
            }
          }
        }
        return { ok: false, error: errorMessage(data, 'Could not sign in.') };
      } catch {
        return { ok: false, error: 'Network error. Try again.' };
      }
    },
    [rememberSession]
  );

  const logout = useCallback(async () => {
    try {
      await postJson('/api/auth/logout', {});
    } catch {
      // Signing out locally still matters more than the round trip.
    }
    // The mirror survives: it is what lets this person sign back in after a
    // deploy, and it is the only copy of their keys.
    setAccountState(null);
    accountRef.current = null;
  }, []);

  const forget = useCallback(() => {
    clearMirror();
    restoreTokenRef.current = null;
    setAccountState(null);
    accountRef.current = null;
  }, []);

  const patchSettings = useCallback(
    async (patch: { workspace?: string; lowCreditAlertPct?: number }): Promise<Result> => {
      try {
        const res = await fetch('/api/account/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const next = (data as { account: AccountSummary }).account;
          setAccountState(next);
          accountRef.current = next;
          patchMirror({ account: next });
          return { ok: true };
        }
        return { ok: false, error: errorMessage(data, 'Could not save settings.') };
      } catch {
        return { ok: false, error: 'Network error. Try again.' };
      }
    },
    []
  );

  const setAccount = useCallback((next: AccountSummary | null) => {
    persist(next);
    accountRef.current = next;
  }, [persist]);

  /** Keys this browser remembers, secrets included — replayed on restore. */
  const mirroredKeys = useCallback((): MirrorKey[] => readMirror()?.keys ?? [], []);
  const rememberKeys = useCallback((keys: MirrorKey[]) => patchMirror({ keys }), []);

  return {
    account,
    loading,
    refresh: ensureServerSession,
    ensureServerSession,
    signup,
    login,
    logout,
    forget,
    patchSettings,
    setAccount,
    mirroredKeys,
    rememberKeys,
  };
}

export type UseAccount = ReturnType<typeof useAccount>;
