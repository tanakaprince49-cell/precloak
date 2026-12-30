import { useCallback, useEffect, useState } from 'react';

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
 * the account projection — never a token.
 */
export function useAccount() {
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = (await res.json()) as { account: AccountSummary };
        setAccount(data.account);
      } else {
        setAccount(null);
      }
    } catch {
      setAccount(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signup = useCallback(
    async (email: string, name: string, password: string): Promise<Result> => {
      try {
        const { status, data } = await postJson('/api/auth/signup', { email, name, password });
        if (status === 201) {
          setAccount((data as { account: AccountSummary }).account);
          return { ok: true };
        }
        return { ok: false, error: errorMessage(data, 'Could not create the account.') };
      } catch {
        return { ok: false, error: 'Network error. Try again.' };
      }
    },
    []
  );

  const login = useCallback(async (email: string, password: string): Promise<Result> => {
    try {
      const { status, data } = await postJson('/api/auth/login', { email, password });
      if (status === 200) {
        setAccount((data as { account: AccountSummary }).account);
        return { ok: true };
      }
      return { ok: false, error: errorMessage(data, 'Could not sign in.') };
    } catch {
      return { ok: false, error: 'Network error. Try again.' };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await postJson('/api/auth/logout', {});
    } catch {
      // Signing out locally still matters more than the round trip.
    }
    setAccount(null);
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
          setAccount((data as { account: AccountSummary }).account);
          return { ok: true };
        }
        return { ok: false, error: errorMessage(data, 'Could not save settings.') };
      } catch {
        return { ok: false, error: 'Network error. Try again.' };
      }
    },
    []
  );

  return { account, loading, refresh, signup, login, logout, patchSettings, setAccount };
}
