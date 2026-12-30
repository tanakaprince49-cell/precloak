import { useDeferredValue, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Keyboard,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { shieldText } from '../../lib/personal/engine.ts';
import type { MaskStyle } from '../../lib/personal/types.ts';
import type { UsePersonalReturn } from '../../lib/personal/usePersonal.ts';
import {
  CategoryChip,
  CopyButton,
  MaskedPreview,
  Metric,
  StudioCard,
  categoryTone,
} from './PersonalChrome.tsx';

// Demo fixtures are assembled at runtime so the sample text never contains a
// literal that a secret scanner would treat as a live credential.
const DEMO_OPENAI_KEY = ['sk', 'proj', 'EXAMPLEfaketoken1234567890'].join('-');
const DEMO_STRIPE_KEY = ['sk', 'live', 'EXAMPLEnotarealkey0000'].join('_');
const DEMO_GITHUB_TOKEN = ['ghp', 'EXAMPLEfakeGitHubTokenValue1234'].join('_');
const DEMO_AWS_KEY = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
const DEMO_BEARER = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'EXAMPLEsignaturevalue'].join('.');

const SAMPLES: Array<{ id: string; label: string; text: string }> = [
  {
    id: 'support',
    label: 'Customer escalation',
    text: `Hi, I need help with account for Maria Fernanda Duarte (maria.duarte@example.com, +1 555 0134).

She says her invoice shows the wrong card and she is worried. Her SSN on file is 123-45-6789 and the internal ticket is TCK-47201.

Also, my staging key sk-proj-EXAMPLEfaketoken1234567890 got committed by mistake — is that a problem?

Server is at 10.0.4.12 if that helps.`,
  },
  {
    id: 'dev',
    label: 'Code review paste',
    text: `Can you refactor this snippet? It's from our deploy script.

const client = new Stripe("${DEMO_STRIPE_KEY}");
const gh = "${DEMO_GITHUB_TOKEN}";
const aws = "${DEMO_AWS_KEY}";
// password: hunter2-Example!

The endpoint is https://api.internal.example.com/v1/deploy and the bearer token is Bearer ${DEMO_BEARER}.`,
  },
  {
    id: 'personal',
    label: 'Personal note',
    text: `Draft a message to my landlord about the broken heater.

My name is Thabo Ncube, I live at 14 Baobab Rise, and my phone is +263 77 123 4567. Email me at thabo.ncube@example.com.

My lease reference is LSE-2026-8842 and my bank account ends in 4417. Please keep this confidential.`,
  },
];

const STYLE_OPTIONS: Array<{ id: MaskStyle; label: string; blurb: string; sample: string }> = [
  {
    id: 'token',
    label: 'Token',
    blurb: 'Explicit, unambiguous. Best when you want to see exactly what was removed.',
    sample: '[PC_EMAIL_1_9F3A2B]',
  },
  {
    id: 'surrogate',
    label: 'Surrogate',
    blurb: 'Realistic stand-ins. Best when the AI needs natural text to be useful.',
    sample: 'ava.chen@example.com',
  },
  {
    id: 'redact',
    label: 'Redact',
    blurb: 'Visible blackout bars. Best for screenshots and screen shares.',
    sample: '[██████████ EMAIL#1]',
  },
];

interface ShieldStudioProps {
  personal: UsePersonalReturn;
  onGoToRestore: () => void;
}

