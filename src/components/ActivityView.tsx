import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, Download, RefreshCw, Search } from 'lucide-react';
import type { ActivityEvent, ActivityStatus } from '../lib/dataveil/types.ts';

interface ActivityViewProps {
  events: ActivityEvent[];
  onRefresh: () => void;
  onOpenExport: () => void;
}

type StatusFilter = 'all' | ActivityStatus;

const FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'mock_proxied', label: 'Mock' },
  { id: 'upstream_proxied', label: 'Upstream' },
  { id: 'scanned', label: 'Scanned' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'error', label: 'Errors' },
];

export function ActivityView({ events, onRefresh, onOpenExport }: ActivityViewProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (filter !== 'all' && ev.status !== filter) return false;
      if (!q) return true;
      return (
        ev.requestId.toLowerCase().includes(q) ||
        ev.categories.some((c) => c.toLowerCase().includes(q)) ||
        (ev.model ?? '').toLowerCase().includes(q) ||
        (ev.note ?? '').toLowerCase().includes(q)
      );
    });
  }, [events, filter, search]);

  const formatTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}`;
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1528] sm:text-4xl">
            Activity
          </h1>
          <p className="mt-1.5 text-sm text-[#526480]">
            Redacted session events only. Raw prompts and detected values are never retained.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={onOpenExport}
            className="btn-primary-saas inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV / PDF
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="btn-secondary-saas inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Animated Filter Dock & Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="lg-surface inline-flex flex-wrap items-center gap-1 rounded-2xl p-1">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`relative rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active ? 'text-white' : 'text-[#526480] hover:text-[#0B1528]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="activityFilterPill"
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 shadow-sm"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7E90AC]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search request ID or category"
            className="saas-input w-full rounded-xl py-2 pl-9 pr-3.5 text-xs"
          />
        </div>
      </div>

      <section className="lg-surface rounded-3xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="lg-well mb-3 flex h-12 w-12 items-center justify-center rounded-2xl text-blue-500">
              <Activity className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#1E3A63]">No matching events</p>
            <p className="mt-1 max-w-sm text-xs text-[#7E90AC]">
              Real scans and proxied completions appear here automatically as metadata only.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b lg-hairline text-[#526480]">
                  <th className="px-5 py-3.5 font-semibold">Request ID</th>
                  <th className="px-5 py-3.5 font-semibold">Timestamp</th>
                  <th className="px-5 py-3.5 font-semibold">Mode</th>
                  <th className="px-5 py-3.5 font-semibold">Categories</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Masked</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Restored</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Latency</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-200/35">
                {filtered.map((ev) => (
                  <tr key={ev.requestId} className="hover:bg-white/45 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-[#0B1528]">{ev.requestId}</td>
                    <td className="px-5 py-3.5 font-mono tabular-nums text-[#7E90AC]">
                      {formatTimestamp(ev.timestamp)}
                    </td>
                    <td className="px-5 py-3.5 text-[#3A5173]">{ev.mode}</td>
                    <td className="px-5 py-3.5 text-[#3A5173]">
                      {ev.categories.length > 0 ? ev.categories.join(', ') : ev.note ?? 'None'}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-[#0B1528]">
                      {ev.maskedCount}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#526480]">
                      {ev.restoredCount}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#526480]">
                      {ev.processingTimeMs}ms
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold">
                      <span
                        className={
                          ev.status === 'blocked'
                            ? 'text-red-600'
                            : ev.status === 'error'
                            ? 'text-amber-700'
                            : 'text-blue-700'
                        }
                      >
                        {ev.status.replace('_', ' ')} ({ev.httpStatus})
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
