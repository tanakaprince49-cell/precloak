import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CATEGORY_MAP, isSecretCategory } from './patterns.ts';
import type { ActivityEvent, GatewayStats } from './types.ts';

export type ExportScope = 'combined' | 'audit_logs' | 'summary';

export interface ExportOptions {
  scope: ExportScope;
  includeDemo: boolean;
  title?: string;
}

/**
 * Neutralizes spreadsheet formula injection (CSV injection) before quoting.
 * Any field starting with =, +, -, @, tab, or CR is prefixed with a single quote.
 */
function safeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

/**
 * Computes safe aggregated metrics strictly from the filtered event set.
 */
export function computeSummaryFromEvents(events: ActivityEvent[]) {
  let totalMasked = 0;
  let totalRestored = 0;
  let blockedCount = 0;
  let highSeverityIntercepts = 0;
  let liveCount = 0;
  let demoCount = 0;
  let totalLatency = 0;
  const categoryCounts: Record<string, number> = {};

  for (const ev of events) {
    if (ev.isDemo) demoCount += 1;
    else liveCount += 1;

    totalMasked += ev.maskedCount;
    totalRestored += ev.restoredCount;
    if (ev.status === 'blocked') blockedCount += 1;
    if (ev.categories.some((c) => isSecretCategory(c))) highSeverityIntercepts += 1;
    totalLatency += ev.processingTimeMs;

    for (const cat of ev.categories) {
      categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
    }
  }

  return {
    totalRequests: events.length,
    liveCount,
    demoCount,
    totalMasked,
    totalRestored,
    blockedCount,
    highSeverityIntercepts,
    avgLatencyMs: events.length > 0 ? Math.round((totalLatency / events.length) * 100) / 100 : 0,
    categoryCounts,
  };
}

/**
 * Builds an RFC 4180 CSV containing ONLY safe redacted audit metadata and
 * sanitization summary metrics. Never emits raw prompts or sensitive values.
 */
export function buildAuditCsv(events: ActivityEvent[], options: ExportOptions): string {
  const filtered = options.includeDemo ? events : events.filter((e) => !e.isDemo);
  const summary = computeSummaryFromEvents(filtered);
  const lines: string[] = [];

  if (options.scope === 'summary' || options.scope === 'combined') {
    lines.push('# Precloak Sanitization Summary Report');
    lines.push(['Metric', 'Value'].map(safeCsvCell).join(','));
    lines.push(['Generated At', new Date().toISOString()].map(safeCsvCell).join(','));
    lines.push(['Privacy Attestation', 'Zero raw prompts or detected values included'].map(safeCsvCell).join(','));
    lines.push(['Total Requests', summary.totalRequests].map(safeCsvCell).join(','));
    lines.push(['Sensitive Values Masked', summary.totalMasked].map(safeCsvCell).join(','));
    lines.push(['High-Severity Secret Intercepts', summary.highSeverityIntercepts].map(safeCsvCell).join(','));
    lines.push(['Non-Secret Restored', summary.totalRestored].map(safeCsvCell).join(','));
    lines.push(['Requests Blocked', summary.blockedCount].map(safeCsvCell).join(','));
    lines.push(['Avg Processing Time (ms)', summary.avgLatencyMs].map(safeCsvCell).join(','));
    lines.push('');

    const catEntries = Object.entries(summary.categoryCounts).sort((a, b) => b[1] - a[1]);
    if (catEntries.length > 0) {
      lines.push(['Category', 'Category Label', 'Severity', 'Events'].map(safeCsvCell).join(','));
      for (const [cat, count] of catEntries) {
        const meta = CATEGORY_MAP[cat as keyof typeof CATEGORY_MAP];
        const severity = isSecretCategory(cat as keyof typeof CATEGORY_MAP) ? 'high' : 'standard';
        lines.push([cat, meta?.label ?? cat, severity, count].map(safeCsvCell).join(','));
      }
      lines.push('');
    }
  }

  if (options.scope === 'audit_logs' || options.scope === 'combined') {
    lines.push(
      [
        'request_id',
        'timestamp',
        'source',
        'mode',
        'model',
        'masked_count',
        'restored_count',
        'high_severity',
        'categories',
        'processing_time_ms',
        'status',
        'http_status',
        'note',
      ]
        .map(safeCsvCell)
        .join(',')
    );

    for (const ev of filtered) {
      const hasSecret = ev.categories.some((c) => isSecretCategory(c));
      lines.push(
        [
          ev.requestId,
          ev.timestamp,
          ev.isDemo ? 'demo' : 'live',
          ev.mode,
          ev.model ?? '',
          ev.maskedCount,
          ev.restoredCount,
          hasSecret ? 'true' : 'false',
          ev.categories.join('; '),
          ev.processingTimeMs,
          ev.status,
          ev.httpStatus,
          ev.note ?? '',
        ]
          .map(safeCsvCell)
          .join(',')
      );
    }
  }

  return lines.join('\r\n');
}

export function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Generates and downloads a polished executive-ready PDF audit & sanitization
 * report strictly containing redacted metadata (zero raw sensitive values).
 */