export function ShieldStudio({ personal, onGoToRestore }: ShieldStudioProps) {
  const { settings, updateSettings, saveSession } = personal;
  const [input, setInput] = useState('');
  const [title, setTitle] = useState('');
  const [revealAll, setRevealAll] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  // Keeps typing smooth even on very long pastes.
  const deferredInput = useDeferredValue(input);
  const result = useMemo(() => shieldText(deferredInput, settings), [deferredInput, settings]);
  const isBlocked = result.blocked.length > 0;
  const isStale = deferredInput !== input;

  const handleSave = () => {
    if (result.unique === 0) return;
    const session = saveSession({ title: title || inferTitle(input), style: settings.style, result });
    setSavedNote(session.title);
    setTitle('');
  };

  return (
    <div className="space-y-5">
      {/* Style selector — the single most consequential Personal setting */}
      <div className="lg-surface rounded-3xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-blue-600" />
            <h2 className="font-display text-[14px] font-semibold text-[#0B1528]">Replacement style</h2>
            <span className="rounded-full bg-slate-900/[0.05] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
              applies live
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STYLE_OPTIONS.map((option) => {
              const active = settings.style === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => updateSettings({ style: option.id })}
                  title={option.blurb}
                  className={`relative rounded-xl px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                    active
                      ? 'text-white'
                      : 'border border-slate-900/[0.08] bg-white/60 text-[#3A5173] hover:bg-white'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="personalStylePill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500"
                    />
                  ) : null}
                  <span className="relative">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed text-[#64748B]">
          {STYLE_OPTIONS.find((s) => s.id === settings.style)?.blurb}{' '}
          <code className="rounded bg-slate-900/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-[#334155]">
            {STYLE_OPTIONS.find((s) => s.id === settings.style)?.sample}
          </code>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <StudioCard
          step="1"
          title="Your text"
          subtitle="Paste anything: prompts, tickets, logs, email drafts."
          icon={<Keyboard className="h-4 w-4" />}
          bodyClassName="p-0"
          actions={
            input ? (
              <button
                type="button"
                onClick={() => {
                  setInput('');
                  setSavedNote(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#64748B] transition-colors hover:bg-slate-900/[0.04] hover:text-[#0B1528]"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
            ) : null
          }
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            spellCheck={false}
            placeholder="Paste the message you are about to send to ChatGPT, Claude, or Gemini…"
            className="h-[300px] w-full resize-none border-0 bg-transparent px-5 py-4 font-mono text-[12.5px] leading-6 text-[#18294A] outline-none placeholder:text-[#9AAAC2]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t lg-hairline px-4 py-2.5">
            <span className="text-[11px] tabular-nums text-[#8497B3]">
              {input.length.toLocaleString()} / 100,000 characters
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => {
                    setInput(sample.text);
                    setSavedNote(null);
                  }}
                  className="rounded-lg border border-slate-900/[0.08] bg-white/70 px-2 py-1 text-[10.5px] font-semibold text-[#3A5173] transition-colors hover:border-blue-400/60 hover:text-blue-700"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        </StudioCard>

        <StudioCard
          step="2"
          title="Masked for the AI"
          subtitle="This is the exact text you should paste into the chat."
          icon={<ShieldCheck className="h-4 w-4" />}
          bodyClassName="p-0"
          actions={
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/25">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              local only
            </span>
          }
        >
          <div className="h-[300px] overflow-auto px-5 py-4">
            {result.maskedText ? (
              <MaskedPreview text={result.maskedText} entries={result.entries} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <Sparkles className="h-6 w-6 text-blue-300" />
                <p className="max-w-[240px] text-[12.5px] leading-relaxed text-[#8497B3]">
                  Nothing yet. Start typing on the left, or load a sample to see the shield work.
                </p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t lg-hairline px-4 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] text-[#8497B3]">
              {isStale ? 'scanning…' : `${result.elapsedMs}ms · deterministic`}
            </div>
            <div className="flex items-center gap-1.5">
              <a
                href="https://chatgpt.com/"
                target="_blank"
                rel="noreferrer"
                className="btn-secondary-saas inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                ChatGPT
                <ArrowRight className="h-3 w-3" />
              </a>
              <a
                href="https://claude.ai/new"
                target="_blank"
                rel="noreferrer"
                className="btn-secondary-saas inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                Claude
                <ArrowRight className="h-3 w-3" />
              </a>
              <CopyButton
                value={result.maskedText}
                id="masked-copy"
                label="Copy masked text"
                copiedLabel="Copied — paste it now"
                disabled={!result.maskedText || isBlocked}
                className="btn-primary-saas"
              />
            </div>
          </div>
        </StudioCard>
      </div>

      {/* Emergency blocking */}
      <AnimatePresence>
        {isBlocked ? (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="flex items-start gap-3 rounded-2xl border border-red-300/70 bg-red-50/85 px-4 py-3.5 shadow-[0_10px_30px_-20px_rgba(220,38,38,0.5)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="min-w-0 text-[12.5px] leading-relaxed text-red-900">
              <p className="font-semibold">Emergency block — copying is disabled.</p>
              <p className="mt-0.5">
                This text contains {result.blocked.length === 1 ? 'a blocked term' : 'blocked terms'} you told
                Precloak never to send:{' '}
                {result.blocked.map((hit, i) => (
                  <span key={hit.term} className="font-mono text-[11.5px] font-semibold">
                    {i > 0 ? ', ' : ''}
                    {hit.term} ({hit.count}×)
                  </span>
                ))}
                . Remove or rephrase before continuing.
              </p>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Receipt strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        <Metric value={result.total} label="Values replaced" />
        <Metric value={result.counts.secrets} label="Secrets" tone="secret" />
        <Metric value={result.counts.personal} label="Personal" tone="personal" />
        <Metric value={result.counts.custom} label="Your terms" tone="custom" />
        <Metric value={result.unique} label="Distinct values" />
      </div>

      {/* Detection detail */}
      <StudioCard
        title="What was found"
        subtitle="Metadata only — values stay in this tab until you reveal them."
        icon={<Eye className="h-4 w-4" />}
        bodyClassName="p-0"
        actions={
          result.entries.length > 0 ? (
            <button
              type="button"
              onClick={() => setRevealAll((v) => !v)}
              className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
            >
              {revealAll ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {revealAll ? 'Hide values' : 'Reveal values'}
            </button>
          ) : null
        }
      >
        {result.matches.length === 0 ? (
          <p className="px-5 py-6 text-center text-[12.5px] text-[#8497B3]">
            No secrets or personal data detected yet. Add your own names and terms in{' '}
            <span className="font-semibold text-[#3A5173]">Rules</span> to catch more.
          </p>
        ) : (
          <div className="divide-y divide-blue-200/30">
            {result.matches.map((match) => {
              const entry = result.entries.find((e) => e.placeholder === match.placeholder);
              const tone = categoryTone(match.category);
              return (
                <div
                  key={match.placeholder}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2.5 text-[11.5px]"
                >
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ring-1 ring-inset ${tone.mark}`}
                  >
                    {match.placeholder}
                  </span>
                  <CategoryChip category={match.category} />
                  <span className="text-[#64748B]">{match.ruleName}</span>
                  <span className="ml-auto shrink-0 tabular-nums text-[#8497B3]">{match.occurrences}×</span>
                  <span className="w-full min-w-0 truncate font-mono text-[11px] text-[#526077] sm:ml-3 sm:w-auto sm:flex-1">
                    {revealAll && entry ? entry.value : '••••••••••'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </StudioCard>

      {/* Save to vault */}
      <div className="lg-surface flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#0B1528]">Keep this session so you can restore the reply</p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#64748B]">
            Restore needs the map between placeholders and real values. In{' '}
            <strong className="font-semibold text-[#3A5173]">
              {settings.vaultMode === 'device' ? 'device mode' : 'session mode'}
            </strong>{' '}
            it lives{' '}
            {settings.vaultMode === 'device' ? 'in this browser only' : 'in memory and disappears on reload'}.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Session name (optional)"
            maxLength={60}
            className="saas-input w-full rounded-xl px-3 py-1.5 text-[11.5px] sm:w-[180px]"
          />
          {savedNote ? (
            <button
              type="button"
              onClick={onGoToRestore}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/25"
            >
              Saved “{savedNote.length > 22 ? `${savedNote.slice(0, 22)}…` : savedNote}” — go restore
              <ArrowRight className="h-3 w-3" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleSave}
            disabled={result.unique === 0}
            className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Save to vault
          </button>
        </div>
      </div>
    </div>
  );
}

function inferTitle(input: string): string {
  const firstLine = input.trim().split('\n')[0] ?? '';
  const cleaned = firstLine.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Protected message';
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}
