import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Columns2,
  Copy,
  Layers,
  Lock,
  Play,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { CATEGORY_MAP, isSecretCategory } from '../lib/dataveil/patterns.ts';
import type {
  ChatCompletionResponse,
  DetectionCategory,
  PublicGatewayConfig,
  ScanResponse,
} from '../lib/dataveil/types.ts';
import { HighlightedText } from './HighlightedText.tsx';

const FROSTED_VEIL_LOGO = '/src/assets/images/logo_frosted_veil_1798617845628.jpg';

interface PlaygroundViewProps {
  config: PublicGatewayConfig | null;
  apiKey: string;
  onGatewayEvent: () => void;
}

interface GatewayProof {
  response: ChatCompletionResponse;
  headers: {
    requestId: string | null;
    maskedCount: string | null;
    processingTime: string | null;
    mode: string | null;
  };
}

type ChamberMode = 'split' | 'lens';

const RESTORABLE_OPTIONS: Array<{ id: DetectionCategory; label: string }> = [
  { id: 'email', label: 'Emails' },
  { id: 'phone', label: 'Phones' },
  { id: 'person_name', label: 'Names' },
  { id: 'personal_id', label: 'IDs' },
  { id: 'custom', label: 'Custom' },
];

export function PlaygroundView({ config, apiKey, onGatewayEvent }: PlaygroundViewProps) {
  const [inputText, setInputText] = useState('');
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [gatewayProof, setGatewayProof] = useState<GatewayProof | null>(null);
  const [restoreSelection, setRestoreSelection] = useState<DetectionCategory[]>([]);
  const [echoSanitized, setEchoSanitized] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [chamberMode, setChamberMode] = useState<ChamberMode>('split');
  const [veilPos, setVeilPos] = useState(50);
  const [isDraggingVeil, setIsDraggingVeil] = useState(false);

  const lensStageRef = useRef<HTMLDivElement | null>(null);
  const chamberRef = useRef<HTMLElement | null>(null);

  // Subtle 3D tilt physics for the optical hero sculpture
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const springX = useSpring(mouseX, { stiffness: 120, damping: 18, mass: 0.6 });
  const springY = useSpring(mouseY, { stiffness: 120, damping: 18, mass: 0.6 });
  const orbRotateY = useTransform(springX, [-0.5, 0.5], [-14, 14]);
  const orbRotateX = useTransform(springY, [-0.5, 0.5], [12, -12]);
  const shardShiftX = useTransform(springX, [-0.5, 0.5], [-14, 14]);
  const shardShiftY = useTransform(springY, [-0.5, 0.5], [-10, 10]);
  const shardNegX = useTransform(shardShiftX, (v) => -v * 0.85);
  const shardNegY = useTransform(shardShiftY, (v) => -v * 0.85);

  const handleHeroPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleHeroPointerLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
  };

  // GPU-friendly cursor spotlight over the glass chamber (no React re-render)
  const handleChamberSpotlight = (e: ReactPointerEvent<HTMLElement>) => {
    const el = chamberRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  // Veil curtain pointer drag
  const updateVeilFromClientX = (clientX: number) => {
    const stage = lensStageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setVeilPos(Math.max(4, Math.min(96, pct)));
  };

  useEffect(() => {
    if (!isDraggingVeil) return;
    const onMove = (e: PointerEvent) => updateVeilFromClientX(e.clientX);
    const onUp = () => setIsDraggingVeil(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isDraggingVeil]);

  const handleSliderKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setVeilPos((v) => Math.max(4, v - 4));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setVeilPos((v) => Math.min(96, v + 4));
    }
  };

  const authHeaders = (): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey.trim()) {
      h.Authorization = `Bearer ${apiKey.trim()}`;
    }
    return h;
  };

  const toggleRestoreCategory = (cat: DetectionCategory) => {
    setRestoreSelection((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const handleReset = () => {
    setInputText('');
    setScanResult(null);
    setGatewayProof(null);
    setErrorMsg(null);
    setChamberMode('split');
    setVeilPos(50);
  };

  const handleScan = async () => {
    if (!inputText.trim()) {
      setErrorMsg('Enter text first to run a privacy scan.');
      return;
    }
    setErrorMsg(null);
    setIsScanning(true);
    try {
      const res = await fetch('/api/v1/scan', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ text: inputText }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? `Scan failed (HTTP ${res.status}).`);
        return;
      }
      setScanResult(data as ScanResponse);
      onGatewayEvent();
    } catch {
      setErrorMsg('Could not reach the DataVeil scan endpoint.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSendGateway = async () => {
    if (!inputText.trim()) {
      setErrorMsg('Enter a message before sending through the gateway.');
      return;
    }
    setErrorMsg(null);
    setIsSending(true);
    try {
      const res = await fetch('/api/v1/chat/completions', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          model: config?.mockMode === false ? 'gpt-4o-mini' : 'dataveil-mock-1',
          messages: [{ role: 'user', content: inputText }],
          dataveil: {
            restore_categories: restoreSelection,
            echo_sanitized: echoSanitized,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? `Gateway request failed (HTTP ${res.status}).`);
        return;
      }

      setGatewayProof({
        response: data as ChatCompletionResponse,
        headers: {
          requestId: res.headers.get('x-dataveil-request-id'),
          maskedCount: res.headers.get('x-dataveil-masked-count'),
          processingTime: res.headers.get('x-dataveil-processing-time'),
          mode: res.headers.get('x-dataveil-mode'),
        },
      });

      if (data?.dataveil?.mock_provider_received) {
        const scanRes = await fetch('/api/v1/scan', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ text: inputText }),
        });
        if (scanRes.ok) {
          setScanResult((await scanRes.json()) as ScanResponse);
        }
      }

      onGatewayEvent();
    } catch {
      setErrorMsg('Could not reach the DataVeil chat completions endpoint.');
    } finally {
      setIsSending(false);
    }
  };

  const handleTextareaKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleScan();
    }
  };

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setErrorMsg('Clipboard permission denied. Select and copy manually.');
    }
  };

  const sanitizedPreview =
    scanResult?.sanitized_text ??
    gatewayProof?.response.dataveil?.mock_provider_received ??
    '';

  const finalAssistantText =
    typeof gatewayProof?.response.choices[0]?.message.content === 'string'
      ? gatewayProof.response.choices[0].message.content
      : '';

  const secretHits = scanResult
    ? scanResult.detections.filter((d) => isSecretCategory(d.category)).length
    : 0;

  const busy = isScanning || isSending;

  return (
    <div className="space-y-9">
      {/* Asymmetric Spatial Hero with Living Optical Sculpture */}
      <section
        onPointerMove={handleHeroPointerMove}
        onPointerLeave={handleHeroPointerLeave}
        className="grid grid-cols-1 items-center gap-8 pt-1 lg:grid-cols-12 lg:gap-6"
      >
        <div className="space-y-5 lg:col-span-7">
          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="font-display text-[40px] font-bold leading-[1.03] tracking-[-0.036em] text-[#0B1528] sm:text-[54px] lg:text-[60px] [text-wrap:balance]"
          >
            Every secret,{' '}
            <span className="hero-prism-text">veiled</span>
            <br />
            before the prompt leaves.
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-xl text-[15.5px] leading-relaxed text-[#4B5E7B]"
          >
            DataVeil intercepts keys, tokens, passwords, and personal data with deterministic
            pattern matching before anything reaches your{' '}
            {config?.mockMode === false ? 'upstream AI provider' : 'local mock gateway'}.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs font-semibold text-[#334B6E]"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Zero AI calls
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-blue-600" />
              Secrets never restored
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-sky-500" />
              CSPRNG placeholder isolation
            </span>
          </motion.div>
        </div>

        {/* Interactive 3D Optical Frosted Veil Medallion */}
        <div
          className="hidden lg:flex lg:col-span-5 items-center justify-center"
          style={{ perspective: 1100 }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            style={{ rotateX: orbRotateX, rotateY: orbRotateY, transformStyle: 'preserve-3d' }}
            className="relative flex h-[280px] w-[280px] items-center justify-center select-none"
          >
            {/* Outer Orbital Ring */}
            <div className="optical-ring optical-ring-spin inset-0 border-dashed border-blue-400/35">
              <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-gradient-to-br from-sky-300 to-blue-600 shadow-[0_0_16px_rgba(37,99,235,0.75)]" />
            </div>

            {/* Middle Counter-Rotating Ring */}
            <div className="optical-ring optical-ring-spin-reverse inset-6 border-blue-300/30">
              <span className="absolute bottom-3 left-4 h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.8)]" />
            </div>

            {/* Glowing Ambient Prism Core */}
            <div className="veil-prism-orb absolute inset-12 rounded-full" />

            {/* Chosen Frosted Veil Mark Framed in Liquid Glass */}
            <div
              className={`relative z-10 flex h-32 w-32 items-center justify-center rounded-[34px] border border-white/95 bg-white/90 p-2 shadow-[0_28px_60px_-16px_rgba(37,99,235,0.42),inset_0_2px_0_rgba(255,255,255,1)] transition-transform duration-500 ${
                busy ? 'scale-105' : ''
              }`}
              style={{ transform: 'translateZ(36px)' }}
            >
              <img
                src={FROSTED_VEIL_LOGO}
                alt="DataVeil optical prism mark"
                referrerPolicy="no-referrer"
                className="h-full w-full rounded-[26px] object-cover"
              />
              {busy && (
                <div className="scan-beam rounded-[34px]" aria-hidden="true" />
              )}
            </div>

            {/* Floating Translucent Glass Node: Shield */}
            <motion.div
              style={{ x: shardShiftX, y: shardShiftY, z: 58 }}
              className="lg-surface absolute -left-2 top-14 flex items-center gap-2 rounded-2xl px-3 py-2 text-[11px] font-semibold text-[#1E3A63]"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-600/10 text-blue-600">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
              <span>Intercept</span>
            </motion.div>

            {/* Floating Translucent Glass Node: Mask */}
            <motion.div
              style={{ x: shardNegX, y: shardNegY, z: 48 }}
              className="lg-surface absolute -right-3 bottom-12 flex items-center gap-2 rounded-2xl px-3 py-2 text-[11px] font-semibold text-[#1E3A63]"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600">
                <Lock className="h-3.5 w-3.5" />
              </span>
              <span>Veil active</span>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* Inline Error */}
      <AnimatePresence>
        {errorMsg && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            role="alert"
            className="flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-medium text-red-700 shadow-sm backdrop-blur-md"
          >
            <ShieldAlert className="h-4 w-4 shrink-0 text-red-500" />
            <span>{errorMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Monumental Unified Optical Privacy Chamber */}
      <motion.section
        ref={chamberRef}
        onPointerMove={handleChamberSpotlight}
        initial={{ opacity: 0, y: 22 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="veil-chamber chamber-spotlight relative overflow-hidden rounded-[30px]"
      >
        {busy && <div className="scan-beam z-20" aria-hidden="true" />}

        {/* Chamber Top Control Rail */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b lg-hairline bg-white/45 px-5 py-3.5 backdrop-blur-md sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            {/* Mode Switcher: Split vs Interactive Veil Lens */}
            <div
              role="tablist"
              aria-label="Workspace view mode"
              className="inline-flex items-center rounded-xl bg-blue-950/[0.05] p-1"
            >
              {(
                [
                  { id: 'split', label: 'Split chamber', icon: Columns2 },
                  { id: 'lens', label: 'Veil lens', icon: Layers },
                ] as const
              ).map((tab) => {
                const active = chamberMode === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setChamberMode(tab.id)}
                    className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active ? 'text-white' : 'text-[#4B5E7B] hover:text-[#0B1528]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="chamberViewMode"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-gradient-to-r from-blue-600 to-sky-500 shadow-[0_6px_14px_-6px_rgba(37,99,235,0.65)]"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-[#6B7E9B]">
              {inputText.length.toLocaleString()} chars
              {scanResult ? ` · ${scanResult.masked_count} masked · ${scanResult.processing_time_ms}ms` : ''}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!sanitizedPreview}
              onClick={() => copyText(sanitizedPreview, 'sanitized')}
              className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
            >
              {copiedKey === 'sanitized' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-blue-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy veiled
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        {/* Chamber Body */}
        <div className="relative z-10">
          <AnimatePresence mode="wait">
            {chamberMode === 'split' ? (
              <motion.div
                key="mode-split"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="relative grid grid-cols-1 lg:grid-cols-2"
              >
                {/* Left Raw Input Pane */}
                <div className="flex flex-col">
                  <div className="flex items-center justify-between px-6 pt-4 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5E7391]">
                      Raw input
                    </span>
                    <span className="font-mono text-[10px] text-[#8396B2]">⌘/Ctrl + Enter to scan</span>
                  </div>
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={handleTextareaKeyDown}
                    spellCheck={false}
                    placeholder="Paste text containing emails, phone numbers, API keys, tokens, or passwords to veil locally..."
                    className="min-h-[320px] w-full flex-1 resize-y bg-transparent px-6 pb-6 pt-1 font-mono text-[13px] leading-6 text-[#0B1528] placeholder:text-[#8DA0BC] focus:outline-none"
                  />
                </div>

                {/* Vertical Luminous Veil Aperture Divider */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none hidden lg:block absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-gradient-to-b from-transparent via-blue-400/55 to-transparent"
                >
                  <div
                    className={`absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl border border-white/95 bg-white/90 text-blue-600 shadow-[0_10px_28px_-8px_rgba(37,99,235,0.45)] backdrop-blur-md transition-all duration-300 ${
                      busy ? 'scale-110 ring-4 ring-sky-400/30' : ''
                    }`}
                  >
                    <ArrowRight className={`h-4 w-4 transition-transform ${busy ? 'translate-x-0.5' : ''}`} />
                  </div>
                </div>

                {/* Right Sanitized Output Pane */}
                <div className="flex flex-col border-t lg:border-t-0 lg:border-l border-blue-200/40 bg-gradient-to-br from-blue-50/35 via-white/35 to-sky-50/45">
                  <div className="flex items-center justify-between px-6 pt-4 pb-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-blue-700">
                      Veiled output
                    </span>
                    {sanitizedPreview && (
                      <button
                        type="button"
                        onClick={() => setChamberMode('lens')}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 transition-colors"
                      >
                        <ArrowLeftRight className="h-3 w-3" />
                        Open Veil lens
                      </button>
                    )}
                  </div>

                  <div className="min-h-[320px] flex-1 overflow-auto px-6 pb-6 pt-1">
                    {sanitizedPreview ? (
                      <motion.div
                        key={sanitizedPreview.slice(0, 24) + String(scanResult?.request_id ?? '')}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      >
                        <HighlightedText text={sanitizedPreview} />
                      </motion.div>
                    ) : (
                      /* Sculptural Refractive Empty Veil Field */
                      <div className="relative flex h-full min-h-[280px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/80 bg-white/35 p-6 text-center">
                        <div className="veil-sheen-strip absolute inset-0 rounded-2xl pointer-events-none" aria-hidden="true" />

                        <div className="relative mb-5 flex w-full max-w-[240px] flex-col items-center gap-2.5">
                          <div className="veil-empty-plate veil-scan-bar flex h-9 w-full items-center gap-2.5 rounded-xl px-3">
                            <span className="h-2.5 w-2.5 rounded-full bg-blue-500/50" />
                            <span className="h-2 flex-1 rounded-full bg-gradient-to-r from-blue-300/70 via-sky-200/60 to-transparent" />
                          </div>
                          <div
                            className="veil-empty-plate veil-scan-bar flex h-9 w-[88%] items-center gap-2.5 rounded-xl px-3"
                            style={{ animationDelay: '0.6s' }}
                          >
                            <span className="h-2.5 w-2.5 rounded-full bg-sky-500/50" />
                            <span className="h-2 flex-1 rounded-full bg-gradient-to-r from-sky-300/70 via-indigo-200/60 to-transparent" />
                          </div>
                          <div
                            className="veil-empty-plate veil-scan-bar flex h-9 w-[74%] items-center gap-2.5 rounded-xl px-3"
                            style={{ animationDelay: '1.2s' }}
                          >
                            <span className="h-2.5 w-2.5 rounded-full bg-indigo-400/55" />
                            <span className="h-2 flex-1 rounded-full bg-gradient-to-r from-indigo-300/65 via-blue-200/50 to-transparent" />
                          </div>
                        </div>

                        <p className="font-display text-sm font-semibold text-[#162C50]">
                          Optical veil standing by
                        </p>
                        <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#647A99]">
                          Run a scan to replace detected secrets and personal data with safe placeholders.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            ) : (
              /* Signature Interactive Split-Glass Veil Curtain Comparison */
              <motion.div
                key="mode-lens"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="p-5 sm:p-6"
              >
                {!sanitizedPreview ? (
                  <div className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-white/85 bg-white/45 p-8 text-center">
                    <div className="lg-well mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-blue-600">
                      <Layers className="h-6 w-6" />
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0B1528]">
                      Drag the Veil across real text
                    </h3>
                    <p className="mt-1.5 max-w-sm text-sm text-[#526480]">
                      Enter text in Split chamber and click Scan first, then return here to wipe the frosted privacy curtain across raw and masked text.
                    </p>
                    <button
                      type="button"
                      onClick={() => setChamberMode('split')}
                      className="btn-primary-saas mt-5 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold"
                    >
                      <Columns2 className="h-4 w-4" />
                      Back to editor
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.12em]">
                      <span className="text-[#5E7391]">Raw input (left)</span>
                      <span className="font-mono font-semibold tracking-normal text-[#647A99]">
                        Drag blade · {Math.round(veilPos)}%
                      </span>
                      <span className="text-blue-700">Veiled output (right)</span>
                    </div>

                    <div
                      ref={lensStageRef}
                      onPointerDown={(e) => {
                        setIsDraggingVeil(true);
                        updateVeilFromClientX(e.clientX);
                      }}
                      className="relative min-h-[340px] cursor-ew-resize select-none overflow-hidden rounded-2xl border border-white/95 bg-white/80 shadow-[inset_0_1px_10px_rgba(30,64,175,0.08)]"
                    >
                      {/* Base Layer: Veiled / Sanitized Output */}
                      <div className="min-h-[340px] w-full bg-gradient-to-br from-blue-50/75 via-white/90 to-sky-50/80 p-6 sm:p-8">
                        <HighlightedText text={sanitizedPreview} />
                      </div>

                      {/* Clipped Top Layer: Raw Input */}
                      <div
                        className="pointer-events-none absolute inset-0 overflow-hidden bg-white/95 p-6 sm:p-8 backdrop-blur-sm"
                        style={{ clipPath: `inset(0 ${100 - veilPos}% 0 0)` }}
                      >
                        <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-6 text-[#0B1528]">
                          {inputText}
                        </pre>
                      </div>

                      {/* Glowing Crystal Veil Shutter Blade */}
                      <div
                        className="pointer-events-none absolute inset-y-0 z-20 w-[3px] -translate-x-1/2 veil-blade"
                        style={{ left: `${veilPos}%` }}
                      >
                        <button
                          type="button"
                          role="slider"
                          aria-label="Veil comparison slider"
                          aria-valuemin={4}
                          aria-valuemax={96}
                          aria-valuenow={Math.round(veilPos)}
                          onKeyDown={handleSliderKeyDown}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setIsDraggingVeil(true);
                          }}
                          className="pointer-events-auto absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white bg-white/95 text-blue-600 shadow-[0_10px_30px_-6px_rgba(37,99,235,0.55),0_0_0_4px_rgba(56,189,248,0.22)] transition-transform hover:scale-105 active:scale-95"
                        >
                          <ArrowLeftRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Dock Inside Chamber: Legend + Floating Action Controls */}
        <div className="relative z-10 flex flex-col gap-4 border-t lg-hairline bg-white/55 px-5 py-4 backdrop-blur-md lg:flex-row lg:items-center lg:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold text-[#526480]">Auto-restore:</span>
            {RESTORABLE_OPTIONS.map((opt) => {
              const active = restoreSelection.includes(opt.id);
              return (
                <motion.button
                  key={opt.id}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  aria-pressed={active}
                  onClick={() => toggleRestoreCategory(opt.id)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                    active
                      ? 'border-blue-500/50 bg-blue-600 text-white shadow-[0_6px_14px_-6px_rgba(37,99,235,0.65)]'
                      : 'border-white/90 bg-white/70 text-[#4B5E7B] hover:bg-white hover:text-[#0B1528]'
                  }`}
                >
                  {opt.label}
                </motion.button>
              );
            })}

            <button
              type="button"
              role="switch"
              aria-checked={echoSanitized}
              onClick={() => setEchoSanitized((v) => !v)}
              className="ml-1 inline-flex items-center gap-2 rounded-xl px-2 py-1 text-xs font-medium text-[#526480] hover:text-[#0B1528] transition-colors"
            >
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  echoSanitized ? 'bg-blue-600' : 'bg-slate-300/80'
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                  className={`h-3.5 w-3.5 rounded-full bg-white shadow-sm ${
                    echoSanitized ? 'ml-[19px]' : 'ml-[3px]'
                  }`}
                />
              </span>
              Echo input
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleSendGateway}
              disabled={busy}
              className="btn-secondary-saas inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-55"
            >
              <Play className="h-3.5 w-3.5 text-blue-600" />
              {isSending
                ? 'Forwarding...'
                : config?.mockMode === false
                  ? 'Send via Gateway'
                  : 'Send via Mock Gateway'}
            </button>

            <button
              type="button"
              onClick={handleScan}
              disabled={busy}
              className="btn-primary-saas inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5 text-xs font-semibold disabled:opacity-55"
            >
              <ScanSearch className="h-4 w-4" />
              {isScanning ? 'Veiling...' : 'Scan & veil'}
            </button>
          </div>
        </div>
      </motion.section>

      {/* Subtle Color Key Beneath Chamber */}
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] font-semibold text-[#5E7391]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-amber-500/80" />
          Secret (blocked from restore)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-blue-500/80" />
          Personal info
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-indigo-500/80" />
          Custom rule
        </span>
      </div>

      {/* Bento Detection Summary (only visible after a real scan) */}
      <AnimatePresence>
        {scanResult && (
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="lg-surface rounded-2xl p-5">
                <p className="text-xs font-semibold text-[#5E7391]">Total masked</p>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[#0B1528]">
                  {scanResult.masked_count}
                </p>
              </div>
              <div className="lg-surface rounded-2xl p-5">
                <p className="text-xs font-semibold text-[#5E7391]">Unique placeholders</p>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums text-blue-700">
                  {scanResult.unique_count}
                </p>
              </div>
              <div className="lg-surface rounded-2xl p-5">
                <p className="text-xs font-semibold text-[#5E7391]">High-severity secrets</p>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums text-amber-600">
                  {secretHits}
                </p>
              </div>
            </div>

            <div className="lg-surface overflow-hidden rounded-3xl">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b lg-hairline px-6 py-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0B1528]">
                    Detection ledger
                  </h2>
                  <p className="text-xs text-[#526480]">
                    Original sensitive values are never included in API responses or metadata.
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-[#526480]">
                  {scanResult.request_id} · {scanResult.processing_time_ms}ms
                </span>
              </div>

              {scanResult.detections.length === 0 ? (
                <div className="px-6 py-6 text-sm text-[#526480]">
                  No sensitive patterns detected. Input text was left unchanged.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b lg-hairline text-xs font-semibold text-[#526480]">
                        <th className="px-6 py-3">Category</th>
                        <th className="px-6 py-3">Rule</th>
                        <th className="px-6 py-3">Placeholder</th>
                        <th className="px-6 py-3">Restore policy</th>
                        <th className="px-6 py-3 text-right">Count</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-200/35">
                      {scanResult.detections.map((item) => {
                        const meta = CATEGORY_MAP[item.category];
                        const secret = isSecretCategory(item.category);
                        return (
                          <tr key={item.placeholder} className="hover:bg-white/45 transition-colors">
                            <td className="px-6 py-3.5 font-semibold text-[#0B1528]">
                              {meta?.label ?? item.category}
                            </td>
                            <td className="px-6 py-3.5 text-[#526480]">{item.rule_name ?? item.category}</td>
                            <td className="px-6 py-3.5 font-mono text-xs text-[#1E3A63]">
                              {item.placeholder}
                            </td>
                            <td className="px-6 py-3.5 text-xs font-semibold">
                              {secret ? (
                                <span className="text-amber-700">Blocked (secret)</span>
                              ) : restoreSelection.includes(item.category) ? (
                                <span className="text-blue-700">Opted in</span>
                              ) : (
                                <span className="text-[#7E90AC]">Disabled</span>
                              )}
                            </td>
                            <td className="px-6 py-3.5 text-right font-mono font-semibold tabular-nums text-[#0B1528]">
                              {item.occurrences ?? 1}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Animated 3-Stage Luminous Data Conduit */}
      <AnimatePresence>
        {gatewayProof && (
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
              <div>
                <h2 className="font-display text-xl font-bold text-[#0B1528]">
                  Live gateway conduit
                </h2>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#526480]">
                  ID: {gatewayProof.headers.requestId ?? 'n/a'} · Masked: {gatewayProof.headers.maskedCount ?? '0'} · Latency: {gatewayProof.headers.processingTime ?? 'n/a'} · Mode: {gatewayProof.headers.mode ?? gatewayProof.response.dataveil?.mode}
                </p>
              </div>
              <span className="text-xs font-semibold text-[#526480] tabular-nums">
                Restored {gatewayProof.response.dataveil?.restored_count ?? 0} · Kept masked {gatewayProof.response.dataveil?.skipped_restoration_count ?? 0}
              </span>
            </div>

            {/* Animated SVG Flow Line on Desktop */}
            <div className="hidden lg:block px-12" aria-hidden="true">
              <svg viewBox="0 0 1000 22" className="h-5 w-full overflow-visible">
                <line
                  x1="0"
                  y1="11"
                  x2="1000"
                  y2="11"
                  stroke="rgba(59,130,246,0.18)"
                  strokeWidth="2"
                />
                <line
                  x1="0"
                  y1="11"
                  x2="1000"
                  y2="11"
                  stroke="url(#conduitGrad)"
                  strokeWidth="2.5"
                  className="conduit-dash"
                />
                <defs>
                  <linearGradient id="conduitGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#3B82F6" />
                    <stop offset="50%" stopColor="#0EA5E9" />
                    <stop offset="100%" stopColor="#4F46E5" />
                  </linearGradient>
                </defs>
                <circle cx="0" cy="11" r="5" fill="#2563EB" />
                <circle cx="500" cy="11" r="5" fill="#0EA5E9" />
                <circle cx="1000" cy="11" r="5" fill="#4F46E5" />
              </svg>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 items-stretch">
              <div className="lg-surface flex flex-col overflow-hidden rounded-3xl">
                <div className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
                  <h3 className="text-xs font-semibold text-[#0B1528]">
                    01 · Received by {gatewayProof.response.dataveil?.mode === 'mock' ? 'Mock Provider' : 'Provider'}
                  </h3>
                  <ArrowRight className="h-3.5 w-3.5 text-blue-500" />
                </div>
                <div className="flex-1 overflow-auto p-5">
                  {gatewayProof.response.dataveil?.mock_provider_received ? (
                    <HighlightedText text={gatewayProof.response.dataveil.mock_provider_received} />
                  ) : (
                    <p className="text-xs text-[#7E90AC]">Upstream mode omits echoing payloads.</p>
                  )}
                </div>
              </div>

              <div className="lg-surface flex flex-col overflow-hidden rounded-3xl">
                <div className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
                  <h3 className="text-xs font-semibold text-[#0B1528]">
                    02 · Provider response
                  </h3>
                  <ArrowRight className="h-3.5 w-3.5 text-sky-500" />
                </div>
                <div className="flex-1 overflow-auto p-5">
                  {gatewayProof.response.dataveil?.mock_provider_response_raw ? (
                    <HighlightedText text={gatewayProof.response.dataveil.mock_provider_response_raw} />
                  ) : (
                    <p className="text-xs text-[#7E90AC]">Raw upstream replies are omitted from metadata.</p>
                  )}
                </div>
              </div>

              <div className="lg-surface-elevated flex flex-col overflow-hidden rounded-3xl ring-1 ring-blue-500/35">
                <div className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
                  <h3 className="text-xs font-semibold text-blue-700">
                    03 · Returned to your app
                  </h3>
                  <button
                    type="button"
                    onClick={() => copyText(finalAssistantText, 'final')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#526480] hover:text-[#0B1528]"
                  >
                    {copiedKey === 'final' ? (
                      <Check className="h-3 w-3 text-blue-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedKey === 'final' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex-1 overflow-auto p-5">
                  <HighlightedText text={finalAssistantText} />
                </div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
