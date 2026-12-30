import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BellRing,
  Check,
  Lock,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { CATEGORY_MAP } from '../lib/dataveil/patterns.ts';
import type { DetectionCategory } from '../lib/dataveil/types.ts';
import type {
  AlertPayload,
  AlertSeverity,
  PublicWebhookConfig,
  WebhookDeliveryRecord,
} from '../lib/dataveil/webhooks.ts';

interface AlertsViewProps {
  webhooks: PublicWebhookConfig[];
  deliveries: WebhookDeliveryRecord[];
  highSeverityCategories: DetectionCategory[];
  onRefresh: () => void;
}

export function AlertsView({
  webhooks,
  deliveries,
  highSeverityCategories,
  onRefresh,
}: AlertsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [signingSecret, setSigningSecret] = useState('');
  const [minSeverity, setMinSeverity] = useState<AlertSeverity>('high');
  const [selectedCategories, setSelectedCategories] = useState<DetectionCategory[]>([]);
  const [triggerOnScan, setTriggerOnScan] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [lastPreviewPayload, setLastPreviewPayload] = useState<AlertPayload | null>(null);

  const flashNotice = (msg: string) => {
    setNoticeMsg(msg);
    setTimeout(() => setNoticeMsg(null), 2600);
  };

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setUrl('');
    setSigningSecret('');
    setMinSeverity('high');
    setSelectedCategories([]);
    setTriggerOnScan(false);
  };

  const startEdit = (wh: PublicWebhookConfig) => {
    setEditingId(wh.id);
    setName(wh.name);
    setUrl(wh.url);
    setSigningSecret('');
    setMinSeverity(wh.minSeverity);
    setSelectedCategories(wh.categories);
    setTriggerOnScan(wh.triggerOnScan);
    setErrorMsg(null);
  };

  const toggleCategoryFilter = (cat: DetectionCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);
    try {
      const endpoint = editingId ? `/api/webhooks/${editingId}` : '/api/webhooks';
      const method = editingId ? 'PUT' : 'POST';
      const body: Record<string, unknown> = {
        name,
        url,
        minSeverity,
        categories: selectedCategories,
        triggerOnScan,
      };
      if (signingSecret.trim().length > 0) {
        body.signingSecret = signingSecret.trim();
      }

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? 'Could not save webhook endpoint.');
        return;
      }
      resetForm();
      flashNotice(editingId ? 'Webhook updated' : 'Webhook added');
      onRefresh();
    } catch {
      setErrorMsg('Network error saving webhook endpoint.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (wh: PublicWebhookConfig) => {
    setErrorMsg(null);
    const res = await fetch(`/api/webhooks/${wh.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !wh.enabled }),
    });
    if (res.ok) {
      flashNotice(`${wh.name} ${!wh.enabled ? 'active' : 'paused'}`);
      onRefresh();
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    const res = await fetch(`/api/webhooks/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (editingId === id) resetForm();
      flashNotice('Webhook removed');
      onRefresh();
    }
  };

  const handleTest = async (wh: PublicWebhookConfig, dryRun: boolean) => {
    setErrorMsg(null);
    setTestingId(`${wh.id}:${dryRun ? 'dry' : 'live'}`);
    try {
      const res = await fetch(`/api/webhooks/${wh.id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? 'Webhook test failed.');
        return;
      }
      setLastPreviewPayload(data.payload as AlertPayload);
      flashNotice(
        dryRun
          ? 'Simulated alert recorded'
          : data.delivery?.status === 'delivered'
          ? `Delivered (HTTP ${data.delivery.httpStatus})`
          : `Delivery ${data.delivery?.status}`
      );
      onRefresh();
    } finally {
      setTestingId(null);
    }
  };

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
    } catch {
      return iso;
    }
  };

  const totalDelivered = deliveries.filter((d) => d.status === 'delivered').length;
  const totalFailed = deliveries.filter((d) => d.status !== 'delivered').length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1528] sm:text-4xl">
            Webhook alerts
          </h1>
          <p className="mt-1.5 text-sm text-[#526480]">
            Instant HMAC-signed alerts whenever DataVeil intercepts high-severity secrets.
          </p>
        </div>
        <AnimatePresence>
          {noticeMsg && (
            <motion.span
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700"
            >
              <Check className="h-3.5 w-3.5" />
              {noticeMsg}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-medium text-red-700"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-red-500" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Bento Stats */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="lg-surface rounded-3xl p-5">
          <p className="text-xs font-semibold text-[#526480]">Active endpoints</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#0B1528] tabular-nums">
            {webhooks.filter((w) => w.enabled).length}
            <span className="ml-1.5 font-sans text-xs font-normal text-[#7E90AC]">
              / {webhooks.length}
            </span>
          </p>
        </div>
        <div className="lg-surface rounded-3xl p-5">
          <p className="text-xs font-semibold text-[#526480]">Delivered alerts</p>
          <p className="mt-2 font-display text-3xl font-bold text-blue-600 tabular-nums">
            {totalDelivered}
          </p>
        </div>
        <div className="lg-surface rounded-3xl p-5">
          <p className="text-xs font-semibold text-[#526480]">Failed or blocked</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#0B1528] tabular-nums">
            {totalFailed}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <div className="space-y-5 xl:col-span-3">
          <section className="lg-surface rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#0B1528]">
                {editingId ? 'Edit webhook endpoint' : 'New webhook endpoint'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold text-[#526480] hover:text-[#0B1528]"
                >
                  Cancel
                </button>
              )}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Endpoint name"
                  className="saas-input rounded-xl px-3.5 py-2.5 text-xs"
                />
                <select
                  value={minSeverity}
                  onChange={(e) => setMinSeverity(e.target.value as AlertSeverity)}
                  className="saas-input rounded-xl px-3.5 py-2.5 text-xs"
                >
                  <option value="high">High & Critical (all secrets)</option>
                  <option value="critical">Critical only (keys, tokens, PEM)</option>
                </select>
              </div>

              <input
                required
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://your-endpoint.example/webhook"
                className="saas-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
              />

              <input
                type="password"
                value={signingSecret}
                onChange={(e) => setSigningSecret(e.target.value)}
                placeholder={`Optional signing secret${editingId ? ' (blank keeps existing)' : ''}`}
                className="saas-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
              />

              <div className="flex flex-wrap gap-1.5">
                {highSeverityCategories.map((cat) => {
                  const active = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleCategoryFilter(cat)}
                      className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                        active
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-800'
                          : 'border-white/90 bg-white/60 text-[#526480] hover:bg-white'
                      }`}
                    >
                      {CATEGORY_MAP[cat]?.label ?? cat}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#526480] select-none">
                  <input
                    type="checkbox"
                    checked={triggerOnScan}
                    onChange={(e) => setTriggerOnScan(e.target.checked)}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  Also trigger on Playground scans
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="btn-primary-saas inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : editingId ? 'Save' : 'Add endpoint'}
                </button>
              </div>
            </form>
          </section>

          <section className="lg-surface rounded-3xl overflow-hidden">
            <div className="border-b lg-hairline px-6 py-4">
              <h2 className="font-display text-base font-semibold text-[#0B1528]">
                Configured webhooks
              </h2>
            </div>

            {webhooks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <div className="lg-well mb-3 flex h-11 w-11 items-center justify-center rounded-2xl text-blue-500">
                  <BellRing className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-[#1E3A63]">No alert endpoints yet</p>
                <p className="mt-1 max-w-xs text-xs text-[#7E90AC]">
                  Add a public HTTPS webhook URL to receive redacted high-severity alerts.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-blue-200/35">
                {webhooks.map((wh) => (
                  <div key={wh.id} className="p-5 space-y-3 hover:bg-white/40 transition-colors">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#0B1528]">
                          {wh.name}{' '}
                          <span className="ml-1.5 text-xs font-normal text-[#526480]">
                            · {wh.minSeverity === 'critical' ? 'Critical only' : 'High & Critical'}
                            {wh.hasSecret ? ' · HMAC' : ''}
                          </span>
                        </p>
                        <p className="mt-0.5 truncate font-mono text-xs text-[#526480]">{wh.url}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggle(wh)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            wh.enabled ? 'bg-blue-600 text-white' : 'bg-slate-200 text-[#526480]'
                          }`}
                        >
                          {wh.enabled ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Edit ${wh.name}`}
                          onClick={() => startEdit(wh)}
                          className="rounded-lg p-1.5 text-[#526480] hover:bg-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${wh.name}`}
                          onClick={() => handleDelete(wh.id)}
                          className="rounded-lg p-1.5 text-[#526480] hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={testingId === `${wh.id}:dry`}
                        onClick={() => handleTest(wh, true)}
                        className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                      >
                        <Send className="h-3 w-3 text-blue-600" />
                        {testingId === `${wh.id}:dry` ? 'Simulating...' : 'Simulate alert'}
                      </button>
                      <button
                        type="button"
                        disabled={testingId === `${wh.id}:live`}
                        onClick={() => handleTest(wh, false)}
                        className="btn-secondary-saas rounded-xl px-3 py-1.5 text-xs font-semibold"
                      >
                        {testingId === `${wh.id}:live` ? 'Sending...' : 'Send live test'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section className="lg-surface flex flex-col rounded-3xl overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between border-b lg-hairline px-6 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B1528]">Payload security</h2>
              <p className="text-xs text-[#526480]">Redacted metadata only</p>
            </div>
            <Lock className="h-4 w-4 text-blue-600" />
          </div>
          {lastPreviewPayload ? (
            <pre className="flex-1 overflow-auto bg-white/30 p-5 font-mono text-[11.5px] leading-5 text-[#18294A]">
              {JSON.stringify(lastPreviewPayload, null, 2)}
            </pre>
          ) : (
            <div className="flex-1 p-6 space-y-3 text-xs text-[#526480]">
              <p className="leading-relaxed">
                Every alert is signed with <code className="font-mono text-[#0B1528]">X-DataVeil-Signature</code> (HMAC-SHA256) and excludes raw prompts and secret values.
              </p>
              <div className="lg-well rounded-2xl p-4 font-mono text-[11px] leading-6 text-[#1E3A63]">
                event, alert_id, request_id,<br />
                severity, mode, masked_count,<br />
                categories_detected, summary
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Delivery Log */}
      <section className="lg-surface rounded-3xl overflow-hidden">
        <div className="border-b lg-hairline px-6 py-4">
          <h2 className="font-display text-base font-semibold text-[#0B1528]">Delivery history</h2>
        </div>
        {deliveries.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#7E90AC]">
            No alert deliveries recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b lg-hairline text-[#526480]">
                  <th className="px-6 py-3 font-semibold">Delivery</th>
                  <th className="px-6 py-3 font-semibold">Endpoint</th>
                  <th className="px-6 py-3 font-semibold">Time</th>
                  <th className="px-6 py-3 font-semibold">Severity</th>
                  <th className="px-6 py-3 font-semibold">Categories</th>
                  <th className="px-6 py-3 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-200/35">
                {deliveries.map((d) => (
                  <tr key={d.deliveryId} className="hover:bg-white/45 transition-colors">
                    <td className="px-6 py-3 font-mono text-[#0B1528]">{d.deliveryId}</td>
                    <td className="px-6 py-3 font-medium text-[#1E3A63]">{d.webhookName}</td>
                    <td className="px-6 py-3 font-mono tabular-nums text-[#7E90AC]">{formatTime(d.timestamp)}</td>
                    <td className="px-6 py-3 font-semibold">
                      <span className={d.severity === 'critical' ? 'text-amber-700' : 'text-blue-700'}>
                        {d.severity}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-[#526480]">{d.categories.join(', ')}</td>
                    <td className="px-6 py-3 text-right font-semibold">
                      <span
                        title={d.errorMessage}
                        className={
                          d.status === 'delivered' ? 'text-blue-700' : d.status === 'blocked' ? 'text-amber-700' : 'text-red-600'
                        }
                      >
                        {d.status}{d.httpStatus ? ` (${d.httpStatus})` : ''}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
