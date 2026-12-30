import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Download, FileSpreadsheet, FileText, ShieldCheck, X } from 'lucide-react';
import {
  buildAuditCsv,
  computeSummaryFromEvents,
  downloadAuditPdfReport,
  triggerBrowserDownload,
  type ExportScope,
} from '../lib/precloak/exportReport.ts';
import type { ActivityEvent, GatewayStats } from '../lib/precloak/types.ts';

interface ExportReportModalProps {
  open: boolean;
  onClose: () => void;
  events: ActivityEvent[];
  stats: GatewayStats | null;
}

const SCOPE_OPTIONS: Array<{ id: ExportScope; label: string; description: string }> = [
  {
    id: 'combined',
    label: 'Combined report',
    description: 'Summary KPIs, category chart, and full redacted audit table',
  },
  {
    id: 'summary',
    label: 'Summary metrics',
    description: 'Totals, secret intercepts, and category breakdown only',
  },
  {
    id: 'audit_logs',
    label: 'Audit log events',
    description: 'Per-request metadata rows with zero raw content',
  },
];

export function ExportReportModal({ open, onClose, events, stats }: ExportReportModalProps) {
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const [scope, setScope] = useState<ExportScope>('combined');
  const [downloadedMsg, setDownloadedMsg] = useState<string | null>(null);

  const previewSummary = useMemo(() => computeSummaryFromEvents(events), [events]);

  const handleDownload = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const csv = buildAuditCsv(events, { scope, includeDemo: false });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      triggerBrowserDownload(blob, `precloak-${scope}-report-${stamp}.csv`);
      setDownloadedMsg(`CSV downloaded (${previewSummary.totalRequests} records)`);
    } else {
      downloadAuditPdfReport(events, stats, { scope, includeDemo: false });
      setDownloadedMsg(`PDF downloaded (${previewSummary.totalRequests} records)`);
    }
    setTimeout(() => setDownloadedMsg(null), 2600);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1528]/25 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-modal-title"
          onClick={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="lg-surface-elevated w-full max-w-lg rounded-3xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 border-b lg-hairline px-6 py-5">
              <div>
                <h2 id="export-modal-title" className="font-display text-lg font-bold text-[#0B1528]">
                  Export privacy report
                </h2>
                <p className="mt-1 text-xs text-[#526480]">
                  Download live redacted audit logs and summary metrics.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close export dialog"
                onClick={onClose}
                className="rounded-xl p-1.5 text-[#526480] hover:bg-blue-500/10 hover:text-[#0B1528] transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 px-6 py-5">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFormat('pdf')}
                  className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                    format === 'pdf'
                      ? 'border-blue-500/50 bg-blue-600 text-white shadow-[0_10px_24px_-10px_rgba(37,99,235,0.65)]'
                      : 'border-white/90 bg-white/60 text-[#0B1528] hover:bg-white/90'
                  }`}
                >
                  <FileText className={`mt-0.5 h-4 w-4 shrink-0 ${format === 'pdf' ? 'text-sky-200' : 'text-blue-600'}`} />
                  <div>
                    <p className="text-sm font-semibold">PDF report</p>
                    <p className={`mt-0.5 text-[11px] ${format === 'pdf' ? 'text-blue-100' : 'text-[#526480]'}`}>
                      KPIs, chart, and table
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setFormat('csv')}
                  className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                    format === 'csv'
                      ? 'border-blue-500/50 bg-blue-600 text-white shadow-[0_10px_24px_-10px_rgba(37,99,235,0.65)]'
                      : 'border-white/90 bg-white/60 text-[#0B1528] hover:bg-white/90'
                  }`}
                >
                  <FileSpreadsheet className={`mt-0.5 h-4 w-4 shrink-0 ${format === 'csv' ? 'text-sky-200' : 'text-blue-600'}`} />
                  <div>
                    <p className="text-sm font-semibold">CSV data</p>
                    <p className={`mt-0.5 text-[11px] ${format === 'csv' ? 'text-blue-100' : 'text-[#526480]'}`}>
                      Formula-injection safe
                    </p>
                  </div>
                </button>
              </div>

              <div className="lg-well divide-y divide-blue-200/45 rounded-2xl overflow-hidden">
                {SCOPE_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className="flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-white/55 transition-colors"
                  >
                    <input
                      type="radio"
                      name="export-scope"
                      checked={scope === opt.id}
                      onChange={() => setScope(opt.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-blue-600"
                    />
                    <div>
                      <p className="text-xs font-semibold text-[#0B1528]">{opt.label}</p>
                      <p className="mt-0.5 text-[11px] text-[#526480]">{opt.description}</p>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-[#526480]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  Zero raw secrets included
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#0B1528]">
                  {previewSummary.totalRequests} events · {previewSummary.totalMasked} masked
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t lg-hairline bg-white/40 px-6 py-4">
              <div className="text-xs font-semibold text-blue-700">
                {downloadedMsg && (
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5" />
                    {downloadedMsg}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-secondary-saas rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download {format.toUpperCase()}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
