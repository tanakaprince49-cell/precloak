import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import { ArrowRight, Code2, Lock } from 'lucide-react';

type NavTab =
  | 'home'
  | 'personal'
  | 'dashboard'
  | 'playground'
  | 'overview'
  | 'rules'
  | 'alerts'
  | 'api'
  | 'activity';

interface LandingViewProps {
  onNavigate: (tab: NavTab) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_surreal_safe_people_1798618958228.jpg';
const PERSONAL_IMAGE = '/src/assets/images/feature_personal_happy_1798618960377.jpg';
const DEVELOPERS_IMAGE = '/src/assets/images/feature_developers_happy_1798618960047.jpg';
const HARMONY_IMAGE = '/src/assets/images/feature_safe_harmony_1798618960312.jpg';

const ENGINE_CAPABILITIES = [
  {
    title: 'Secrets & credentials',
    body: 'API keys, GitHub/AWS/Stripe/Slack tokens, PEM private keys, bearer tokens, and labelled passwords.',
  },
  {
    title: 'Personal information',
    body: 'Email addresses, regional phone numbers, configured names, and personal identifiers.',
  },
  {
    title: 'Custom business rules',
    body: 'Internal project codes, customer IDs, confidential product terms, and regex patterns.',
  },
  {
    title: 'Transparent limits',
    body: 'Never claims 100% detection. Protection applies strictly to matched and configured patterns.',
  },
];

const INTEGRATION_STEPS = [
  {
    step: '01',
    title: 'Mask',
    body: 'POST /api/v1/scan returns the safe copy before anything is stored or logged.',
  },
  {
    step: '02',
    title: 'Chat',
    body: 'Point your OpenAI client at /api/v1. The provider only ever sees placeholders.',
  },
  {
    step: '03',
    title: 'Stream',
    body: 'Add stream: true. Deltas arrive restored, never split mid-placeholder.',
  },
];

const INTEGRATION_CODE = `const openai = new OpenAI({
  baseURL: 'https://your-gateway/api/v1',  // was api.openai.com/v1
  apiKey: process.env.PRECLOAK_KEY,
});

const res = await openai.chat.completions.create({
  model: 'gpt-4o-mini',
  messages,
  precloak: { restore_categories: ['email'] },  // secrets stay masked
});`;

const SILKY_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const HOVER_SPRING = { type: 'spring' as const, stiffness: 280, damping: 24, mass: 0.7 };

export function LandingView({ onNavigate }: LandingViewProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);

  // Subtle scroll-linked parallax gliding smoothly via spring damping
  const { scrollYProgress } = useScroll({
    target: pageRef,
    offset: ['start start', 'end end'],
  });
  const smoothScroll = useSpring(scrollYProgress, { stiffness: 75, damping: 24, mass: 0.5 });
  const heroArtY = useTransform(smoothScroll, [0, 0.45], [0, -24]);
  const harmonyArtY = useTransform(smoothScroll, [0.35, 0.95], [14, -14]);

