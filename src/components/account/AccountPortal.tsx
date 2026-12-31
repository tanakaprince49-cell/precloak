import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BadgePanel } from './BadgePanel.tsx';
import {
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Check,
  Copy,
  CreditCard,
  KeyRound,
  LifeBuoy,
  Loader2,
  LogOut,
  Plus,
  Settings as SettingsIcon,
  ShieldCheck,
  ScrollText,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { AccountSummary, useAccount } from '../../lib/account/useAccount.ts';

interface UsageBucket {
  date: string;
  credits: number;
  requests: number;
  masked: number;
}

interface AccountKey {
  id: string;
  name: string;
  prefix: string;
  environment: 'test' | 'live';
  scopes: string[];
  requestCount: number;
  lastUsedAt: string | null;
  status: 'active' | 'revoked';
  createdAt: string;
}

interface LogEntry {
  id: string;
  ts: string;
  endpoint: 'scan' | 'chat' | 'stream';
  masked: number;
  credits: number;
  categories: string[];
  status: number;
  keyPrefix: string;
}

interface Pack {
  id: string;
  label: string;
  credits: number;
  priceUsd: number;
}

type PortalTab = 'overview' | 'keys' | 'badge' | 'logs' | 'billing' | 'settings' | 'support';

const TABS: Array<{ id: PortalTab; label: string; icon: typeof BarChart3 }> = [
  { id: 'overview', label: 'Dashboard', icon: BarChart3 },
  { id: 'keys', label: 'API keys', icon: KeyRound },
  { id: 'badge', label: 'Badge', icon: BadgeCheck },
  { id: 'logs', label: 'Logs', icon: ScrollText },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

const RANGES = [7, 14, 30] as const;

/** Shapes mirrored keys like the server's list so the table can render either. */
function mirroredKeysAsList(
  keys: Array<{
    id: string;
    name: string;
    prefix: string;
    environment: 'live' | 'test';
    scopes: string[];
    createdAt: string;
  }>
): AccountKey[] {
  return keys.map((key) => ({
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    environment: key.environment,
    scopes: key.scopes,
    requestCount: 0,
    lastUsedAt: null,
    status: 'active' as const,
    createdAt: key.createdAt,
  }));
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

function shortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/* ------------------------------------------------------------------- chart */

function CreditsChart({ usage, range }: { usage: UsageBucket[]; range: number }) {
  const max = Math.max(1, ...usage.map((bucket) => bucket.credits));
  const total = usage.reduce((sum, bucket) => sum + bucket.credits, 0);
  const labelEvery = range <= 7 ? 1 : range <= 14 ? 2 : 5;

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Credits used</p>
          <p className="mt-1 font-display text-[22px] font-semibold leading-none text-[#0B1528]">
            {formatNumber(total)}
          </p>
        </div>
        <p className="text-[11px] text-[#8497B3]">
          last {range} days · peak {formatNumber(max)}
        </p>
      </div>

      <div className="mt-4 flex h-40 items-end gap-[3px] sm:gap-1.5">
        {usage.map((bucket) => {
          const height = bucket.credits === 0 ? 2 : Math.max(6, Math.round((bucket.credits / max) * 100));
          return (
            <div key={bucket.date} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className={`w-full rounded-t-[3px] transition-all ${
                  bucket.credits === 0
                    ? 'bg-slate-900/[0.06]'
                    : 'bg-gradient-to-t from-blue-600/85 via-sky-500/85 to-sky-400/90 group-hover:from-blue-600 group-hover:to-sky-400'
                }`}
                style={{ height: `${height}%`, minHeight: bucket.credits === 0 ? 2 : 6 }}
              />
              <div className="pointer-events-none absolute -top-9 z-10 hidden whitespace-nowrap rounded-lg bg-[#0B1528] px-2 py-1 text-[10px] font-medium text-white group-hover:block">
                {formatNumber(bucket.credits)} credits · {bucket.requests} req
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex gap-[3px] sm:gap-1.5">
        {usage.map((bucket, index) => (
          <span key={bucket.date} className="flex-1 text-center text-[9px] text-[#A9B6C8]">
            {index % labelEvery === 0 ? shortDate(bucket.date) : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ panels */

function OverviewPanel({
  account,
  usage,
  totals,
  logs,
  range,
  onRange,
  onNavigate,
  loading,
}: {
  account: AccountSummary;
  usage: UsageBucket[];
  totals: { creditsInRange: number; requestsInRange: number; maskedInRange: number };
  logs: LogEntry[];
  range: number;
  onRange: (days: number) => void;
  onNavigate: (tab: PortalTab) => void;
  loading: boolean;
}) {
  const pctLeft = account.creditsGranted > 0 ? Math.round((account.credits / account.creditsGranted) * 100) : 0;
  const low = pctLeft <= account.settings.lowCreditAlertPct;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <section className="lg-surface rounded-3xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Credits left</p>
          <p className="mt-2 font-display text-[38px] font-semibold leading-none tracking-[-0.03em] text-[#0B1528]">
            {formatNumber(account.credits)}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-900/[0.07]">
            <div
              className={`h-full rounded-full ${low ? 'bg-gradient-to-r from-amber-400 to-orange-500' : 'bg-gradient-to-r from-blue-600 to-sky-400'}`}
              style={{ width: `${Math.max(2, Math.min(100, pctLeft))}%` }}
            />
          </div>
          <p className="mt-2 text-[10.5px] text-[#8497B3]">
            {formatNumber(account.creditsUsed)} used of {formatNumber(account.creditsGranted)} granted ·{' '}
            {account.plan === 'team' ? 'Team' : 'Trial'}
          </p>
          {low ? (
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-amber-700 underline decoration-amber-400/60 underline-offset-2"
            >
              Running low — top up
            </button>
          ) : null}
        </section>

        <section className="lg-surface rounded-3xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">
            Requests · {range}d
          </p>
          <p className="mt-2 font-display text-[38px] font-semibold leading-none tracking-[-0.03em] text-[#0B1528]">
            {formatNumber(totals.requestsInRange)}
          </p>
          <p className="mt-2 text-[10.5px] text-[#8497B3]">
            {formatNumber(totals.maskedInRange)} sensitive values replaced
          </p>
        </section>

        <section className="lg-surface rounded-3xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Credit cost</p>
          <p className="mt-2 font-display text-[38px] font-semibold leading-none tracking-[-0.03em] text-[#0B1528]">
            1<span className="text-[16px] font-medium text-[#8497B3]">/value</span>
          </p>
          <p className="mt-2 text-[10.5px] leading-relaxed text-[#8497B3]">
            One credit per masked value, minimum one per request.
          </p>
        </section>
      </div>

      <section className="lg-surface rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-blue-600" />
            <h2 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[#0B1528]">
              Usage
            </h2>
          </div>
          <div className="flex rounded-xl bg-slate-900/[0.04] p-0.5">
            {RANGES.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => onRange(option)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  range === option ? 'bg-white text-[#0B1528] shadow-sm' : 'text-[#64748B] hover:text-[#0B1528]'
                }`}
              >
                {option}d
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          {loading ? (
            <p className="py-10 text-center text-[12px] text-[#8497B3]">Loading usage…</p>
          ) : (
            <CreditsChart usage={usage} range={range} />
          )}
        </div>
      </section>

      <section className="lg-surface overflow-hidden rounded-3xl">
        <header className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
          <h2 className="font-display text-[14px] font-semibold text-[#0B1528]">Recent requests</h2>
          <button
            type="button"
            onClick={() => onNavigate('logs')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800"
          >
            All logs <ArrowUpRight className="h-3 w-3" />
          </button>
        </header>
        {logs.length === 0 ? (
          <p className="px-5 py-8 text-center text-[11.5px] leading-relaxed text-[#8497B3]">
            No traffic yet. Create a key and send your first request — it will show up here with counts,
            categories and timing, never payloads.
          </p>
        ) : (
          <div className="divide-y divide-blue-200/30">
            {logs.slice(0, 6).map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5">
                <span className="font-mono text-[10.5px] text-[#8497B3]">
                  {new Date(entry.ts).toLocaleTimeString()}
                </span>
                <span className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.04em] text-blue-700">
                  {entry.endpoint}
                </span>
                <span className="text-[11.5px] text-[#3A5173]">{entry.masked} masked</span>
                <span className="text-[11.5px] text-[#8497B3]">{entry.credits} credits</span>
                <span className="ml-auto text-[10.5px] text-[#8497B3]">{entry.categories.join(', ')}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function KeysPanel({
  onCredits,
  account,
}: {
  onCredits: () => void;
  account: ReturnType<typeof useAccount>;
}) {
  const [keys, setKeys] = useState<AccountKey[]>([]);
  const [name, setName] = useState('');
  const [environment, setEnvironment] = useState<'live' | 'test'>('live');
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      let res = await fetch('/api/account/keys', { cache: 'no-store' });
      if (res.status === 401 && (await account.ensureServerSession())) {
        // The process forgot this account; the restore replayed its keys too.
        res = await fetch('/api/account/keys', { cache: 'no-store' });
      }
      if (res.ok) {
        setKeys(((await res.json()) as { keys: AccountKey[] }).keys);
        return;
      }
      // Offline or unrestorable: show what this browser remembers.
      setKeys(mirroredKeysAsList(account.mirroredKeys()));
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const payload = JSON.stringify({
        name: name.trim() || 'Default key',
        environment,
        scopes: ['scan', 'chat'],
      });
      const send = () =>
        fetch('/api/account/keys', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });

      let res = await send();
      if (res.status === 401 && (await account.ensureServerSession())) {
        res = await send();
      }

      const data = (await res.json()) as {
        secret?: string;
        key?: { id: string; prefix: string; createdAt: string };
        error?: { message: string };
      };
      if (!res.ok || !data.secret || !data.key) {
        setError(data.error?.message ?? 'Could not create the key.');
        return;
      }

      // Keep the secret in this browser's mirror so the key survives a restart
      // and can be handed back to the server with the account.
      account.rememberKeys([
        ...account.mirroredKeys(),
        {
          id: data.key.id,
          name: name.trim() || 'Default key',
          prefix: data.key.prefix,
          environment,
          scopes: ['scan', 'chat'],
          secret: data.secret,
          createdAt: data.key.createdAt,
        },
      ]);

      setSecret(data.secret);
      setName('');
      await load();
    } catch {
      setError('Network error. Try again.');
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (id: string) => {
    await fetch(`/api/account/keys/${id}`, { method: 'DELETE' });
    account.rememberKeys(account.mirroredKeys().filter((key) => key.id !== id));
    await load();
  };

  const copy = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="lg-surface rounded-3xl p-5">
        <h2 className="font-display text-[15px] font-semibold text-[#0B1528]">Create an API key</h2>
        <p className="mt-1 text-[11.5px] text-[#64748B]">
          Keys are shown once and stored as SHA-256 digests. Traffic on a key is billed to this account.
        </p>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Key name, e.g. production-api"
            maxLength={80}
            className="saas-input min-w-0 flex-1 rounded-xl px-3 py-2 text-[12.5px]"
          />
          <div className="flex rounded-xl bg-slate-900/[0.04] p-0.5">
            {(['live', 'test'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setEnvironment(option)}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.04em] transition-colors ${
                  environment === option ? 'bg-white text-[#0B1528] shadow-sm' : 'text-[#8497B3]'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void create()}
            disabled={creating}
            className="btn-primary-saas inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Create key
          </button>
        </div>

        {error ? <p className="mt-2 text-[11px] font-semibold text-red-600">{error}</p> : null}

        <AnimatePresence>
          {secret ? (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-3 rounded-2xl border border-emerald-400/40 bg-emerald-50/70 p-3.5"
            >
              <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-900">
                <ShieldCheck className="h-3.5 w-3.5" /> Copy it now — it is never shown again
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-white/85 px-3 py-2 font-mono text-[11px] text-[#0B1528] ring-1 ring-inset ring-emerald-500/20">
                  {secret}
                </code>
                <button
                  type="button"
                  onClick={() => void copy()}
                  className="btn-secondary-saas inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-semibold"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSecret(null)}
                className="mt-2 text-[10.5px] font-semibold text-emerald-800 underline decoration-emerald-400/60 underline-offset-2"
              >
                I have stored it
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </section>

      <section className="lg-surface overflow-hidden rounded-3xl">
        <header className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
          <h2 className="font-display text-[14px] font-semibold text-[#0B1528]">Your keys</h2>
          <span className="text-[10.5px] text-[#8497B3]">{keys.filter((k) => k.status === 'active').length} active</span>
        </header>

        {loading ? (
          <p className="px-5 py-8 text-center text-[12px] text-[#8497B3]">Loading keys…</p>
        ) : keys.length === 0 ? (
          <p className="px-5 py-8 text-center text-[11.5px] text-[#8497B3]">
            No keys yet. Create one above to start protecting requests.
          </p>
        ) : (
          <div className="divide-y divide-blue-200/30">
            {keys.map((key) => (
              <div key={key.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3">
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.05em] ring-1 ring-inset ${
                    key.environment === 'test'
                      ? 'bg-blue-500/10 text-blue-700 ring-blue-500/25'
                      : 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25'
                  }`}
                >
                  {key.environment}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-[12px] font-semibold ${key.status === 'revoked' ? 'text-[#A9B6C8] line-through' : 'text-[#0B1528]'}`}>
                    {key.name}
                  </p>
                  <p className="font-mono text-[10.5px] text-[#8497B3]">{key.prefix}••••••••••••</p>
                </div>
                <span className="tabular-nums text-[10.5px] text-[#8497B3]">
                  {key.requestCount} calls
                  {key.lastUsedAt ? ` · ${new Date(key.lastUsedAt).toLocaleDateString()}` : ' · unused'}
                </span>
                {key.status === 'active' ? (
                  <button
                    type="button"
                    onClick={() => void revoke(key.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/[0.08] bg-white/70 px-2 py-1 text-[10.5px] font-semibold text-[#64748B] transition-colors hover:border-red-300 hover:text-red-600"
                  >
                    <Trash2 className="h-2.5 w-2.5" /> Revoke
                  </button>
                ) : (
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#A9B6C8]">revoked</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <button
        type="button"
        onClick={onCredits}
        className="text-[11px] font-semibold text-blue-700 hover:text-blue-800"
      >
        ← Back to dashboard
      </button>
    </div>
  );
}

function LogsPanel({ onCredits }: { onCredits: () => void }) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/account/logs?limit=100', { cache: 'no-store' });
        if (res.ok) setLogs(((await res.json()) as { logs: LogEntry[] }).logs);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="space-y-4">
      <section className="lg-surface overflow-hidden rounded-3xl">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b lg-hairline px-5 py-3.5">
          <h2 className="font-display text-[15px] font-semibold text-[#0B1528]">Request log</h2>
          <span className="text-[10.5px] text-[#8497B3]">
            metadata only — no prompts, no values, ever
          </span>
        </header>

        {loading ? (
          <p className="px-5 py-8 text-center text-[12px] text-[#8497B3]">Loading…</p>
        ) : logs.length === 0 ? (
          <p className="px-5 py-10 text-center text-[11.5px] leading-relaxed text-[#8497B3]">
            Nothing here yet. Send a request with one of your keys and it will appear with counts,
            categories, timing and status.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b lg-hairline text-[10px] uppercase tracking-[0.06em] text-[#8497B3]">
                  <th className="px-5 py-2 font-semibold">Time</th>
                  <th className="px-3 py-2 font-semibold">Endpoint</th>
                  <th className="px-3 py-2 font-semibold">Masked</th>
                  <th className="px-3 py-2 font-semibold">Credits</th>
                  <th className="px-3 py-2 font-semibold">Categories</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-5 py-2 font-semibold">Key</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-200/25">
                {logs.map((entry) => (
                  <tr key={entry.id} className="text-[11.5px] text-[#3A5173]">
                    <td className="whitespace-nowrap px-5 py-2 font-mono text-[10.5px] text-[#8497B3]">
                      {new Date(entry.ts).toLocaleString()}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.04em] text-blue-700">
                        {entry.endpoint}
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular-nums">{entry.masked}</td>
                    <td className="px-3 py-2 tabular-nums">{entry.credits}</td>
                    <td className="max-w-[220px] truncate px-3 py-2 text-[11px] text-[#64748B]">
                      {entry.categories.join(', ') || '—'}
                    </td>
                    <td className={`px-3 py-2 font-semibold ${entry.status < 300 ? 'text-emerald-700' : 'text-red-600'}`}>
                      {entry.status}
                    </td>
                    <td className="px-5 py-2 font-mono text-[10.5px] text-[#8497B3]">{entry.keyPrefix || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <button type="button" onClick={onCredits} className="text-[11px] font-semibold text-blue-700 hover:text-blue-800">
        ← Back to dashboard
      </button>
    </div>
  );
}

function BillingPanel({
  packs,
  account,
  onTopUp,
  busy,
  note,
  onCredits,
}: {
  packs: Pack[];
  account: AccountSummary;
  onTopUp: (packId: string) => void;
  busy: string | null;
  note: string | null;
  onCredits: () => void;
}) {
  return (
    <div className="space-y-4">
      <section className="lg-surface rounded-3xl p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Balance</p>
            <p className="mt-1 font-display text-[30px] font-semibold leading-none text-[#0B1528]">
              {formatNumber(account.credits)} <span className="text-[13px] font-medium text-[#8497B3]">credits</span>
            </p>
          </div>
          <p className="max-w-xs text-[10.5px] leading-relaxed text-[#8497B3]">
            One credit per masked value, minimum one per request. Credits never expire.
          </p>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        {packs.map((pack) => (
          <section key={pack.id} className="lg-surface flex flex-col rounded-3xl p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">{pack.label}</p>
            <p className="mt-2 font-display text-[26px] font-semibold leading-none text-[#0B1528]">
              {formatNumber(pack.credits)}
            </p>
            <p className="mt-1 text-[10.5px] text-[#8497B3]">credits</p>
            <p className="mt-4 text-[15px] font-semibold text-[#0B1528]">${pack.priceUsd}</p>
            <button
              type="button"
              onClick={() => onTopUp(pack.id)}
              disabled={busy !== null}
              className="btn-primary-saas mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-semibold disabled:opacity-50"
            >
              {busy === pack.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />}
              Top up
            </button>
          </section>
        ))}
      </div>

      {note ? (
        <p className="rounded-2xl bg-emerald-500/10 px-4 py-2.5 text-[11.5px] font-medium text-emerald-800">{note}</p>
      ) : null}

      <p className="text-[10.5px] leading-relaxed text-[#8497B3]">
        This build uses a demo checkout: credits are granted instantly and no card is taken. Wire Stripe to{' '}
        <code className="font-mono">POST /api/account/topup</code> to make it real.
      </p>

      <button type="button" onClick={onCredits} className="text-[11px] font-semibold text-blue-700 hover:text-blue-800">
        ← Back to dashboard
      </button>
    </div>
  );
}

function SettingsPanel({
  account,
  onSave,
  onSignOut,
  onForget,
  saving,
  note,
}: {
  account: AccountSummary;
  onSave: (patch: { workspace?: string; lowCreditAlertPct?: number }) => void;
  onSignOut: () => void;
  onForget: () => void;
  saving: boolean;
  note: string | null;
}) {
  const [workspace, setWorkspace] = useState(account.settings.workspace);
  const [threshold, setThreshold] = useState(account.settings.lowCreditAlertPct);

  return (
    <div className="space-y-4">
      <section className="lg-surface rounded-3xl p-5">
        <h2 className="font-display text-[15px] font-semibold text-[#0B1528]">Account</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8497B3]">Email</span>
            <input
              value={account.email}
              readOnly
              className="saas-input mt-1 w-full rounded-xl px-3 py-2 text-[12.5px] text-[#64748B]"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8497B3]">Workspace</span>
            <input
              value={workspace}
              onChange={(event) => setWorkspace(event.target.value)}
              className="saas-input mt-1 w-full rounded-xl px-3 py-2 text-[12.5px]"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8497B3]">
              Low-credit alert at {threshold}%
            </span>
            <input
              type="range"
              min={5}
              max={80}
              step={5}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="mt-3 w-full accent-blue-600"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSave({ workspace, lowCreditAlertPct: threshold })}
            disabled={saving}
            className="btn-primary-saas inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-semibold disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Save changes
          </button>
          {note ? <span className="text-[11px] font-medium text-[#3A5173]">{note}</span> : null}
        </div>
      </section>

      <section className="lg-surface rounded-3xl p-5">
        <h2 className="font-display text-[15px] font-semibold text-[#0B1528]">Session</h2>
        <p className="mt-1 text-[11.5px] text-[#64748B]">
          Signed in since {new Date(account.createdAt).toLocaleDateString()}. Your session cookie is
          httpOnly and lasts 30 days.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/[0.09] bg-white/70 px-3 py-2 text-[12px] font-semibold text-[#64748B] transition-colors hover:border-red-300 hover:text-red-600"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
          <button
            type="button"
            onClick={onForget}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/[0.09] bg-white/70 px-3 py-2 text-[12px] font-semibold text-[#64748B] transition-colors hover:border-red-300 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" /> Forget this browser
          </button>
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[#8497B3]">
          This browser keeps a copy of your account so it survives a restart — signing out keeps it,
          forgetting deletes it, including the keys stored here.
        </p>
      </section>
    </div>
  );
}

function SupportPanel({ onNavigateDocs }: { onNavigateDocs: () => void }) {
  const links = [
    {
      title: 'API reference',
      body: 'Endpoints, cURL, SDKs and a streaming example — already filled in with your origin.',
      action: onNavigateDocs,
      label: 'Open docs',
    },
    {
      title: 'Connectors (Claude, ChatGPT)',
      body: 'Add Precloak as a remote MCP connector so the tools work inside your AI apps.',
      action: () => window.open('https://github.com/tanakaprince49-cell/precloak/blob/main/mcp/README.md', '_blank'),
      label: 'Read the guide',
    },
    {
      title: 'Something broken?',
      body: 'Email support with your account id and request id — we can trace a call without seeing its payload.',
      action: () => window.open('mailto:support@precloak.dev', '_blank'),
      label: 'Email support',
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {links.map((link) => (
        <section key={link.title} className="lg-surface flex flex-col rounded-3xl p-5">
          <h2 className="font-display text-[15px] font-semibold text-[#0B1528]">{link.title}</h2>
          <p className="mt-1.5 flex-1 text-[11.5px] leading-relaxed text-[#64748B]">{link.body}</p>
          <button
            type="button"
            onClick={link.action}
            className="mt-3 inline-flex w-fit items-center gap-1 rounded-lg border border-slate-900/[0.08] bg-white/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-[#3A5173] hover:border-blue-300 hover:text-blue-700"
          >
            {link.label} <ArrowUpRight className="h-3 w-3" />
          </button>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------- shell */

export function AccountPortal({
  account,
  onSignOut,
  onOpenDocs,
}: {
  account: ReturnType<typeof useAccount>;
  onSignOut: () => void;
  onOpenDocs: () => void;
}) {
  const [tab, setTab] = useState<PortalTab>('overview');
  const [days, setDays] = useState<number>(14);
  const [overview, setOverview] = useState<{
    usage: UsageBucket[];
    totals: { creditsInRange: number; requestsInRange: number; maskedInRange: number };
  } | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [settingsNote, setSettingsNote] = useState<string | null>(null);

  const setAccount = account.setAccount;
  const current = account.account!;

  const loadOverview = useCallback(
    async (range: number) => {
      setLoading(true);
      try {
        const [overviewRes, logsRes] = await Promise.all([
          fetch(`/api/account/overview?days=${range}`, { cache: 'no-store' }),
          fetch('/api/account/logs?limit=20', { cache: 'no-store' }),
        ]);
        if (overviewRes.ok) {
          const data = (await overviewRes.json()) as {
            account?: AccountSummary;
            usage: UsageBucket[];
            totals: { creditsInRange: number; requestsInRange: number; maskedInRange: number };
            packs: Pack[];
          };
          setOverview({ usage: data.usage, totals: data.totals });
          setPacks(data.packs ?? []);
          // Keep the header chip and the credits card in step with live usage.
          if (data.account) setAccount(data.account);
        }
        if (logsRes.ok) setLogs(((await logsRes.json()) as { logs: LogEntry[] }).logs);
      } finally {
        setLoading(false);
      }
    },
    [setAccount]
  );

  // Refetch whenever the dashboard tab is shown so credits, the chart and the
  // recent-request list reflect traffic sent since the last visit.
  useEffect(() => {
    if (tab === 'overview') void loadOverview(days);
  }, [tab, days, loadOverview]);

  const topUp = async (packId: string) => {
    setBusyPack(packId);
    setNote(null);
    try {
      const res = await fetch('/api/account/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pack: packId }),
      });
      const data = (await res.json()) as { account?: AccountSummary; pack?: Pack; error?: { message: string } };
      if (!res.ok || !data.account) {
        setNote(data.error?.message ?? 'Top-up failed.');
        return;
      }
      account.setAccount(data.account);
      setNote(`${formatNumber(data.pack?.credits ?? 0)} credits added.`);
    } finally {
      setBusyPack(null);
    }
  };

  const saveSettings = async (patch: { workspace?: string; lowCreditAlertPct?: number }) => {
    setSaving(true);
    const result = await account.patchSettings(patch);
    setSettingsNote(result.ok ? 'Saved.' : (result.error ?? 'Could not save.'));
    setSaving(false);
    window.setTimeout(() => setSettingsNote(null), 2500);
  };

  const totals = useMemo(
    () => overview?.totals ?? { creditsInRange: 0, requestsInRange: 0, maskedInRange: 0 },
    [overview]
  );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[212px_1fr]">
      {/* Portal sidebar */}
      <aside className="lg-surface h-fit rounded-3xl p-2.5 lg:sticky lg:top-4">
        <div className="hidden px-2.5 pb-2.5 pt-1.5 lg:block">
          <p className="truncate text-[12.5px] font-semibold text-[#0B1528]">{current.settings.workspace}</p>
          <p className="truncate text-[10.5px] text-[#8497B3]">{current.email}</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto pb-0.5 lg:block lg:space-y-0.5 lg:overflow-visible lg:pb-0">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2 text-left text-[12px] font-semibold transition-colors lg:w-full ${
                  active
                    ? 'bg-gradient-to-r from-blue-600 to-sky-500 text-white shadow-sm'
                    : 'text-[#3A5173] hover:bg-white/70'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="mt-2 hidden border-t border-blue-200/40 px-2.5 pt-2.5 lg:block">
          <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Credits left</p>
          <p className="font-display text-[17px] font-semibold leading-tight text-[#0B1528]">
            {formatNumber(current.credits)}
          </p>
        </div>
      </aside>

      {/* Panel */}
      <div className="min-w-0">
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {tab === 'overview' ? (
              <OverviewPanel
                account={current}
                usage={overview?.usage ?? []}
                totals={totals}
                logs={logs}
                range={days}
                onRange={setDays}
                onNavigate={setTab}
                loading={loading}
              />
            ) : null}
            {tab === 'keys' ? <KeysPanel onCredits={() => setTab('overview')} account={account} /> : null}
            {tab === 'badge' ? <BadgePanel /> : null}
            {tab === 'logs' ? <LogsPanel onCredits={() => setTab('overview')} /> : null}
            {tab === 'billing' ? (
              <BillingPanel
                packs={packs}
                account={current}
                onTopUp={topUp}
                busy={busyPack}
                note={note}
                onCredits={() => setTab('overview')}
              />
            ) : null}
            {tab === 'settings' ? (
              <SettingsPanel
                account={current}
                onSave={saveSettings}
                onSignOut={onSignOut}
                onForget={() => {
                  account.forget();
                  onSignOut();
                }}
                saving={saving}
                note={settingsNote}
              />
            ) : null}
            {tab === 'support' ? <SupportPanel onNavigateDocs={onOpenDocs} /> : null}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
