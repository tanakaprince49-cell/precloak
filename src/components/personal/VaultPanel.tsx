import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ChevronDown,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  ShieldOff,
  Timer,
  Trash2,
} from 'lucide-react';
import type { UsePersonalReturn } from '../../lib/personal/usePersonal.ts';
import type { VaultMode } from '../../lib/personal/types.ts';
import { CategoryChip, CopyButton, StudioCard, formatBytes } from './PersonalChrome.tsx';

interface VaultPanelProps {
  personal: UsePersonalReturn;
}

const MODE_COPY: Record<VaultMode, { title: string; blurb: string; warning: string }> = {
  session: {
    title: 'Session only',
    blurb: 'Placeholder maps live in this tab’s memory. Reloading or closing the tab erases them.',
    warning:
      'Only your style and mode choice are remembered. Protected values are never written, and restore stops working when this tab closes.',
  },
  device: {
    title: 'This device',
    blurb: 'Placeholder maps are written to this browser’s localStorage so restore survives a reload.',
    warning:
      'Anyone with access to this browser profile can read those values. Use this only on a device you control.',
  },
};

export function VaultPanel({ personal }: VaultPanelProps) {
  const { settings, updateSettings, sessions, activeSessionId, selectSession, deleteSession, wipeEverything, storageReady, footprintBytes } =
    personal;
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [confirmWipe, setConfirmWipe] = useState(false);

  return (
    <div className="space-y-5">
      <StudioCard
        title="Where your vault lives"
        subtitle="Precloak Personal has no account, no sync, and no server-side vault."
        icon={<Database className="h-4 w-4" />}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(Object.keys(MODE_COPY) as VaultMode[]).map((mode) => {
            const active = settings.vaultMode === mode;
            const disabled = mode === 'device' && !storageReady;
            const copy = MODE_COPY[mode];
            return (
              <button
                key={mode}
                type="button"
                disabled={disabled}
                onClick={() => updateSettings({ vaultMode: mode })}
                className={`relative overflow-hidden rounded-2xl border px-4 py-3.5 text-left transition-all duration-200 ${
                  active
                    ? 'border-blue-400/70 bg-blue-50/60 shadow-[0_10px_28px_-20px_rgba(37,99,235,0.55)]'
                    : 'border-slate-900/[0.08] bg-white/55 hover:border-blue-300/60'
                } ${disabled ? 'cursor-not-allowed opacity-55' : ''}`}
              >
                <div className="flex items-center gap-2">
                  {mode === 'session' ? (
                    <Timer className={`h-3.5 w-3.5 ${active ? 'text-blue-600' : 'text-[#8497B3]'}`} />
                  ) : (
                    <HardDrive className={`h-3.5 w-3.5 ${active ? 'text-blue-600' : 'text-[#8497B3]'}`} />
                  )}
                  <p className="text-[12.5px] font-semibold text-[#0B1528]">{copy.title}</p>
                  {active ? (
                    <span className="ml-auto rounded-full bg-blue-600 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.06em] text-white">
                      active
                    </span>
                  ) : null}
                </div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#526077]">{copy.blurb}</p>
                {active ? (
                  <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-[#8A6D1F]">
                    <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                    {copy.warning}
                  </p>
                ) : null}
                {disabled ? (
                  <p className="mt-2 text-[10.5px] font-semibold text-[#B45309]">
                    Storage blocked in this context — memory fallback only.
                  </p>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-900/[0.03] px-3.5 py-2.5 text-[11px] text-[#526077]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${storageReady ? 'bg-emerald-500' : 'bg-amber-500'}`}
            />
            {storageReady ? 'Browser storage available' : 'Browser storage unavailable — running memory-only'}
          </span>
          <span className="tabular-nums">
            {storageReady ? `${formatBytes(footprintBytes)} on this device` : '0 B written'}
          </span>
        </div>
      </StudioCard>

      <StudioCard
        title={`Saved sessions (${sessions.length})`}
        subtitle="Counts and masked text are safe to keep. Real values are what the vault protects."
        icon={<HardDrive className="h-4 w-4" />}
        bodyClassName="p-0"
        actions={
          sessions.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (confirmWipe) {
                  wipeEverything();
                  setConfirmWipe(false);
                } else {
                  setConfirmWipe(true);
                  window.setTimeout(() => setConfirmWipe(false), 4000);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                confirmWipe
                  ? 'bg-red-600 text-white'
                  : 'border border-slate-900/[0.08] bg-white/70 text-[#64748B] hover:text-red-700'
              }`}
            >
              <Trash2 className="h-3 w-3" />
              {confirmWipe ? 'Tap again to erase everything' : 'Wipe all local data'}
            </button>
          ) : null
        }
      >
        {sessions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-12 text-center">
            <ShieldOff className="h-6 w-6 text-blue-300" />
            <p className="text-[13px] font-semibold text-[#0B1528]">Vault is empty</p>
            <p className="max-w-xs text-[11.5px] leading-relaxed text-[#8497B3]">
              Protect something in Shield and press “Save to vault”. Sessions keep the placeholder map needed to
              restore a reply later.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-blue-200/30">
            {sessions.map((session) => {
              const open = activeSessionId === session.id;
              const isRevealed = revealed[session.id] ?? false;
              return (
                <div key={session.id}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                    <button
                      type="button"
                      onClick={() => selectSession(open ? null : session.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-[#8497B3] transition-transform ${
                          open ? 'rotate-180' : ''
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-[#0B1528]">{session.title}</p>
                        <p className="text-[10.5px] text-[#8497B3]">
                          {new Date(session.createdAt).toLocaleString()} · {session.entries.length} distinct ·{' '}
                          {session.total} replaced · {session.style}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <CopyButton
                        value={session.maskedText}
                        id={`session-copy-${session.id}`}
                        label="Masked"
                        copiedLabel="Copied"
                        className="btn-secondary-saas"
                        icon={false}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealed((prev) => ({ ...prev, [session.id]: !prev[session.id] }))
                        }
                        className="btn-secondary-saas inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                        title={isRevealed ? 'Hide real values' : 'Reveal real values'}
                      >
                        {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSession(session.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-xl border border-slate-900/[0.08] bg-white/70 text-[#8497B3] transition-colors hover:border-red-300 hover:text-red-600"
                        title="Delete session"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <AnimatePresence initial={false}>
                    {open ? (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="space-y-1.5 bg-slate-900/[0.02] px-5 py-3">
                          {session.entries.map((entry) => (
                            <div
                              key={entry.placeholder}
                              className="flex flex-wrap items-center gap-2 text-[11px]"
                            >
                              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10.5px] text-[#334155] ring-1 ring-inset ring-slate-900/[0.06]">
                                {entry.placeholder}
                              </code>
                              <CategoryChip category={entry.category} />
                              <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-[#526077]">
                                {isRevealed ? entry.value : '••••••••••••'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </StudioCard>

      <div className="rounded-2xl border border-slate-900/[0.07] bg-white/55 px-4 py-3 text-[11.5px] leading-relaxed text-[#526077]">
        <strong className="font-semibold text-[#0B1528]">Deleting is deleting.</strong> Wiping removes every
        saved session, placeholder map, and saved rule from this browser. Precloak cannot recover it, because
        Precloak never had a copy.
      </div>
    </div>
  );
}
