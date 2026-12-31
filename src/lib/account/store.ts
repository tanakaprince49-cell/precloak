import crypto from 'node:crypto';
import {
  CREDIT_PACKS,
  MIN_CREDITS_PER_REQUEST,
  STARTER_CREDITS,
  type Account,
  type AccountLogEntry,
  type AccountSettings,
  type PublicAccount,
  type UsageBucket,
} from './types.ts';

/**
 * In-memory account store.
 *
 * Same trade-off as the rest of the gateway: no database, so it resets with the
 * process. Everything is shaped so a real persistence layer can implement the
 * same methods.
 */

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LOGS_PER_ACCOUNT = 200;
const MAX_USAGE_DAYS = 90;

interface Session {
  accountId: string;
  createdAt: number;
  lastSeenAt: number;
}

export interface ChargeInput {
  endpoint: AccountLogEntry['endpoint'];
  maskedCount: number;
  categories: string[];
  status?: number;
  keyPrefix?: string;
}

export interface ChargeResult {
  ok: boolean;
  cost: number;
  remaining: number;
  reason?: 'insufficient_credits';
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function toPublic(account: Account): PublicAccount {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    createdAt: account.createdAt,
    plan: account.plan,
    credits: account.credits,
    creditsGranted: account.creditsGranted,
    creditsUsed: account.creditsUsed,
    settings: { ...account.settings },
  };
}

export class AccountStore {
  private accounts: Account[] = [];
  private sessions = new Map<string, Session>();
  private usage = new Map<string, Map<string, UsageBucket>>();
  private logs = new Map<string, AccountLogEntry[]>();

  /* --------------------------------------------------------------- accounts */

  create(params: {
    email: string;
    name: string;
    passwordHash: string;
    salt: string;
  }): { ok: true; account: PublicAccount } | { ok: false; error: string } {
    const email = params.email.trim().toLowerCase();
    if (this.accounts.some((account) => account.email === email)) {
      return { ok: false, error: 'An account already exists for that email.' };
    }

    const account: Account = {
      id: `acct_${crypto.randomBytes(6).toString('hex')}`,
      email,
      name: params.name.trim().slice(0, 60) || email.split('@')[0],
      createdAt: new Date().toISOString(),
      passwordHash: params.passwordHash,
      salt: params.salt,
      plan: 'trial',
      credits: STARTER_CREDITS,
      creditsGranted: STARTER_CREDITS,
      creditsUsed: 0,
      settings: { lowCreditAlertPct: 20, workspace: 'Default workspace' },
    };

    this.accounts.unshift(account);
    this.usage.set(account.id, new Map());
    this.logs.set(account.id, []);
    return { ok: true, account: toPublic(account) };
  }

  /**
   * Puts an account back after the process forgot it.
   *
   * Used by `POST /api/auth/restore` with a signed restore token. When the account
   * already exists nothing is overwritten — server state always wins over the
   * browser mirror. Balance is only adopted when the account is genuinely new,
   * which is the honest approximation: without a database, the last balance the
   * browser saw is the best number available.
   */
  restore(params: {
    id: string;
    email: string;
    name: string;
    credits: number;
    creditsGranted: number;
    creditsUsed: number;
    plan?: 'trial' | 'team';
    settings?: Partial<AccountSettings>;
    createdAt?: string;
  }): { account: PublicAccount; created: boolean } {
    const existing = this.findById(params.id);
    if (existing) return { account: toPublic(existing), created: false };

    const email = params.email.trim().toLowerCase();
    const clash = this.findByEmail(email);
    if (clash) return { account: toPublic(clash), created: false };

    const credits = Number.isFinite(params.credits) ? Math.max(0, Math.trunc(params.credits)) : STARTER_CREDITS;
    const granted = Number.isFinite(params.creditsGranted)
      ? Math.max(credits, Math.trunc(params.creditsGranted))
      : Math.max(credits, STARTER_CREDITS);

    const account: Account = {
      id: params.id,
      email,
      name: (params.name || email.split('@')[0]).slice(0, 60),
      createdAt: params.createdAt ?? new Date().toISOString(),
      passwordHash: '',
      salt: '',
      plan: params.plan === 'team' ? 'team' : 'trial',
      credits,
      creditsGranted: granted,
      creditsUsed: Number.isFinite(params.creditsUsed)
        ? Math.max(0, Math.trunc(params.creditsUsed))
        : Math.max(0, granted - credits),
      settings: {
        lowCreditAlertPct: params.settings?.lowCreditAlertPct ?? 20,
        workspace: params.settings?.workspace ?? 'Default workspace',
      },
    };

    this.accounts.unshift(account);
    this.usage.set(account.id, new Map());
    this.logs.set(account.id, []);
    return { account: toPublic(account), created: true };
  }

  findById(id: string): Account | null {
    return this.accounts.find((account) => account.id === id) ?? null;
  }

