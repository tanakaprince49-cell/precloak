import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Check, Copy, KeyRound, Loader2, Plus, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react';

interface KeyPolicy {
  enabledCategories?: Record<string, boolean>;
  restoreCategories?: string[];
}

interface CategoryMeta {
  id: string;
  label: string;
  group: 'secret' | 'personal' | 'custom';
  restorableByPolicy: boolean;
  defaultEnabled: boolean;
}

interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  requestCount: number;
  revoked: boolean;
  status: 'active' | 'revoked';
  scopes: string[];
  environment: 'test' | 'live';
  policy: KeyPolicy;
}

interface ApiKeysResponse {
  keys: ApiKeySummary[];
  authRequired: boolean;
  maxKeys: number;
  scopes: string[];
  enforceHint: string;
}

interface ApiKeysPanelProps {
  onKeyCreated: (secret: string) => void;
  currentKey: string;
}

const SCOPE_LABELS: Record<string, string> = {
  scan: 'Dry-run scans',
  chat: 'Chat completions',
};

export function ApiKeysPanel({ onKeyCreated, currentKey }: ApiKeysPanelProps) {
  const [data, setData] = useState<ApiKeysResponse | null>(null);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['scan', 'chat']);
  const [environment, setEnvironment] = useState<'live' | 'test'>('live');
  const [catalog, setCatalog] = useState<CategoryMeta[]>([]);
  const [creating, setCreating] = useState(false);
  const [freshSecret, setFreshSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [policyFor, setPolicyFor] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ enabled: Record<string, boolean>; restore: string[] }>({
    enabled: {},
    restore: [],
  });
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyNote, setPolicyNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [keysRes, rulesRes] = await Promise.all([fetch('/api/keys'), fetch('/api/rules')]);
      if (keysRes.ok) setData((await keysRes.json()) as ApiKeysResponse);
      if (rulesRes.ok) {
        const rules = (await rulesRes.json()) as { catalog?: CategoryMeta[] };
        setCatalog(rules.catalog ?? []);
      }
    } catch {
      setError('Could not reach the gateway control plane.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!name.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), scopes, environment }),
      });
      const payload = (await res.json()) as { secret?: string; error?: { message: string } };
      if (!res.ok || !payload.secret) {
        setError(payload.error?.message ?? 'Key creation failed.');
        return;
      }
      setFreshSecret(payload.secret);
      onKeyCreated(payload.secret);
      setName('');
      await load();
    } catch {
      setError('Network error while creating the key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      const res = await fetch(`/api/keys/${id}`, { method: 'DELETE' });
      if (res.ok) await load();
    } catch {
      setError('Could not revoke that key.');
    }
  };

  const openPolicy = (key: ApiKeySummary) => {
    if (policyFor === key.id) {
      setPolicyFor(null);
      return;
    }
    const enabled: Record<string, boolean> = {};
    for (const meta of catalog) {
      const override = key.policy?.enabledCategories?.[meta.id];
      enabled[meta.id] = typeof override === 'boolean' ? override : meta.defaultEnabled;
    }
    setDraft({ enabled, restore: [...(key.policy?.restoreCategories ?? [])] });
    setPolicyNote(null);
    setPolicyFor(key.id);
  };

  const savePolicy = async (id: string) => {
    if (savingPolicy) return;
    setSavingPolicy(true);
    setPolicyNote(null);
    try {
      const res = await fetch(`/api/keys/${id}/policy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy: { enabledCategories: draft.enabled, restoreCategories: draft.restore } }),
      });
      const payload = (await res.json()) as { warning?: string; error?: { message: string } };
      if (!res.ok) {
        setPolicyNote(payload.error?.message ?? 'Could not save that policy.');
        return;
      }
      setPolicyNote(payload.warning ?? 'Policy saved. New requests on this key use it immediately.');
      await load();
    } catch {
      setPolicyNote('Network error while saving the policy.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const resetPolicy = async (id: string) => {
    try {
      await fetch(`/api/keys/${id}/policy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy: {} }),
      });
      setPolicyFor(null);
      setPolicyNote(null);
      await load();
    } catch {
      setPolicyNote('Network error while resetting the policy.');
    }
  };

  const copySecret = async () => {
    if (!freshSecret) return;
    try {
      await navigator.clipboard.writeText(freshSecret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const activeKeys = data?.keys.filter((k) => k.status === 'active') ?? [];

  return (
    <section className="lg-surface overflow-hidden rounded-3xl">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b lg-hairline px-5 py-4">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 text-blue-600">
            <KeyRound className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[#0B1528]">
              Gateway keys
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[#64748B]">
              Issue scoped credentials for your services. Secrets are shown once and stored only as digests.
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.05em] ring-1 ring-inset ${
            data?.authRequired
              ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25'
              : 'bg-amber-500/10 text-amber-800 ring-amber-500/30'
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${data?.authRequired ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {data?.authRequired ? 'auth enforced' : 'open access'}
        </span>
      </header>

      <div className="space-y-4 p-5">
        {/* Create */}
        <div className="rounded-2xl border border-slate-900/[0.07] bg-white/55 p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreate();
              }}
              placeholder="Key name, e.g. production-api"
              maxLength={80}
              className="saas-input min-w-0 flex-1 rounded-xl px-3 py-2 text-[12.5px]"
            />
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={!name.trim() || creating || activeKeys.length >= (data?.maxKeys ?? 20)}
              className="btn-primary-saas inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Create key
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Scopes</span>
            {(data?.scopes ?? ['scan', 'chat']).map((scope) => {
              const checked = scopes.includes(scope);
              return (
                <label
                  key={scope}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-[#3A5173]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setScopes((prev) =>
                        prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
                      )
                    }
                    className="h-3 w-3 rounded border-slate-300 text-blue-600"
                  />
                  {SCOPE_LABELS[scope] ?? scope}
                </label>
              );
            })}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Env</span>
            {(['live', 'test'] as const).map((env) => (
              <button
                key={env}
                type="button"
                onClick={() => setEnvironment(env)}
                className={`rounded-lg px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.04em] ring-1 ring-inset transition-colors ${
                  environment === env
                    ? env === 'live'
                      ? 'bg-emerald-500/12 text-emerald-700 ring-emerald-500/30'
                      : 'bg-blue-500/12 text-blue-700 ring-blue-500/30'
                    : 'bg-white/60 text-[#8497B3] ring-slate-900/[0.07] hover:text-[#526480]'
                }`}
              >
                pc_{env}_
              </button>
            ))}
            <span className="text-[10.5px] text-[#8497B3]">
              Keys carry their own categories and restore allowlist — edit any key below.
            </span>
          </div>

          {data ? <p className="mt-2 text-[10.5px] text-[#7A8BA6]">{data.enforceHint}</p> : null}
          {error ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-600">
              <AlertTriangle className="h-3 w-3" />
              {error}
            </p>
          ) : null}
        </div>

        {/* Fresh secret */}
        <AnimatePresence>
          {freshSecret ? (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="rounded-2xl border border-emerald-400/40 bg-emerald-50/70 p-4"
            >
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-emerald-900">
                <ShieldCheck className="h-3.5 w-3.5" />
                Copy this now — it is never shown again
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-white/85 px-3 py-2 font-mono text-[11.5px] text-[#0B1528] ring-1 ring-inset ring-emerald-500/20">
                  {freshSecret}
                </code>
                <button
                  type="button"
                  onClick={() => void copySecret()}
                  className="btn-secondary-saas inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-semibold"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="mt-2 text-[10.5px] leading-relaxed text-emerald-900/80">
                It has been loaded into this session automatically, so the Playground and API docs will use it
                immediately. Auth is now enforced on /api/v1/*.
              </p>
              <button
                type="button"
                onClick={() => setFreshSecret(null)}
                className="mt-1.5 text-[10.5px] font-semibold text-emerald-800 underline decoration-emerald-400/60 underline-offset-2"
              >
                I have stored it — dismiss
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* List */}
        {loading ? (
          <p className="py-6 text-center text-[12px] text-[#8497B3]">Loading keys…</p>
        ) : activeKeys.length === 0 ? (
          <p className="rounded-2xl bg-slate-900/[0.03] px-4 py-5 text-center text-[11.5px] leading-relaxed text-[#7A8BA6]">
            No active keys. The gateway stays open for local development until you issue one.
          </p>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-900/[0.07]">
            <div className="divide-y divide-blue-200/30">
              {activeKeys.map((key) => (
                <div key={key.id}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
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
                    <p className="truncate text-[12px] font-semibold text-[#0B1528]">{key.name}</p>
                    <p className="font-mono text-[10.5px] text-[#8497B3]">{key.prefix}••••••••••••••••</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {key.scopes.map((scope) => (
                      <span
                        key={scope}
                        className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.04em] text-blue-700"
                      >
                        {scope}
                      </span>
                    ))}
                  </div>
                  <span className="tabular-nums text-[10.5px] text-[#8497B3]">
                    {key.requestCount} calls
                    {key.lastUsedAt ? ` · ${new Date(key.lastUsedAt).toLocaleTimeString()}` : ' · unused'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openPolicy(key)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                      policyFor === key.id
                        ? 'border-blue-400/60 bg-blue-500/10 text-blue-700'
                        : 'border-slate-900/[0.08] bg-white/70 text-[#64748B] hover:border-blue-300 hover:text-blue-700'
                    }`}
                  >
                    <SlidersHorizontal className="h-2.5 w-2.5" />
                    Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRevoke(key.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/[0.08] bg-white/70 px-2 py-1 text-[10.5px] font-semibold text-[#64748B] transition-colors hover:border-red-300 hover:text-red-600"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                    Revoke
                  </button>
                </div>

                <AnimatePresence>
                  {policyFor === key.id ? (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden border-t border-blue-200/30 bg-white/45"
                    >
                      <div className="space-y-3 px-4 py-3">
                        <div>
                          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">
                            Scan for
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {catalog.map((meta) => {
                              const on = draft.enabled[meta.id] ?? meta.defaultEnabled;
                              return (
                                <button
                                  key={meta.id}
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      enabled: { ...prev.enabled, [meta.id]: !on },
                                    }))
                                  }
                                  className={`rounded-lg px-2 py-1 text-[10.5px] font-medium ring-1 ring-inset transition-colors ${
                                    on
                                      ? 'bg-blue-500/10 text-blue-700 ring-blue-500/25'
                                      : 'bg-white/70 text-[#94A3B8] ring-slate-900/[0.07] hover:text-[#526480]'
                                  }`}
                                >
                                  {meta.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">
                            Restore in replies
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {catalog
                              .filter((meta) => meta.restorableByPolicy)
                              .map((meta) => {
                                const on = draft.restore.includes(meta.id);
                                return (
                                  <button
                                    key={meta.id}
                                    type="button"
                                    onClick={() =>
                                      setDraft((prev) => ({
                                        ...prev,
                                        restore: on
                                          ? prev.restore.filter((id) => id !== meta.id)
                                          : [...prev.restore, meta.id],
                                      }))
                                    }
                                    className={`rounded-lg px-2 py-1 text-[10.5px] font-medium ring-1 ring-inset transition-colors ${
                                      on
                                        ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25'
                                        : 'bg-white/70 text-[#94A3B8] ring-slate-900/[0.07] hover:text-[#526480]'
                                    }`}
                                  >
                                    {meta.label}
                                  </button>
                                );
                              })}
                          </div>
                          <p className="mt-1.5 text-[10px] text-[#8497B3]">
                            Secrets are never restorable, whatever you pick here.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void savePolicy(key.id)}
                            disabled={savingPolicy}
                            className="btn-primary-saas inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                          >
                            {savingPolicy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                            Save policy
                          </button>
                          <button
                            type="button"
                            onClick={() => void resetPolicy(key.id)}
                            className="rounded-lg border border-slate-900/[0.08] bg-white/70 px-2.5 py-1.5 text-[11px] font-semibold text-[#64748B] hover:border-slate-300"
                          >
                            Reset to operator default
                          </button>
                          {policyNote ? (
                            <span className="text-[10.5px] font-medium text-[#3A5173]">{policyNote}</span>
                          ) : null}
                        </div>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
                </div>
              ))}
            </div>
          </div>
        )}

        {currentKey ? (
          <p className="text-[10.5px] text-[#8497B3]">
            This dashboard is currently sending{' '}
            <code className="font-mono text-[#526077]">{currentKey.slice(0, 14)}…</code> with gateway requests.
            Keys are held in memory only and never written to storage.
          </p>
        ) : null}
      </div>
    </section>
  );
}
