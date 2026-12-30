import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy } from 'lucide-react';
import { CATEGORY_MAP, isSecretCategory } from '../../lib/precloak/patterns.ts';
import type { DetectionCategory } from '../../lib/precloak/types.ts';
import type { VaultEntry } from '../../lib/personal/types.ts';

/** Category → visual treatment shared by every Personal surface. */
export function categoryTone(category: DetectionCategory): {
  chip: string;
  mark: string;
  dot: string;
  label: string;
  group: 'secret' | 'personal' | 'custom';
} {
  const meta = CATEGORY_MAP[category];
  const group = isSecretCategory(category) ? 'secret' : category === 'custom' ? 'custom' : 'personal';

  if (group === 'secret') {
    return {
      chip: 'bg-amber-500/12 text-amber-800 ring-amber-500/30',
      mark: 'bg-amber-500/16 text-amber-900 ring-amber-500/40',
      dot: 'bg-amber-500',
      label: meta?.label ?? 'Secret',
      group,
    };
  }
  if (group === 'custom') {
    return {
      chip: 'bg-indigo-500/12 text-indigo-800 ring-indigo-500/30',
      mark: 'bg-indigo-500/14 text-indigo-900 ring-indigo-500/35',
      dot: 'bg-indigo-500',
      label: meta?.label ?? 'Custom',
      group,
    };
  }
  return {
    chip: 'bg-blue-500/12 text-blue-800 ring-blue-500/30',
    mark: 'bg-blue-500/14 text-blue-900 ring-blue-500/35',
    dot: 'bg-blue-500',
    label: meta?.label ?? 'Personal',
    group,
  };
}