  // Soft 3D tilt parallax on hero visual card
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 90, damping: 22, mass: 0.8 });
  const sy = useSpring(my, { stiffness: 90, damping: 22, mass: 0.8 });
  const rotY = useTransform(sx, [-0.5, 0.5], [-4, 4]);
  const rotX = useTransform(sy, [-0.5, 0.5], [3, -3]);

  const handleHeroMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    mx.set((e.clientX - rect.left) / rect.width - 0.5);
    my.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleHeroLeave = () => {
    mx.set(0);
    my.set(0);
  };

  return (
    <div ref={pageRef} className="mx-auto max-w-[1140px] space-y-20 pb-12 pt-4 sm:space-y-24">
      {/* 1. Clean Editorial SaaS Hero */}
      <section
        onPointerMove={handleHeroMove}
        onPointerLeave={handleHeroLeave}
        className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12"
      >
        <div className="space-y-6 lg:col-span-7">
          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.72, ease: SILKY_EASE }}
            className="font-display text-[44px] font-semibold leading-[1.03] tracking-[-0.045em] text-[#0A1120] sm:text-[58px] lg:text-[66px] [text-wrap:balance]"
          >
            Privacy between{' '}
            <span className="hero-prism-text">you and AI.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.1, ease: SILKY_EASE }}
            className="max-w-[520px] text-[16px] leading-[1.65] text-[#526077] sm:text-[17px]"
          >
            Keep using ChatGPT, Claude, Gemini, and LLM APIs without exposing secrets or personal
            data. Precloak masks sensitive values before they leave, and restores only what you
            approve.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.18, ease: SILKY_EASE }}
            className="flex flex-wrap items-center gap-3 pt-1"
          >
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              transition={HOVER_SPRING}
              onClick={() => onNavigate('personal')}
              className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[13.5px] font-medium"
            >
              Open Personal
              <ArrowRight className="h-3.5 w-3.5" />
            </motion.button>
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              transition={HOVER_SPRING}
              onClick={() => onNavigate('dashboard')}
              className="btn-secondary-saas inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[13.5px] font-medium"
            >
              <Code2 className="h-4 w-4 text-blue-600" />
              API & SDK
            </motion.button>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.7, delay: 0.28, ease: SILKY_EASE }}
            className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-[12.5px] font-medium text-[#64748B]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-blue-600" />
              Secrets never restored
            </span>
          </motion.div>
        </div>

        {/* Clean Framed Surreal Visual with Scroll Parallax + Soft 3D Tilt */}
        <div className="lg:col-span-5" style={{ perspective: 1100 }}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.12, ease: SILKY_EASE }}
            style={{ rotateX: rotX, rotateY: rotY, y: heroArtY }}
            className="mx-auto max-w-[430px] overflow-hidden rounded-[22px] border border-slate-900/[0.07] bg-white shadow-[0_32px_72px_-32px_rgba(37,99,235,0.28),0_2px_6px_rgba(15,23,42,0.04)] will-change-transform lg:ml-auto lg:mr-0"
          >
            <img
              src={HERO_IMAGE}
              alt="Happy animated people floating safely behind frosted blue privacy shields"
              referrerPolicy="no-referrer"
              className="h-[225px] w-full object-cover object-center transition-transform duration-700 ease-out hover:scale-[1.03] sm:h-[265px]"
            />
          </motion.div>
        </div>
      </section>

      {/* 2. Two Products — Clean Side-by-Side Architecture */}
      <section className="space-y-8">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.65, ease: SILKY_EASE }}
          className="max-w-xl space-y-2"
        >
          <h2 className="font-display text-[28px] font-semibold tracking-[-0.035em] text-[#0A1120] sm:text-[34px]">
            One engine. Two products.
          </h2>
          <p className="text-[15px] leading-relaxed text-[#526077]">
            Built for everyday AI users and engineering teams shipping LLM software.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 items-stretch">
          {/* Personal */}
          <motion.article
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            whileHover={{ y: -4 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.7, ease: SILKY_EASE }}
            className="lg-surface group flex flex-col overflow-hidden rounded-[22px] transition-shadow duration-500 hover:shadow-[0_26px_54px_-24px_rgba(37,99,235,0.22)] will-change-transform"
          >
            <div className="overflow-hidden border-b border-slate-900/[0.06] bg-sky-50">
              <img
                src={PERSONAL_IMAGE}
                alt="Happy people using laptops safely behind a translucent blue privacy veil"
                referrerPolicy="no-referrer"
                className="h-[190px] w-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
              />
            </div>

            <div className="flex flex-1 flex-col p-7">
              <h3 className="font-display text-[21px] font-semibold tracking-[-0.03em] text-[#0A1120]">
                Precloak Personal
              </h3>
              <p className="mt-2 text-[14px] leading-[1.6] text-[#526077]">
                Local browser protection for ChatGPT and Claude. Scan, preview, mask, and restore
                without sending raw prompts to our servers.
              </p>

              <ul className="mt-5 space-y-2 text-[13.5px] text-[#334155]">
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                  Automatic masking before submission
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                  Local restore and copy panel
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                  Custom terms and emergency blocking
                </li>
              </ul>

              <div className="mt-6 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('personal')}
                  className="group/link inline-flex items-center gap-1.5 text-[13.5px] font-medium text-blue-600 transition-colors hover:text-blue-800"
                >
                  Open Personal
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover/link:translate-x-1" />
                </button>
              </div>
            </div>
          </motion.article>

          {/* Developers */}
          <motion.article
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            whileHover={{ y: -4 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.7, delay: 0.1, ease: SILKY_EASE }}
            className="lg-surface group flex flex-col overflow-hidden rounded-[22px] transition-shadow duration-500 hover:shadow-[0_26px_54px_-24px_rgba(37,99,235,0.22)] will-change-transform"
          >
            <div className="overflow-hidden border-b border-slate-900/[0.06] bg-blue-50">
              <img
                src={DEVELOPERS_IMAGE}
                alt="Happy software engineers celebrating around a frosted blue API privacy gateway"
                referrerPolicy="no-referrer"
                className="h-[190px] w-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
              />
            </div>

            <div className="flex flex-1 flex-col p-7">
              <h3 className="font-display text-[21px] font-semibold tracking-[-0.03em] text-[#0A1120]">
                Precloak for Developers
              </h3>
              <p className="mt-2 text-[14px] leading-[1.6] text-[#526077]">
                An OpenAI compatible API gateway and TypeScript SDK for SaaS apps, chatbots, and
                AI agents.
              </p>

              <ul className="mt-5 space-y-2 text-[13.5px] text-[#334155]">
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                  Request scoped isolation and API auth
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                  High severity webhook alerts
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                  Redacted analytics, CSV, and PDF exports
                </li>
              </ul>

              <div className="mt-6 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="group/link inline-flex items-center gap-1.5 text-[13.5px] font-medium text-blue-600 transition-colors hover:text-blue-800"
                >
                  Read API docs
                  <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover/link:translate-x-1" />
                </button>
              </div>
            </div>
          </motion.article>
        </div>
      </section>

      {/* 3. Engine Overview — Open Surface with Gentle Parallax */}
      <motion.section
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.72, ease: SILKY_EASE }}
        className="lg-surface overflow-hidden rounded-[24px] p-7 sm:p-9"
      >
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <motion.div
            style={{ y: harmonyArtY }}
            className="overflow-hidden rounded-[18px] border border-slate-900/[0.06] will-change-transform lg:col-span-4"
          >
            <img
              src={HARMONY_IMAGE}
              alt="Joyful diverse people walking across a translucent blue glass bridge surrounded by protective shields"
              referrerPolicy="no-referrer"
              className="h-[200px] w-full object-cover object-center transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.03] lg:h-[240px]"
            />
          </motion.div>

          <div className="space-y-6 lg:col-span-8">
            <div className="space-y-2">
              <h2 className="font-display text-[26px] font-semibold tracking-[-0.035em] text-[#0A1120] sm:text-[30px]">
                No AI inference. Just deterministic rules.
              </h2>
              <p className="max-w-xl text-[14.5px] leading-[1.6] text-[#526077]">
                Scanning, masking, restoration, and policy checks run in plain code, keeping latency
                low and AI credit usage at zero.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-x-8 gap-y-5 border-t border-slate-900/[0.07] pt-6 sm:grid-cols-2">
              {ENGINE_CAPABILITIES.map((item, idx) => (
                <motion.div
                  key={item.title}
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.55, delay: idx * 0.06, ease: SILKY_EASE }}
                  className="space-y-1"
                >
                  <h3 className="text-[14px] font-semibold text-[#0A1120]">{item.title}</h3>
                  <p className="text-[13px] leading-[1.55] text-[#64748B]">{item.body}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </motion.section>

      {/* 3b. Integration — three calls, one snippet, no wall of code */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.7, ease: SILKY_EASE }}
        className="lg-surface overflow-hidden rounded-[24px] p-7 sm:p-9"
      >
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="space-y-5 lg:col-span-5">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-blue-700">
                <Code2 className="h-3 w-3" /> For developers
              </span>
              <h2 className="font-display text-[26px] font-semibold tracking-[-0.035em] text-[#0A1120] sm:text-[30px]">
                Three calls. That is the integration.
              </h2>
              <p className="max-w-md text-[14.5px] leading-[1.6] text-[#526077]">
                No SDK required, no proxy to babysit. Mask on the way out, restore what policy allows on
                the way back, and read the remaining credits from a header.
              </p>
            </div>

            <div className="space-y-3 border-t border-slate-900/[0.07] pt-5">
              {INTEGRATION_STEPS.map((item, idx) => (
                <motion.div
                  key={item.step}
                  initial={{ opacity: 0, y: 8 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.5, delay: idx * 0.07, ease: SILKY_EASE }}
                  className="flex gap-3"
                >
                  <span className="font-mono text-[11px] font-semibold text-blue-600">{item.step}</span>
                  <div className="space-y-0.5">
                    <h3 className="text-[13.5px] font-semibold text-[#0A1120]">{item.title}</h3>
                    <p className="text-[12.5px] leading-[1.5] text-[#64748B]">{item.body}</p>
                  </div>
                </motion.div>
              ))}
            </div>

            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              transition={HOVER_SPRING}
              onClick={() => onNavigate('api')}
              className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-medium"
            >
              Open the API docs
              <ArrowRight className="h-3.5 w-3.5" />
            </motion.button>
          </div>

          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-[18px] border border-slate-900/[0.07] bg-[#0B1528] shadow-[0_18px_40px_-24px_rgba(11,21,40,0.55)]">
              <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
                <span className="h-2 w-2 rounded-full bg-white/25" />
                <span className="h-2 w-2 rounded-full bg-white/25" />
                <span className="h-2 w-2 rounded-full bg-white/25" />
                <span className="ml-2 font-mono text-[10.5px] text-white/45">your-app.ts</span>
              </div>
              <pre className="overflow-x-auto p-5 font-mono text-[11.5px] leading-6 text-sky-100/90">
                {INTEGRATION_CODE}
              </pre>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-[#7B8AA3]">
              <Lock className="h-3 w-3" />
              Secrets are never restorable — not by config, policy, or request.
            </p>
          </div>
        </div>
      </motion.section>

      {/* 4. Minimal Closing CTA */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.65, ease: SILKY_EASE }}
        className="flex flex-col items-start justify-between gap-6 border-t border-slate-900/[0.08] pt-10 sm:flex-row sm:items-center"
      >
        <div className="space-y-1.5">
          <h2 className="font-display text-[24px] font-semibold tracking-[-0.035em] text-[#0A1120] sm:text-[28px]">
            Use AI without exposing what matters.
          </h2>
          <p className="text-[14px] text-[#64748B]">
            Test live masking locally or configure your own rules in seconds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.97 }}
            transition={HOVER_SPRING}
            onClick={() => onNavigate('rules')}
            className="btn-secondary-saas rounded-xl px-4 py-2.5 text-[13px] font-medium"
          >
            Configure rules
          </motion.button>
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.97 }}
            transition={HOVER_SPRING}
            onClick={() => onNavigate('playground')}
            className="btn-primary-saas inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-medium"
          >
            Launch Playground
            <ArrowRight className="h-3.5 w-3.5" />
          </motion.button>
        </div>
      </motion.section>
    </div>
  );
}
