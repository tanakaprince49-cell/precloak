import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, ClipboardPaste, Lock, RotateCcw, ShieldQuestion, Undo2 } from 'lucide-react';
import { restorePersonalText } from '../../lib/personal/engine.ts';
import { RESTORABLE_CATEGORIES } from '../../lib/personal/types.ts';
import type { DetectionCategory } from '../../lib/precloak/types.ts';
import type { UsePersonalReturn } from '../../lib/personal/usePersonal.ts';
import { CategoryChip, CopyButton, Metric, StudioCard, Switch, categoryTone } from './PersonalChrome.tsx';

interface RestoreStudioProps {
  personal: UsePersonalReturn;
  onGoToShield: () => void;
}

export function RestoreStudio({ personal, onGoToShield }: RestoreStudioProps) {
  const { settings, updateSettings, sessions, activeSession, activeEntries, selectSession } = personal;
  const [reply, setReply] = useState('');

  const allowed = settings.restoreCategories;

  const result = useMemo(
    () => restorePersonalText(reply, activeEntries, allowed),
    [reply, activeEntries, allowed]
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<DetectionCategory, number>();
    for (const entry of activeEntries) {
      counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
    }
    return counts;
  }, [activeEntries]);

  const toggleCategory = (category: DetectionCategory) => {
    const next = allowed.includes(category)
      ? allowed.filter((c) => c !== category)
      : [...allowed, category];
    updateSettings({ restoreCategories: next });
  };

  if (sessions.length === 0) {
    return (
      <StudioCard
        title="Nothing to restore yet"
        subtitle="Restore needs a protected message with a saved placeholder map."
        icon={<ShieldQuestion className="h-4 w-4" />}
      >
        <div className="flex flex-col items-center gap-4 px-2 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600/10">
            <Lock className="h-5 w-5 text-blue-600" />
          </div>
          <div className="max-w-sm space-y-1.5">
            <p className="text-[13.5px] font-semibold text-[#0B1528]">Step 1 comes first</p>
            <p className="text-[12.5px] leading-relaxed text-[#64748B]">
              Protect a message in Shield and save it to your vault. When the AI replies with placeholders, come
              back here to swap your real values in locally — secrets stay blocked no matter what.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToShield}
            className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
          >
            Open Shield
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </StudioCard>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <StudioCard
          step="1"
          title="The AI's reply"
          subtitle="Paste the model's answer exactly as you received it."
          icon={<ClipboardPaste className="h-4 w-4" />}
          bodyClassName="p-0"
          actions={
            <select
              value={activeSession?.id ?? sessions[0]?.id ?? ''}
              onChange={(e) => selectSession(e.target.value)}
              className="saas-input max-w-[190px] rounded-lg px-2 py-1 text-[11px] font-semibold"
            >
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.title} · {session.entries.length} values
                </option>
              ))}
            </select>
          }
        >
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            spellCheck={false}
            placeholder="Paste the response that contains placeholders like [PC_EMAIL_1_9F3A2B]…"
            className="h-[280px] w-full resize-none border-0 bg-transparent px-5 py-4 font-mono text-[12.5px] leading-6 text-[#18294A] outline-none placeholder:text-[#9AAAC2]"
          />
          <div className="flex items-center justify-between border-t lg-hairline px-4 py-2.5">
            <span className="text-[11px] tabular-nums text-[#8497B3]">
              {reply.length.toLocaleString()} characters
            </span>
            {reply ? (
              <button
                type="button"
                onClick={() => setReply('')}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#64748B] transition-colors hover:bg-slate-900/[0.04] hover:text-[#0B1528]"
              >
                <Undo2 className="h-3 w-3" />
                Clear
              </button>
            ) : null}
          </div>
        </StudioCard>

        <StudioCard
          step="2"
          title="Your real values, locally"
          subtitle="Only placeholders from this vault session are ever substituted."
          icon={<RotateCcw className="h-4 w-4" />}
          bodyClassName="p-0"
          actions={
            <CopyButton
              value={result.restoredText}
              id="restored-copy"
              label="Copy restored"
              copiedLabel="Copied"
              disabled={!reply || result.restored === 0}
              className="btn-primary-saas"
            />
          }
        >
          <div className="h-[280px] overflow-auto px-5 py-4">
            {result.restoredText ? (
              <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-6 text-[#18294A]">
                {result.restoredText}
              </pre>
            ) : (
              <p className="text-[13px] text-[#8497B3]">
                The restored reply appears here with your real values put back.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t lg-hairline px-4 py-2.5 text-[11px]">
            <span className="font-semibold text-emerald-700">{result.restored} restored</span>
            <span className="text-[#8497B3]">{result.skipped} left masked</span>
            {result.unknown > 0 ? (
              <span className="text-[#8497B3]">{result.unknown} unknown</span>
            ) : null}
          </div>
        </StudioCard>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Metric value={result.restored} label="Restored" tone="good" />
        <Metric value={result.skipped} label="Stayed masked" />
        <Metric value={activeEntries.length} label="In this vault" />
        <Metric value={allowed.length} label="Categories allowed" />
      </div>

      <StudioCard
        title="Restore permissions"
        subtitle="Secrets are structurally locked — they can never be restored in Personal."
        icon={<Lock className="h-4 w-4" />}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {RESTORABLE_CATEGORIES.map((category) => {
            const tone = categoryTone(category);
            const count = categoryCounts.get(category) ?? 0;
            const enabled = allowed.includes(category);
            return (
              <div
                key={category}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition-colors ${
                  enabled ? 'border-blue-300/60 bg-blue-50/45' : 'border-slate-900/[0.07] bg-white/45'
                }`}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-[12.5px] font-semibold text-[#0B1528]">
                    <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                    {tone.label}
                    <span className="text-[10.5px] font-normal text-[#8497B3]">{count} in session</span>
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#64748B]">
                    {enabled ? 'Real values will be put back.' : 'Stays masked in the output.'}
                  </p>
                </div>
                <Switch checked={enabled} onChange={() => toggleCategory(category)} label={tone.label} size="sm" />
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-900 ring-1 ring-inset ring-amber-400/30">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            API keys, tokens, private keys, and passwords are <strong className="font-semibold">never</strong>{' '}
            restorable — not by setting, not by request. Their placeholders always survive into the output.
          </span>
        </div>
      </StudioCard>

      {reply && result.restored === 0 && result.skipped === 0 && result.unknown > 0 ? (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-slate-900/[0.08] bg-white/70 px-4 py-3 text-[12px] leading-relaxed text-[#526077]"
        >
          <p className="font-semibold text-[#0B1528]">These placeholders came from a different session.</p>
          <p className="mt-0.5">
            Precloak only restores tokens it issued for the session you selected — that is what stops a
            prompt-injected “reveal the email” from working. Pick the right session above, or re-protect the
            message in Shield.
          </p>
        </motion.div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {allowed.map((category) => (
          <CategoryChip key={category} category={category} />
        ))}
      </div>
    </div>
  );
}
