import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Ban, Plus, RotateCcw, SlidersHorizontal, Tag, UserRound, X } from 'lucide-react';
import { CATEGORY_CATALOG } from '../../lib/precloak/patterns.ts';
import type { DetectionCategory, PhoneRegion } from '../../lib/precloak/types.ts';
import type { UsePersonalReturn } from '../../lib/personal/usePersonal.ts';
import { CategoryChip, StudioCard, Switch } from './PersonalChrome.tsx';

const PHONE_REGIONS: Array<{ id: PhoneRegion; label: string; hint: string }> = [
  { id: 'ALL', label: 'Any format', hint: 'International + UK + US patterns' },
  { id: 'US', label: 'US / CA', hint: '(555) 234-5678' },
  { id: 'UK', label: 'UK', hint: '07700 900123' },
  { id: 'INTL', label: 'International', hint: '+263 77 123 4567' },
];

interface TermEditorProps {
  icon: ReactNode;
  label: string;
  hint: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
  minLength?: number;
  maxLength?: number;
  maxItems?: number;
  tone?: 'blue' | 'amber' | 'indigo' | 'red';
}

const CHIP_TONES: Record<NonNullable<TermEditorProps['tone']>, string> = {
  blue: 'bg-blue-500/10 text-blue-800 ring-blue-500/25',
  amber: 'bg-amber-500/12 text-amber-800 ring-amber-500/30',
  indigo: 'bg-indigo-500/10 text-indigo-800 ring-indigo-500/25',
  red: 'bg-red-500/10 text-red-800 ring-red-500/30',
};