export function downloadAuditPdfReport(
  events: ActivityEvent[],
  _stats: GatewayStats | null,
  options: ExportOptions
) {
  const filtered = options.includeDemo ? events : events.filter((e) => !e.isDemo);
  const summary = computeSummaryFromEvents(filtered);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;

  // --- Header Band ---
  doc.setFillColor(29, 78, 216); // Royal Blue #1D4ED8
  doc.rect(0, 0, pageWidth, 88, 'F');

  // Crisp sky accent rule
  doc.setFillColor(125, 211, 252); // #7DD3FC
  doc.rect(0, 88, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Precloak', margin, 40);

  doc.setTextColor(219, 234, 254);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    options.title || 'AI Privacy Gateway — Audit & Sanitization Report',
    margin,
    58
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('REDACTED REPORT', pageWidth - margin, 39, { align: 'right' });

  doc.setTextColor(219, 234, 254);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Generated ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`, pageWidth - margin, 57, {
    align: 'right',
  });

  let y = 112;

  // --- Privacy Attestation Banner ---
  doc.setFillColor(239, 246, 255); // Soft Ice Blue #EFF6FF
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(margin, y, contentWidth, 38, 4, 4, 'FD');

  doc.setTextColor(30, 64, 175);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Privacy guarantee:', margin + 12, y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 58, 138);
  doc.text(
    'This report exports metadata and aggregate metrics only. Zero raw prompts, AI replies, or secret values are included.',
    margin + 12,
    y + 28
  );

  y += 58;

  // --- Summary Section ---
  if (options.scope === 'summary' || options.scope === 'combined') {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Sanitization Summary', margin, y);
    y += 12;

    const kpis = [
      { label: 'Total Requests', value: summary.totalRequests.toLocaleString(), sub: 'Live gateway session' },
      { label: 'Values Masked', value: summary.totalMasked.toLocaleString(), sub: `${summary.totalRestored} non-secret restored` },
      { label: 'Secret Intercepts', value: summary.highSeverityIntercepts.toLocaleString(), sub: 'High-severity events' },
      { label: 'Blocked / Avg Time', value: `${summary.blockedCount}`, sub: `${summary.avgLatencyMs}ms avg inspection` },
    ];

    const gap = 10;
    const cardW = (contentWidth - gap * 3) / 4;
    const cardH = 58;

    kpis.forEach((kpi, i) => {
      const x = margin + i * (cardW + gap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, y, cardW, cardH, 4, 4, 'FD');

      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(kpi.label, x + 10, y + 16);

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text(kpi.value, x + 10, y + 36);

      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.text(kpi.sub, x + 10, y + 49);
    });

    y += cardH + 24;

    // Category Breakdown Bar Visualization
    const catEntries = Object.entries(summary.categoryCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);

    if (catEntries.length > 0) {
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('Detected Categories Breakdown', margin, y);
      y += 16;

      const maxCount = Math.max(1, ...catEntries.map(([, c]) => c));
      const labelW = 140;
      const countW = 36;
      const barAreaW = contentWidth - labelW - countW - 12;

      for (const [cat, count] of catEntries) {
        const meta = CATEGORY_MAP[cat as keyof typeof CATEGORY_MAP];
        const secret = isSecretCategory(cat as keyof typeof CATEGORY_MAP);
        const label = `${meta?.label ?? cat}${secret ? ' (secret)' : ''}`;

        doc.setTextColor(51, 65, 85);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.text(label, margin, y + 8);

        doc.setFillColor(226, 232, 240);
        doc.roundedRect(margin + labelW, y + 1, barAreaW, 8, 2, 2, 'F');

        const fillW = Math.max(4, (count / maxCount) * barAreaW);
        if (secret) doc.setFillColor(217, 119, 6); // Amber for secrets
        else doc.setFillColor(37, 99, 235); // Blue for personal/custom
        doc.roundedRect(margin + labelW, y + 1, fillW, 8, 2, 2, 'F');

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text(String(count), pageWidth - margin, y + 8, { align: 'right' });

        y += 17;
      }

      y += 12;
    }
  }

  // --- Audit Log Table ---
  if (options.scope === 'audit_logs' || options.scope === 'combined') {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Redacted Audit Log Events', margin, y);
    y += 8;

    const rows = filtered.map((ev) => [
      ev.requestId,
      ev.timestamp.replace('T', ' ').slice(0, 19),
      `${ev.isDemo ? 'demo' : 'live'} / ${ev.mode}`,
      ev.categories.length > 0 ? ev.categories.join(', ') : ev.note || 'none',
      String(ev.maskedCount),
      String(ev.restoredCount),
      `${ev.processingTimeMs}ms`,
      `${ev.status.replace('_', ' ')} (${ev.httpStatus})`,
    ]);

    autoTable(doc, {
      startY: y,
      head: [['Request ID', 'UTC Time', 'Source', 'Categories', 'Masked', 'Restored', 'Latency', 'Status']],
      body:
        rows.length > 0
          ? rows
          : [['—', '—', '—', 'No events match the selected export filter', '0', '0', '0ms', '—']],
      margin: { left: margin, right: margin, bottom: 48 },
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        cellPadding: 5,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.5,
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [241, 245, 249],
        fontStyle: 'bold',
        fontSize: 7.5,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { font: 'courier', fontSize: 6.8, cellWidth: 78 },
        1: { font: 'courier', fontSize: 6.8, cellWidth: 76 },
        2: { cellWidth: 52 },
        4: { halign: 'right', cellWidth: 38 },
        5: { halign: 'right', cellWidth: 42 },
        6: { halign: 'right', cellWidth: 42 },
      },
    });
  }

  // --- Footer on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 32, pageWidth - margin, pageHeight - 32);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      'Live session metadata only. Regex-based detection cannot guarantee 100% coverage.',
      margin,
      pageHeight - 19
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 19, { align: 'right' });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`precloak-${options.scope}-report-${stamp}.pdf`);
}
