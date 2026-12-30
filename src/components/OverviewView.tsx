import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  Download,
  Lock,
  ShieldCheck,
  ShieldOff,
  Zap,
} from 'lucide-react';
import { CATEGORY_MAP } from '../lib/dataveil/patterns.ts';
import type { ActivityEvent, GatewayStats, PublicGatewayConfig } from '../lib/dataveil/types.ts';

interface OverviewViewProps {
  stats: GatewayStats | null;
  events: ActivityEvent[];
  config: PublicGatewayConfig | null;
  onNavigate: (tab: 'playground' | 'rules' | 'api' | 'activity' | 'alerts') => void;
  onOpenExport: () => void;
}

const cardMotion = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.34, delay: i * 0.055, ease: [0.16, 1, 0.3, 1] as const },
});

export function OverviewView({
  stats,
  events,
  config,
  onNavigate,
  onOpenExport,
}: OverviewViewProps) {
  const timeline = stats?.recentTimeline ?? [];
  const maxVal = Math.max(1, ...timeline.map((b) => Math.max(b.requests, b.masked)));

  const sortedCategories = Object.entries(stats?.categoryCounts ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const maxCat = Math.max(1, ...sortedCategories.map(([, count]) => count));

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return iso;
    }
  };

  // Smooth SVG area curve coordinates
  const width = 600;
  const height = 140;
  const padY = 12;
  const pts = timeline.map((b, idx) => {
    const x = timeline.length <= 1 ? width / 2 : (idx / (timeline.length - 1)) * width;
    const yReq = height - padY - (b.requests / maxVal) * (height - padY * 2);
    const yMask = height - padY - (b.masked / maxVal) * (height - padY * 2);
    return { x, yReq, yMask, label: b.label };
  });

  const buildSmoothPath = (points: Array<{ x: number; y: number }>) => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M 0 ${points[0].y} L ${width} ${points[0].y}`;
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  };

  const maskLine = buildSmoothPath(pts.map((p) => ({ x: p.x, y: p.yMask })));
  const maskArea = pts.length > 0 ? `${maskLine} L ${width} ${height} L 0 ${height} Z` : '';
  const reqLine = buildSmoothPath(pts.map((p) => ({ x: p.x, y: p.yReq })));

  const kpis = [
    {
      label: 'Requests inspected',
      value: (stats?.totalRequests ?? 0).toLocaleString(),
      meta: config?.mockMode === false ? 'Upstream proxy mode' : 'Local mock mode',
      icon: Activity,
      accent: 'text-blue-600 bg-blue-500/10',
    },
    {
      label: 'Sensitive values masked',
      value: (stats?.totalValuesDetected ?? 0).toLocaleString(),
      meta: `Avg ${stats?.avgProcessingTimeMs ?? 0}ms latency`,
      icon: ShieldCheck,
      accent: 'text-sky-600 bg-sky-500/10',
    },
    {
      label: 'Placeholders created',
      value: (stats?.totalPlaceholdersCreated ?? 0).toLocaleString(),
      meta: `${stats?.totalRestored ?? 0} non-secret restored`,
      icon: Lock,
      accent: 'text-indigo-600 bg-indigo-500/10',
    },
    {
      label: 'Requests blocked',
      value: (stats?.requestsBlocked ?? 0).toLocaleString(),
      meta: 'Stream or unsafe URL guards',
      icon: ShieldOff,
      accent: 'text-amber-600 bg-amber-500/10',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1528] sm:text-4xl">
            Gateway overview
          </h1>
          <p className="mt-1.5 text-sm text-[#526480]">
            Real-time session metrics. Zero demo data and zero stored prompts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start">
          <button
            type="button"
            onClick={onOpenExport}
            className="btn-secondary-saas inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5 text-blue-600" />
            Export report
          </button>
          <button
            type="button"
            onClick={() => onNavigate('playground')}
            className="btn-primary-saas inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold"
          >
            Open Playground
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bento KPI Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              {...cardMotion(idx)}
              whileHover={{ y: -3 }}
              className="lg-surface rounded-3xl p-5 transition-shadow hover:shadow-[0_18px_40px_-14px_rgba(37,99,235,0.2)]"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#526480]">{kpi.label}</p>
                <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${kpi.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 font-display text-4xl font-bold tracking-tight text-[#0B1528] tabular-nums">
                {kpi.value}
              </p>
              <p className="mt-1.5 text-xs text-[#7E90AC]">{kpi.meta}</p>
            </motion.div>
          );
        })}
      </section>

      {/* Area Chart + Category Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <motion.section
          {...cardMotion(4)}
          className="lg-surface rounded-3xl p-6 lg:col-span-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B1528]">
                Traffic & sanitization curve
              </h2>
              <p className="text-xs text-[#526480]">Session requests vs. masked values over time</p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium text-[#526480]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                Requests
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-600" />
                Masked
              </span>
            </div>
          </div>

          <div className="mt-6 h-44 w-full">
            <svg viewBox={`0 0 ${width} ${height + 24}`} className="h-full w-full overflow-visible">
              <defs>
                <linearGradient id="dvAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 0.33, 0.66, 1].map((t) => (
                <line
                  key={t}
                  x1="0"
                  x2={width}
                  y1={padY + t * (height - padY * 2)}
                  y2={padY + t * (height - padY * 2)}
                  stroke="rgba(148, 179, 224, 0.3)"
                  strokeDasharray="4 4"
                />
              ))}

              {maskArea && <path d={maskArea} fill="url(#dvAreaGrad)" />}
              {reqLine && (
                <path
                  d={reqLine}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
              {maskLine && (
                <path
                  d={maskLine}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              )}

              {pts.map((p) => (
                <text
                  key={p.label}
                  x={p.x}
                  y={height + 16}
                  textAnchor="middle"
                  fill="#7E90AC"
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {p.label}
                </text>
              ))}
            </svg>
          </div>
        </motion.section>

        <motion.section
          {...cardMotion(5)}
          className="lg-surface rounded-3xl p-6 lg:col-span-2"
        >
          <h2 className="font-display text-base font-semibold text-[#0B1528]">
            Top categories
          </h2>
          <p className="text-xs text-[#526480]">Counts only — zero sensitive values logged</p>

          <div className="mt-5 space-y-3.5">
            {sortedCategories.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="lg-well mb-3 flex h-10 w-10 items-center justify-center rounded-2xl text-blue-500">
                  <Zap className="h-4 w-4" />
                </div>
                <p className="text-xs font-semibold text-[#1E3A63]">No detections yet</p>
                <p className="mt-1 text-[11px] text-[#7E90AC]">
                  Scan text in Playground to populate live stats.
                </p>
              </div>
            ) : (
              sortedCategories.map(([cat, count]) => {
                const label = CATEGORY_MAP[cat as keyof typeof CATEGORY_MAP]?.label ?? cat;
                const pct = Math.max(8, Math.round((count / maxCat) * 100));
                return (
                  <div key={cat} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1E3A63]">{label}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#0B1528]">{count}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-blue-100/80 overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                        className="h-2 rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </motion.section>
      </div>

      {/* Bottom Row: Activity + Guardrails */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <motion.section
          {...cardMotion(6)}
          className="lg-surface rounded-3xl overflow-hidden lg:col-span-2"
        >
          <div className="flex items-center justify-between border-b lg-hairline px-6 py-4">
            <h2 className="font-display text-base font-semibold text-[#0B1528]">Recent activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              View all →
            </button>
          </div>
          {events.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <div className="lg-well mb-3 flex h-11 w-11 items-center justify-center rounded-2xl text-blue-500">
                <Activity className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-[#1E3A63]">No live requests yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#7E90AC]">
                Run a dry-run scan or send a completion through the gateway to view redacted metadata here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b lg-hairline text-[#526480]">
                    <th className="px-6 py-3 font-semibold">Request ID</th>
                    <th className="px-6 py-3 font-semibold">Time</th>
                    <th className="px-6 py-3 font-semibold">Categories</th>
                    <th className="px-6 py-3 font-semibold text-right">Masked</th>
                    <th className="px-6 py-3 font-semibold text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-200/35">
                  {events.slice(0, 5).map((ev) => (
                    <tr key={ev.requestId} className="hover:bg-white/50 transition-colors">
                      <td className="px-6 py-3 font-mono text-[#0B1528]">{ev.requestId}</td>
                      <td className="px-6 py-3 font-mono tabular-nums text-[#7E90AC]">
                        {formatTime(ev.timestamp)}
                      </td>
                      <td className="px-6 py-3 text-[#3A5173]">
                        {ev.categories.length > 0 ? ev.categories.join(', ') : 'None'}
                      </td>
                      <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-[#0B1528]">
                        {ev.maskedCount}
                      </td>
                      <td className="px-6 py-3 text-right font-semibold">
                        <span
                          className={
                            ev.status === 'blocked'
                              ? 'text-red-600'
                              : ev.status === 'error'
                              ? 'text-amber-700'
                              : 'text-blue-700'
                          }
                        >
                          {ev.status.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </motion.section>

        <motion.section
          {...cardMotion(7)}
          className="lg-surface rounded-3xl p-6 space-y-3"
        >
          <h2 className="font-display text-base font-semibold text-[#0B1528]">
            Transparent boundaries
          </h2>
          <p className="text-xs leading-relaxed text-[#526480]">
            DataVeil uses deterministic regex and rules rather than AI models. It lowers accidental
            exposure without pretending to catch every possible secret.
          </p>
          <div className="space-y-2 pt-1 text-xs text-[#3A5173]">
            <p className="lg-well rounded-xl px-3 py-2">Regex rules can miss novel secret formats.</p>
            <p className="lg-well rounded-xl px-3 py-2">Streaming (<code className="font-mono">stream=true</code>) is blocked in MVP.</p>
            <p className="lg-well rounded-xl px-3 py-2">Only traffic routed through DataVeil is protected.</p>
          </div>
        </motion.section>
      </div>
    </div>
  );
}
