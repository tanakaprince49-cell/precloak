import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Fingerprint, HardDrive, RotateCcw, ShieldCheck, SlidersHorizontal, Wand2 } from 'lucide-react';
import type { UsePersonalReturn } from '../../lib/personal/usePersonal.ts';
import { ShieldStudio } from './ShieldStudio.tsx';
import { RestoreStudio } from './RestoreStudio.tsx';
import { VaultPanel } from './VaultPanel.tsx';
import { TermsPanel } from './TermsPanel.tsx';

type PersonalTab = 'shield' | 'restore' | 'vault' | 'rules';

const TABS: Array<{ id: PersonalTab; label: string; icon: typeof ShieldCheck }> = [
  { id: 'shield', label: 'Shield', icon: ShieldCheck },
  { id: 'restore', label: 'Restore', icon: RotateCcw },
  { id: 'vault', label: 'Vault', icon: HardDrive },
  { id: 'rules', label: 'Rules', icon: SlidersHorizontal },
];

const PROMISES = [
  { icon: Fingerprint, label: 'Runs entirely in this browser' },
  { icon: Wand2, label: 'Deterministic — no AI inference' },
  { icon: ShieldCheck, label: 'Secrets can never be restored' },
];

interface PersonalViewProps {
  personal: UsePersonalReturn;
  onNavigateDeveloper: () => void;
}

export function PersonalView({ personal, onNavigateDeveloper }: PersonalViewProps) {
  const [tab, setTab] = useState<PersonalTab>('shield');

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[30px] font-semibold leading-none tracking-[-0.04em] text-[#0A1120] sm:text-[36px]">
                Precloak Personal
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.05em] text-emerald-700 ring-1 ring-inset ring-emerald-500/25">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                100% local
              </span>
            </div>
            <p className="max-w-2xl text-[13.5px] leading-relaxed text-[#526077]">
              Mask what matters, paste the safe version into ChatGPT or Claude, then restore the parts you
              actually need. Prompts never touch a Precloak server, because there is nothing to touch — this page
              has no backend.
            </p>
          </div>

          <button
            type="button"
            onClick={onNavigateDeveloper}
            className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-semibold"
          >
            Need the API gateway?
            <ArrowUpRight className="h-3.5 w-3.5 text-blue-600" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {PROMISES.map((promise) => {
            const Icon = promise.icon;
            return (
              <span
                key={promise.label}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/[0.06] bg-white/60 px-2.5 py-1 text-[11px] font-medium text-[#3A5173]"
              >
                <Icon className="h-3 w-3 text-blue-600" />
                {promise.label}
              </span>
            );
          })}
        </div>

        <nav className="flex flex-wrap gap-1 rounded-2xl border border-slate-900/[0.06] bg-white/55 p-1">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-semibold transition-colors ${
                  active ? 'text-white' : 'text-[#526077] hover:text-[#0B1528]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="personalTabPill"
                    transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 shadow-[0_8px_20px_-10px_rgba(37,99,235,0.7)]"
                  />
                ) : null}
                <span className="relative inline-flex items-center gap-1.5">
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      >
        {tab === 'shield' && <ShieldStudio personal={personal} onGoToRestore={() => setTab('restore')} />}
        {tab === 'restore' && <RestoreStudio personal={personal} onGoToShield={() => setTab('shield')} />}
        {tab === 'vault' && <VaultPanel personal={personal} />}
        {tab === 'rules' && <TermsPanel personal={personal} />}
      </motion.div>
    </div>
  );
}