interface StudioCardProps {
  step?: string;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function StudioCard({
  step,
  title,
  subtitle,
  icon,
  actions,
  children,
  className = '',
  bodyClassName = 'p-5',
}: StudioCardProps) {
  return (
    <section className={`lg-surface overflow-hidden rounded-3xl ${className}`}>
      <header className="flex items-start justify-between gap-3 border-b lg-hairline px-5 py-3.5">
        <div className="flex min-w-0 items-start gap-2.5">
          {icon ? <span className="mt-0.5 text-blue-600">{icon}</span> : null}
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold tracking-[-0.015em] text-[#0B1528]">
              {step ? (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-600/10 text-[10.5px] font-bold text-blue-700">
                  {step}
                </span>
              ) : null}
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#64748B]">{subtitle}</p> : null}
          </div>
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
}

export function Switch({ checked, onChange, label, disabled, size = 'md' }: SwitchProps) {
  const track = size === 'sm' ? 'w-8 h-[18px]' : 'w-10 h-[22px]';
  const knob = size === 'sm' ? 12 : 16;
  const travel = (size === 'sm' ? 32 : 40) - knob - 3;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 rounded-full transition-colors duration-200 ${
        checked ? 'bg-blue-600' : 'bg-slate-300/80'
      } ${disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'} ${track}`}
      style={{ height: size === 'sm' ? 18 : 22, width: size === 'sm' ? 32 : 40 }}
    >
      <span
        className="absolute rounded-full bg-white shadow-sm transition-[left] duration-200 ease-out"
        style={{
          height: knob,
          width: knob,
          top: ((size === 'sm' ? 18 : 22) - knob) / 2,
          left: checked ? travel : 3,
        }}
      />
    </button>
  );
}

interface MetricProps {
  value: ReactNode;
  label: string;
  tone?: 'neutral' | 'secret' | 'personal' | 'custom' | 'good';
}

const METRIC_TONES: Record<NonNullable<MetricProps['tone']>, string> = {
  neutral: 'text-[#0B1528]',
  secret: 'text-amber-700',
  personal: 'text-blue-700',
  custom: 'text-indigo-700',
  good: 'text-emerald-700',
};

export function Metric({ value, label, tone = 'neutral' }: MetricProps) {
  return (
    <div className="lg-well rounded-2xl px-3.5 py-2.5">
      <p className={`font-display text-[19px] font-semibold leading-none tabular-nums ${METRIC_TONES[tone]}`}>
        {value}
      </p>
      <p className="mt-1 text-[10.5px] font-medium uppercase tracking-[0.07em] text-[#7A8BA6]">{label}</p>
    </div>
  );
}

export function CategoryChip({ category, className = '' }: { category: DetectionCategory; className?: string }) {
  const tone = categoryTone(category);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${tone.chip} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
      {tone.label}
    </span>
  );
}

const PLACEHOLDER_FALLBACK = /\[PC_[A-Z_]+_\d+_[A-F0-9]{6}\]|\[█+ [A-Z_]+#\d+\]/g;

/**
 * Renders masked text with every placeholder highlighted by category.
 * Pure React text nodes — no dangerouslySetInnerHTML anywhere in Personal.
 */
export function MaskedPreview({
  text,
  entries,
  emptyLabel = 'Your masked message will appear here.',
  className = '',
}: {
  text: string;
  entries: VaultEntry[];
  emptyLabel?: string;
  className?: string;
}) {
  const segments = useMemo(() => {
    if (!text) return [];

    const known = entries.map((e) => e.placeholder).sort((a, b) => b.length - a.length);
    if (known.length === 0) return [{ text, placeholder: null as string | null }];

    const escaped = known.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(`(${escaped.join('|')})`, 'g');
    return text
      .split(pattern)
      .filter((part) => part !== '')
      .map((part) => ({ text: part, placeholder: known.includes(part) ? part : null }));
  }, [text, entries]);

  if (!text) {
    return <p className="text-[13px] text-[#8497B3]">{emptyLabel}</p>;
  }

  const variants = new Map(entries.map((e) => [e.placeholder, e]));

  return (
    <pre
      className={`whitespace-pre-wrap break-words font-mono text-[12.5px] leading-6 text-[#18294A] ${className}`}
    >
      {segments.map((segment, index) => {
        if (!segment.placeholder) return <span key={index}>{segment.text}</span>;
        const entry = variants.get(segment.placeholder);
        const tone = categoryTone(entry?.category ?? 'custom');
        return (
          <mark
            key={index}
            title={entry ? `${tone.label} · ${entry.ruleName}` : 'Protected value'}
            className={`mx-0.5 inline rounded-md px-1.5 py-0.5 font-mono text-[11.5px] font-medium ring-1 ring-inset transition-transform duration-150 hover:scale-[1.02] ${tone.mark}`}
          >
            {segment.text}
          </mark>
        );
      })}
    </pre>
  );
}

/** Clipboard with a graceful fallback for sandboxed/blocked clipboard contexts. */
export function useCopy(resetMs = 1700) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = useCallback(
    async (value: string, id = 'default'): Promise<boolean> => {
      let ok = false;
      try {
        await navigator.clipboard.writeText(value);
        ok = true;
      } catch {
        try {
          const area = document.createElement('textarea');
          area.value = value;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          ok = document.execCommand('copy');
          document.body.removeChild(area);
        } catch {
          ok = false;
        }
      }
      if (ok) {
        setCopied(id);
        window.setTimeout(() => setCopied(null), resetMs);
      }
      return ok;
    },
    [resetMs]
  );

  return { copied, copy };
}

export function CopyButton({
  value,
  id,
  label = 'Copy',
  copiedLabel = 'Copied',
  disabled,
  className = 'btn-secondary-saas',
  icon = true,
}: {
  value: string;
  id: string;
  label?: string;
  copiedLabel?: string;
  disabled?: boolean;
  className?: string;
  icon?: boolean;
}) {
  const { copied, copy } = useCopy();
  const isCopied = copied === id;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void copy(value, id)}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
    >
      {icon ? (
        isCopied ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )
      ) : null}
      {isCopied ? copiedLabel : label}
    </button>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export { PLACEHOLDER_FALLBACK };
