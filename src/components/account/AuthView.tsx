import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, KeyRound, Loader2, Lock, Mail, ShieldCheck, Sparkles, User } from 'lucide-react';
import type { useAccount } from '../../lib/account/useAccount.ts';

interface AuthViewProps {
  account: ReturnType<typeof useAccount>;
  /** Shown above the form so the visitor knows why they landed here. */
  intent?: string;
  onSignedIn?: () => void;
}

const PERKS = [
  '2,500 starter credits — no card',
  'Masking API + OpenAI-compatible proxy',
  'Per-key policies, logs and usage analytics',
];

export function AuthView({ account, intent, onSignedIn }: AuthViewProps) {
  const [mode, setMode] = useState<'signup' | 'signin'>('signup');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);

    const result =
      mode === 'signup' ? await account.signup(email, name, password) : await account.login(email, password);

    if (result.ok) {
      setPassword('');
      onSignedIn?.();
    } else {
      setError(result.error ?? 'Something went wrong.');
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1.05fr_0.95fr]">
      {/* Pitch */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="lg-surface rounded-3xl p-6 sm:p-8"
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-blue-700 ring-1 ring-inset ring-blue-500/25">
          <Sparkles className="h-3 w-3" /> Developer pack
        </span>

        <h1 className="font-display mt-4 text-[26px] font-semibold leading-tight tracking-[-0.03em] text-[#0B1528] sm:text-[30px]">
          {intent ?? 'Create your account to get an API key'}
        </h1>
        <p className="mt-2.5 max-w-md text-[13px] leading-relaxed text-[#526480]">
          Precloak sits in front of your AI provider. Sensitive values are replaced with placeholders
          before a request leaves your infrastructure, and restored in the reply only when your policy
          allows it.
        </p>

        <ul className="mt-5 space-y-2">
          {PERKS.map((perk) => (
            <li key={perk} className="flex items-start gap-2 text-[12.5px] text-[#3A5173]">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              {perk}
            </li>
          ))}
        </ul>

        <div className="mt-6 rounded-2xl border border-slate-900/[0.07] bg-white/55 p-4">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8497B3]">
            What you get
          </p>
          <div className="mt-2 grid grid-cols-3 gap-3">
            {[
              { value: '1', label: 'call, 1 credit' },
              { value: '18', label: 'secret categories' },
              { value: '0', label: 'raw values stored' },
            ].map((stat) => (
              <div key={stat.label}>
                <p className="font-display text-[20px] font-semibold leading-none text-[#0B1528]">{stat.value}</p>
                <p className="mt-1 text-[10.5px] leading-tight text-[#8497B3]">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="mt-4 flex items-center gap-1.5 text-[11px] text-[#8497B3]">
          <Lock className="h-3 w-3" />
          Passwords are scrypt-hashed, sessions live in an httpOnly cookie.
        </p>
      </motion.section>

      {/* Form */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
        className="lg-surface-elevated rounded-3xl p-6 sm:p-7"
      >
        <div className="flex rounded-xl bg-slate-900/[0.04] p-1">
          {(['signup', 'signin'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                setMode(option);
                setError(null);
              }}
              className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                mode === option ? 'bg-white text-[#0B1528] shadow-sm' : 'text-[#64748B] hover:text-[#0B1528]'
              }`}
            >
              {option === 'signup' ? 'Create account' : 'Sign in'}
            </button>
          ))}
        </div>

        <div className="mt-5 space-y-3">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8497B3]">Email</span>
            <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-900/[0.09] bg-white/80 px-3">
              <Mail className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
              <input
                type="email"
                value={email}
                autoComplete="email"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                className="w-full bg-transparent py-2 text-[13px] text-[#0B1528] outline-none placeholder:text-[#A9B6C8]"
              />
            </div>
          </label>

          {mode === 'signup' ? (
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8497B3]">
                Your name
              </span>
              <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-900/[0.09] bg-white/80 px-3">
                <User className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                <input
                  value={name}
                  autoComplete="name"
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Tanaka Prince"
                  className="w-full bg-transparent py-2 text-[13px] text-[#0B1528] outline-none placeholder:text-[#A9B6C8]"
                />
              </div>
            </label>
          ) : null}

          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#8497B3]">
              Password
            </span>
            <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-900/[0.09] bg-white/80 px-3">
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
              <input
                type="password"
                value={password}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                onChange={(event) => setPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void submit();
                }}
                placeholder={mode === 'signup' ? 'At least 10 characters' : 'Your password'}
                className="w-full bg-transparent py-2 text-[13px] text-[#0B1528] outline-none placeholder:text-[#A9B6C8]"
              />
            </div>
          </label>
        </div>

        {error ? (
          <p className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-[11.5px] font-medium text-red-700">{error}</p>
        ) : null}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || !email || !password}
          className="btn-primary-saas mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRight className="h-3.5 w-3.5" />}
          {mode === 'signup' ? 'Create account and continue' : 'Sign in'}
        </button>

        <p className="mt-3 text-center text-[10.5px] leading-relaxed text-[#8497B3]">
          {mode === 'signup'
            ? 'You get 2,500 credits immediately. No card, no email verification in this build.'
            : 'Your session lasts 30 days on this device.'}
        </p>
      </motion.section>
    </div>
  );
}
