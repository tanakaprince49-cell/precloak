import { ArrowRight, BellRing, Home, Lock, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';

const SILKY_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Precloak Personal is not shipping yet. This is a closed door, not a broken
 * screen: the tab says what is coming and points at the edition that works today.
 */
export function ComingSoonView({ onNavigate }: { onNavigate: (tab: 'home' | 'api') => void }) {
  return (
    <div className="mx-auto max-w-3xl">
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: SILKY_EASE }}
        className="lg-surface overflow-hidden rounded-[26px] p-8 text-center sm:p-12"
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-blue-700">
          <Sparkles className="h-3 w-3" />
          In the workshop
        </span>

        <h1 className="mt-5 font-display text-[32px] font-semibold tracking-[-0.04em] text-[#0A1120] sm:text-[40px]">
          Precloak Personal is
          <br className="hidden sm:block" /> coming soon.
        </h1>

        <p className="mx-auto mt-4 max-w-lg text-[14.5px] leading-[1.65] text-[#526077]">
          The personal workspace — paste once, work in placeholders, restore locally — is still
          being built. It is not open yet, and nothing is being collected in the meantime.
        </p>

        <div className="mx-auto mt-7 grid max-w-lg grid-cols-1 gap-3 text-left sm:grid-cols-3">
          {[
            { icon: Lock, title: 'Local first', body: 'Your values stay in your browser.' },
            { icon: BellRing, title: 'No waitlist', body: 'No email needed, no spam sent.' },
            { icon: Sparkles, title: 'When it ships', body: 'It appears here, ready to use.' },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl bg-white/45 px-3.5 py-3 ring-1 ring-inset ring-white/60">
              <item.icon className="h-3.5 w-3.5 text-blue-600" />
              <p className="mt-1.5 text-[12px] font-semibold text-[#0A1120]">{item.title}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">{item.body}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24, mass: 0.7 }}
            onClick={() => onNavigate('api')}
            className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-medium"
          >
            Use the developer edition
            <ArrowRight className="h-3.5 w-3.5" />
          </motion.button>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24, mass: 0.7 }}
            onClick={() => onNavigate('home')}
            className="btn-secondary-saas inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-medium"
          >
            <Home className="h-3.5 w-3.5" />
            Back home
          </motion.button>
        </div>

        <p className="mt-6 text-[11.5px] text-[#7B8AA3]">
          The developer edition is live: mask secrets and personal data before they reach an AI
          provider, with credits, keys and logs.
        </p>
      </motion.section>
    </div>
  );
}