  findByEmail(email: string): Account | null {
    const normalized = email.trim().toLowerCase();
    return this.accounts.find((account) => account.email === normalized) ?? null;
  }

  publicView(id: string): PublicAccount | null {
    const account = this.findById(id);
    return account ? toPublic(account) : null;
  }

  updateSettings(id: string, patch: Partial<AccountSettings>): PublicAccount | null {
    const account = this.findById(id);
    if (!account) return null;
    if (typeof patch.lowCreditAlertPct === 'number' && Number.isFinite(patch.lowCreditAlertPct)) {
      account.settings.lowCreditAlertPct = Math.min(100, Math.max(0, Math.round(patch.lowCreditAlertPct)));
    }
    if (typeof patch.workspace === 'string' && patch.workspace.trim().length > 0) {
      account.settings.workspace = patch.workspace.trim().slice(0, 60);
    }
    return toPublic(account);
  }

  /* --------------------------------------------------------------- sessions */

  createSession(accountId: string): { token: string; expiresAt: string } {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.sessions.set(token, { accountId, createdAt: now, lastSeenAt: now });
    return { token, expiresAt: new Date(now + SESSION_TTL_MS).toISOString() };
  }

  accountForSession(token: string | undefined): PublicAccount | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.now() - session.createdAt > SESSION_TTL_MS) {
      this.sessions.delete(token);
      return null;
    }
    session.lastSeenAt = Date.now();
    return this.publicView(session.accountId);
  }

  destroySession(token: string | undefined): void {
    if (token) this.sessions.delete(token);
  }

  /* ---------------------------------------------------------------- credits */

  /**
   * Charges an account for one protected request.
   *
   * One credit per masked value, floor of one credit per request, so a clean
   * request still costs something and a prompt stuffed with secrets cannot be
   * underwritten.
   */
  charge(accountId: string, input: ChargeInput): ChargeResult {
    const account = this.findById(accountId);
    if (!account) return { ok: false, cost: 0, remaining: 0, reason: 'insufficient_credits' };

    const cost = Math.max(MIN_CREDITS_PER_REQUEST, input.maskedCount);
    if (account.credits < cost) {
      return { ok: false, cost, remaining: account.credits, reason: 'insufficient_credits' };
    }

    account.credits -= cost;
    account.creditsUsed += cost;
    this.recordUsage(accountId, cost, input.maskedCount);
    this.recordLog(accountId, { ...input, credits: cost });
    return { ok: true, cost, remaining: account.credits };
  }

  topUp(id: string, packId: string): { ok: true; account: PublicAccount } | { ok: false; error: string } {
    const account = this.findById(id);
    if (!account) return { ok: false, error: 'Account not found.' };
    const pack = CREDIT_PACKS.find((candidate) => candidate.id === packId);
    if (!pack) return { ok: false, error: 'Unknown credit pack.' };

    account.credits += pack.credits;
    account.creditsGranted += pack.credits;
    account.plan = 'team';
    return { ok: true, account: toPublic(account) };
  }

  /* ------------------------------------------------------- usage & activity */

  usageSeries(accountId: string, days = 14): UsageBucket[] {
    const buckets = this.usage.get(accountId) ?? new Map<string, UsageBucket>();
    const span = Math.min(MAX_USAGE_DAYS, Math.max(1, days));
    const series: UsageBucket[] = [];

    for (let offset = span - 1; offset >= 0; offset -= 1) {
      const date = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
      series.push(buckets.get(date) ?? { date, credits: 0, requests: 0, masked: 0 });
    }
    return series;
  }

  logsFor(accountId: string, limit = 50): AccountLogEntry[] {
    return (this.logs.get(accountId) ?? []).slice(0, Math.max(1, limit));
  }

  private recordUsage(accountId: string, credits: number, masked: number): void {
    let buckets = this.usage.get(accountId);
    if (!buckets) {
      buckets = new Map();
      this.usage.set(accountId, buckets);
    }
    const date = todayUtc();
    const bucket = buckets.get(date) ?? { date, credits: 0, requests: 0, masked: 0 };
    bucket.credits += credits;
    bucket.requests += 1;
    bucket.masked += masked;
    buckets.set(date, bucket);
  }

  private recordLog(accountId: string, entry: ChargeInput & { credits: number }): void {
    const list = this.logs.get(accountId) ?? [];
    list.unshift({
      id: `log_${crypto.randomBytes(5).toString('hex')}`,
      ts: new Date().toISOString(),
      endpoint: entry.endpoint,
      masked: entry.maskedCount,
      credits: entry.credits,
      categories: [...entry.categories],
      status: entry.status ?? 200,
      keyPrefix: entry.keyPrefix ?? '',
    });
    this.logs.set(accountId, list.slice(0, MAX_LOGS_PER_ACCOUNT));
  }

  /** Test helper. */
  reset(): void {
    this.accounts = [];
    this.sessions.clear();
    this.usage.clear();
    this.logs.clear();
  }
}

export const accountStore = new AccountStore();
