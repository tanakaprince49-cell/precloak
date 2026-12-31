import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Check, Copy, ExternalLink, Loader2, Plus, Trash2 } from 'lucide-react';
import { PRECLOAK_MARK_DATA_URI } from '../../lib/badge/logo.ts';
import { patchMirror } from '../../lib/account/mirror.ts';

interface Site {
  id: string;
  label: string;
  domain: string;
  createdAt: string;
}

/**
 * The "Protected by Precloak" badge, from the customer's side.
 *
 * Register a domain, get one script tag, and the badge appears on their site —
 * linking to /verify, which only says "protected" when this account actually has
 * traffic behind it.
 */
export function BadgePanel() {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-gateway';
  const [sites, setSites] = useState<Site[]>([]);
  const [domain, setDomain] = useState('');
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/sites', { cache: 'no-store' });
      if (res.ok) {
        const next = ((await res.json()) as { sites: Site[] }).sites;
        setSites(next);
        // Mirror the ids: an installed badge snippet must keep resolving to the
        // same seal after a restart wipes the server's memory.
        patchMirror({
          sites: next.map((site) => ({
            id: site.id,
            label: site.label,
            domain: site.domain,
            createdAt: site.createdAt,
          })),
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (creating || !domain.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/account/sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: domain.trim(), label: label.trim() || undefined }),
      });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(data.error?.message ?? 'Could not register that domain.');
        return;
      }
      setDomain('');
      setLabel('');
      await load();
    } catch {
      setError('Network error. Try again.');
    } finally {
      setCreating(false);
    }
  };

  const remove = async (id: string) => {
    await fetch(`/api/account/sites/${id}`, { method: 'DELETE' });
    await load();
  };

  const snippet = (siteId: string) =>
    `<script src="${origin}/badge.js"\n        data-site="${siteId}"\n        data-theme="auto" async></script>`;

  const copy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-4">
      <section className="lg-surface rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold text-[#0B1528]">Website badge</h2>
            <p className="mt-1 max-w-lg text-[11.5px] leading-relaxed text-[#64748B]">
              A small pill in the corner of your site: <em>Protected by Precloak</em>. It links to a
              public verification page that reads this account&rsquo;s totals — so the mark means
              something, and a copy of the snippet on someone else&rsquo;s site does not.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.06em] text-blue-700">
            <BadgeCheck className="h-3 w-3" /> Trust signal
          </span>
        </div>

        {/* Live preview, rendered with the same mark the widget uses */}
        <div className="mt-4 rounded-2xl bg-slate-900/[0.035] p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">Preview</p>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-slate-900/10 bg-white/95 px-2.5 py-1.5 text-[11px] font-medium text-[#0B1528] shadow-[0_6px_18px_-8px_rgba(11,21,40,0.35)]">
            <img src={PRECLOAK_MARK_DATA_URI} alt="" width={14} height={14} className="h-3.5 w-3.5" />
            <span className="font-semibold">Protected by Precloak</span>
          </div>
          <p className="mt-3 text-[10.5px] text-[#8497B3]">
            Bottom-right by default · follows the visitor&rsquo;s light/dark preference · dismissible ·
            no fonts, no image requests, no tracking — one inlined mark, about 10&nbsp;KB.
          </p>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void create();
            }}
            placeholder="app.yourproduct.com"
            className="saas-input min-w-0 flex-1 rounded-xl px-3 py-2 text-[12.5px]"
          />
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Label (optional)"
            maxLength={60}
            className="saas-input min-w-0 flex-1 rounded-xl px-3 py-2 text-[12.5px]"
          />
          <button
            type="button"
            onClick={() => void create()}
            disabled={creating || !domain.trim()}
            className="btn-primary-saas inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Register site
          </button>
        </div>
        {error ? <p className="mt-2 text-[11px] font-semibold text-red-600">{error}</p> : null}
      </section>

      <section className="lg-surface overflow-hidden rounded-3xl">
        <header className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
          <h2 className="font-display text-[14px] font-semibold text-[#0B1528]">Your sites</h2>
          <span className="text-[10.5px] text-[#8497B3]">{sites.length} registered</span>
        </header>

        {loading ? (
          <p className="px-5 py-8 text-center text-[12px] text-[#8497B3]">Loading…</p>
        ) : sites.length === 0 ? (
          <p className="px-5 py-8 text-center text-[11.5px] leading-relaxed text-[#8497B3]">
            No sites yet. Register the domain that should carry the badge and you get a script tag to
            paste before <code className="font-mono">&lt;/body&gt;</code>.
          </p>
        ) : (
          <div className="divide-y divide-blue-200/30">
            {sites.map((site) => (
              <div key={site.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.04em] text-blue-700">
                    badge
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-semibold text-[#0B1528]">{site.label}</p>
                    <p className="truncate font-mono text-[10.5px] text-[#8497B3]">{site.domain}</p>
                  </div>
                  <a
                    href={`/verify?site=${encodeURIComponent(site.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/[0.08] bg-white/70 px-2 py-1 text-[10.5px] font-semibold text-[#3A5173] transition-colors hover:border-blue-300 hover:text-blue-700"
                  >
                    Verification page <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void remove(site.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-900/[0.08] bg-white/70 px-2 py-1 text-[10.5px] font-semibold text-[#64748B] transition-colors hover:border-red-300 hover:text-red-600"
                  >
                    <Trash2 className="h-2.5 w-2.5" /> Remove
                  </button>
                </div>

                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-start">
                  <pre className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-white/60 px-3 py-2 font-mono text-[10.5px] leading-5 text-[#18294A] ring-1 ring-inset ring-slate-900/[0.06]">
                    {snippet(site.id)}
                  </pre>
                  <button
                    type="button"
                    onClick={() => void copy(snippet(site.id), site.id)}
                    className="btn-secondary-saas inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-semibold"
                  >
                    {copiedId === site.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy snippet
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="text-[10.5px] leading-relaxed text-[#8497B3]">
        The badge is rendered inside a closed shadow root with <code className="font-mono">all: initial</code>,
        so a site&rsquo;s CSS cannot break it and its own scripts cannot rewrite what it says. Visitors can
        dismiss it; the choice is remembered on their device. Nothing about the visitor is collected.
      </p>
    </div>
  );
}