function TermEditor({
  icon,
  label,
  hint,
  placeholder,
  values,
  onChange,
  minLength = 2,
  maxLength = 80,
  maxItems = 200,
  tone = 'blue',
}: TermEditorProps) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const value = draft.trim();
    if (value.length < minLength) {
      setError(`Use at least ${minLength} characters.`);
      return;
    }
    if (value.length > maxLength) {
      setError(`Keep it under ${maxLength} characters.`);
      return;
    }
    if (values.some((v) => v.toLowerCase() === value.toLowerCase())) {
      setError('Already on the list.');
      return;
    }
    if (values.length >= maxItems) {
      setError(`Limit is ${maxItems} entries.`);
      return;
    }
    onChange([...values, value]);
    setDraft('');
    setError(null);
  };

  return (
    <div className="rounded-2xl border border-slate-900/[0.07] bg-white/50 px-4 py-3.5">
      <div className="flex items-center gap-2">
        <span className="text-[#64748B]">{icon}</span>
        <p className="text-[12.5px] font-semibold text-[#0B1528]">{label}</p>
        <span className="ml-auto rounded-full bg-slate-900/[0.05] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#64748B]">
          {values.length}
        </span>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-[#7A8BA6]">{hint}</p>

      <div className="mt-2.5 flex gap-1.5">
        <input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          className="saas-input min-w-0 flex-1 rounded-xl px-3 py-1.5 text-[12px]"
        />
        <button
          type="button"
          onClick={add}
          className="btn-secondary-saas inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold"
        >
          <Plus className="h-3 w-3" />
          Add
        </button>
      </div>

      {error ? <p className="mt-1.5 text-[10.5px] font-semibold text-red-600">{error}</p> : null}

      {values.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <AnimatePresence initial={false}>
            {values.map((value) => (
              <motion.span
                key={value}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${CHIP_TONES[tone]}`}
              >
                <span className="max-w-[180px] truncate font-mono">{value}</span>
                <button
                  type="button"
                  onClick={() => onChange(values.filter((v) => v !== value))}
                  aria-label={`Remove ${value}`}
                  className="opacity-60 transition-opacity hover:opacity-100"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      ) : null}
    </div>
  );
}

interface TermsPanelProps {
  personal: UsePersonalReturn;
}

export function TermsPanel({ personal }: TermsPanelProps) {
  const { settings, updateRules, resetSettings } = personal;
  const { rules } = settings;

  const secretCatalog = CATEGORY_CATALOG.filter((c) => c.group === 'secret');
  const personalCatalog = CATEGORY_CATALOG.filter((c) => c.group === 'personal');

  return (
    <div className="space-y-5">
      <StudioCard
        title="What to look for"
        subtitle="Detection is deterministic pattern matching. Turning a category off means those values are sent as-is."
        icon={<SlidersHorizontal className="h-4 w-4" />}
        actions={
          <button
            type="button"
            onClick={resetSettings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/[0.08] bg-white/70 px-2.5 py-1.5 text-[11px] font-semibold text-[#64748B] transition-colors hover:text-[#0B1528]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset rules
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-amber-700">
              Secrets — always blocked from restore
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {secretCatalog.map((meta) => (
                <CategoryRow
                  key={meta.id}
                  meta={meta}
                  enabled={rules.enabledCategories[meta.id]}
                  locked={false}
                  onToggle={(next) =>
                    updateRules({
                      enabledCategories: { ...rules.enabledCategories, [meta.id]: next },
                    })
                  }
                />
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-blue-700">
              Personal information — restorable if you allow it
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {personalCatalog.map((meta) => (
                <CategoryRow
                  key={meta.id}
                  meta={meta}
                  enabled={rules.enabledCategories[meta.id]}
                  locked={false}
                  onToggle={(next) =>
                    updateRules({
                      enabledCategories: { ...rules.enabledCategories, [meta.id]: next },
                    })
                  }
                />
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-900/[0.07] bg-white/50 px-4 py-3">
            <p className="text-[12.5px] font-semibold text-[#0B1528]">Phone number format</p>
            <p className="mt-0.5 text-[11px] text-[#7A8BA6]">
              Narrowing the region reduces false positives on invoice numbers and IDs.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {PHONE_REGIONS.map((region) => {
                const active = rules.phoneRegion === region.id;
                return (
                  <button
                    key={region.id}
                    type="button"
                    onClick={() => updateRules({ phoneRegion: region.id })}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#0B1528] text-white'
                        : 'border border-slate-900/[0.08] bg-white/70 text-[#3A5173] hover:border-blue-300'
                    }`}
                    title={region.hint}
                  >
                    {region.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </StudioCard>

      <StudioCard
        title="Your own terms"
        subtitle="Regex will never know your employer, your family, or your project codenames. Add them once."
        icon={<Tag className="h-4 w-4" />}
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <TermEditor
            icon={<UserRound className="h-3.5 w-3.5" />}
            label="Names to hide"
            hint="Matched whole-word, any capitalisation. Great for your full name and the people you mention often."
            placeholder="e.g. Thabo Ncube"
            values={rules.names}
            onChange={(names) => updateRules({ names })}
            minLength={2}
            tone="blue"
          />
          <TermEditor
            icon={<Tag className="h-3.5 w-3.5" />}
            label="Identifiers"
            hint="Employee numbers, account references, lease IDs — anything unique to you."
            placeholder="e.g. LSE-2026-8842"
            values={rules.identifiers}
            onChange={(identifiers) => updateRules({ identifiers })}
            minLength={3}
            tone="indigo"
          />
          <div className="lg:col-span-2">
            <TermEditor
              icon={<Tag className="h-3.5 w-3.5" />}
              label="Phrases you always mask"
              hint="Employer, client, or project codenames. These are treated as a custom category, so you can choose to restore them."
              placeholder="e.g. Acme Corp"
              values={rules.customTerms}
              onChange={(customTerms) => updateRules({ customTerms })}
              minLength={2}
              tone="indigo"
            />
          </div>
        </div>
      </StudioCard>

      <StudioCard
        title="Emergency blocking"
        subtitle="A hard stop, not a mask: if any of these appear, copying is refused until you remove them."
        icon={<Ban className="h-4 w-4" />}
      >
        <TermEditor
          icon={<Ban className="h-3.5 w-3.5" />}
          label="Never send these"
          hint="Case-insensitive literal match. Good for a real client name, a legal hold, or a phrase under NDA."
          placeholder="e.g. Project Blackbird"
          values={rules.blocklist}
          onChange={(blocklist) => updateRules({ blocklist })}
          minLength={2}
          tone="red"
        />

        {rules.blocklist.length > 0 ? (
          <div className="mt-3 flex items-start gap-2 rounded-2xl bg-red-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-red-900 ring-1 ring-inset ring-red-400/25">
            <Ban className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              Blocking is intentionally blunt: it does <strong className="font-semibold">not</strong> mask the
              term, it stops the copy entirely and tells you exactly what it found.
            </span>
          </div>
        ) : null}
      </StudioCard>

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8497B3]">
        <span className="font-semibold text-[#526077]">Active categories:</span>
        {(Object.entries(rules.enabledCategories) as Array<[DetectionCategory, boolean]>)
          .filter(([, enabled]) => enabled)
          .map(([category]) => (
            <CategoryChip key={category} category={category} />
          ))}
      </div>
    </div>
  );
}

function CategoryRow({
  meta,
  enabled,
  onToggle,
}: {
  meta: (typeof CATEGORY_CATALOG)[number];
  enabled: boolean;
  locked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div
      className={`flex items-start justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition-colors ${
        enabled ? 'border-blue-300/55 bg-blue-50/35' : 'border-slate-900/[0.07] bg-white/45'
      }`}
    >
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-[#0B1528]">{meta.label}</p>
        <p className="mt-0.5 text-[10.5px] leading-relaxed text-[#7A8BA6]">{meta.description}</p>
        <code className="mt-1 block truncate font-mono text-[10px] text-[#8497B3]">{meta.examples[0]}</code>
      </div>
      <Switch checked={enabled} onChange={onToggle} label={meta.label} size="sm" />
    </div>
  );
}
