import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Activity,
  BellRing,
  Code2,
  Fingerprint,
  Gauge,
  Home,
  KeyRound,
  LayoutDashboard,
  Menu,
  Shield,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react';
import { AccountPortal } from './components/account/AccountPortal.tsx';
import { AuthView } from './components/account/AuthView.tsx';
import { ActivityView } from './components/ActivityView.tsx';
import { AlertsView } from './components/AlertsView.tsx';
import { ApiDocsView } from './components/ApiDocsView.tsx';
import { ExportReportModal } from './components/ExportReportModal.tsx';
import { LandingView } from './components/LandingView.tsx';
import { ComingSoonView } from './components/ComingSoonView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PlaygroundView } from './components/PlaygroundView.tsx';
import { RulesView } from './components/RulesView.tsx';
import type {
  ActivityEvent,
  CategoryMeta,
  DetectionCategory,
  DetectionPolicyConfig,
  GatewayStats,
  PublicGatewayConfig,
} from './lib/precloak/types.ts';
import type { PublicWebhookConfig, WebhookDeliveryRecord } from './lib/precloak/webhooks.ts';
import { useAccount } from './lib/account/useAccount.ts';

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

const FROSTED_VEIL_LOGO = '/favicon.png';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Shield; soon?: boolean }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'personal', label: 'Personal', icon: Fingerprint, soon: true },
  { id: 'dashboard', label: 'Dashboard', icon: Gauge },
  { id: 'playground', label: 'Playground', icon: Terminal },
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'rules', label: 'Rules', icon: SlidersHorizontal },
  { id: 'alerts', label: 'Alerts', icon: BellRing },
  { id: 'api', label: 'API', icon: Code2 },
  { id: 'activity', label: 'Activity', icon: Activity },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const account = useAccount();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [config, setConfig] = useState<PublicGatewayConfig | null>(null);
  const [stats, setStats] = useState<GatewayStats | null>(null);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [catalog, setCatalog] = useState<CategoryMeta[]>([]);
  const [policy, setPolicy] = useState<DetectionPolicyConfig | null>(null);
  const [webhooks, setWebhooks] = useState<PublicWebhookConfig[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRecord[]>([]);
  const [highSeverityCats, setHighSeverityCats] = useState<DetectionCategory[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);

  // Held strictly in React memory — never persisted to localStorage
  const [sessionApiKey, setSessionApiKey] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [cfgRes, statsRes, actRes, rulesRes, whRes] = await Promise.all([
        fetch('/api/config/public'),
        fetch('/api/stats'),
        fetch('/api/activity'),
        fetch('/api/rules'),
        fetch('/api/webhooks'),
      ]);
      if (cfgRes.ok) setConfig((await cfgRes.json()) as PublicGatewayConfig);
      if (statsRes.ok) setStats((await statsRes.json()) as GatewayStats);
      if (actRes.ok) {
        const data = (await actRes.json()) as { events: ActivityEvent[] };
        setEvents(data.events);
      }
      if (rulesRes.ok) {
        const data = (await rulesRes.json()) as {
          catalog: CategoryMeta[];
          policy: DetectionPolicyConfig;
        };
        setCatalog(data.catalog);
        setPolicy(data.policy);
      }
      if (whRes.ok) {
        const data = (await whRes.json()) as {
          webhooks: PublicWebhookConfig[];
          deliveries: WebhookDeliveryRecord[];
          highSeverityCategories: DetectionCategory[];
        };
        setWebhooks(data.webhooks);
        setDeliveries(data.deliveries);
        setHighSeverityCats(data.highSeverityCategories);
      }
    } catch {
      // Errors surface on user interaction
    }
  }, []);

  const refreshTelemetry = useCallback(async () => {
    try {
      const [statsRes, actRes, whRes] = await Promise.all([
        fetch('/api/stats'),
        fetch('/api/activity'),
        fetch('/api/webhooks/deliveries'),
      ]);
      if (statsRes.ok) setStats((await statsRes.json()) as GatewayStats);
      if (actRes.ok) {
        const data = (await actRes.json()) as { events: ActivityEvent[] };
        setEvents(data.events);
      }
      if (whRes.ok) {
        const data = (await whRes.json()) as { deliveries: WebhookDeliveryRecord[] };
        setDeliveries(data.deliveries);
      }
    } catch {
      // Silent refresh
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Tabs that require a signed-in account. The landing CTAs for the developer
  // pack and API setup both route to 'api', so a visitor hits signup first.
  const ACCOUNT_TABS: NavTab[] = ['dashboard', 'api'];

  const selectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const signedIn = Boolean(account.account);
  const needsAuth = ACCOUNT_TABS.includes(activeTab) && !signedIn;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative isolate min-h-screen text-[#0A1120]">
        {/* Animated Aurora Mesh & Full-Screen Cool Blue Wind Backdrop */}
        <div className="aurora-stage" aria-hidden="true">
          <div className="aurora-grid" />
          <div className="aurora-blob aurora-blob-1" />
          <div className="aurora-blob aurora-blob-2" />
          <div className="aurora-blob aurora-blob-3" />

          {/* Sweeping Full-Screen Blue Wind Ribbons */}
          <svg
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="page-wind-stream-a absolute -left-[25%] top-0 h-full w-[150%]"
          >
            <defs>
              <linearGradient id="pageWindGrad1" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(56,189,248,0)" />
                <stop offset="30%" stopColor="rgba(56,189,248,0.58)" />
                <stop offset="62%" stopColor="rgba(37,99,235,0.46)" />
                <stop offset="100%" stopColor="rgba(56,189,248,0)" />
              </linearGradient>
              <linearGradient id="pageWindGrad2" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(37,99,235,0)" />
                <stop offset="42%" stopColor="rgba(14,165,233,0.52)" />
                <stop offset="78%" stopColor="rgba(99,102,241,0.32)" />
                <stop offset="100%" stopColor="rgba(56,189,248,0)" />
              </linearGradient>
            </defs>
            <path
              d="M-120,170 C240,80 540,260 920,145 C1260,40 1480,220 1760,120"
              fill="none"
              stroke="url(#pageWindGrad1)"
              strokeWidth="26"
              strokeLinecap="round"
              style={{ filter: 'blur(8px)' }}
            />
            <path
              d="M-100,450 C260,340 620,560 1000,415 C1320,295 1520,470 1760,380"
              fill="none"
              stroke="url(#pageWindGrad2)"
              strokeWidth="36"
              strokeLinecap="round"
              style={{ filter: 'blur(12px)' }}
            />
            <path
              d="M-120,220 C220,150 560,295 940,195 C1280,105 1480,250 1760,170"
              fill="none"
              stroke="rgba(14,165,233,0.42)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </svg>

          <svg
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="page-wind-stream-b absolute -left-[30%] top-0 h-full w-[160%]"
            style={{ animationDelay: '-6s' }}
          >
            <path
              d="M-120,310 C220,410 580,210 960,320 C1300,420 1500,240 1760,340"
              fill="none"
              stroke="url(#pageWindGrad2)"
              strokeWidth="20"
              strokeLinecap="round"
              style={{ filter: 'blur(6px)' }}
            />
            <path
              d="M-100,690 C280,580 640,780 1020,660 C1340,560 1540,720 1760,640"
              fill="none"
              stroke="url(#pageWindGrad1)"
              strokeWidth="30"
              strokeLinecap="round"
              style={{ filter: 'blur(10px)' }}
            />
            <path
              d="M-80,620 C260,550 610,690 980,595 C1300,515 1510,640 1760,580"
              fill="none"
              stroke="rgba(37,99,235,0.34)"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          </svg>

          <svg
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="page-wind-stream-c absolute -left-[22%] top-0 h-full w-[148%]"
            style={{ animationDelay: '-11s' }}
          >
            <path
              d="M-100,820 C300,740 660,860 1040,775 C1360,705 1540,835 1760,765"
              fill="none"
              stroke="rgba(14,165,233,0.38)"
              strokeWidth="18"
              strokeLinecap="round"
              style={{ filter: 'blur(6px)' }}
            />
            <path
              d="M-80,120 C280,210 640,40 1020,130 C1320,200 1520,75 1760,145"
              fill="none"
              stroke="rgba(56,189,248,0.4)"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>

          {/* Soft Drifting Blue Air Wisps */}
          <div className="page-wind-wisp absolute top-[20%] left-0 h-32 w-[480px] rounded-full bg-gradient-to-r from-transparent via-sky-400/32 to-transparent blur-2xl" />
          <div
            className="page-wind-wisp absolute top-[55%] left-0 h-40 w-[560px] rounded-full bg-gradient-to-r from-transparent via-blue-500/26 to-transparent blur-3xl"
            style={{ animationDelay: '-7s' }}
          />
          <div
            className="page-wind-wisp absolute top-[80%] left-0 h-28 w-[420px] rounded-full bg-gradient-to-r from-transparent via-cyan-400/30 to-transparent blur-2xl"
            style={{ animationDelay: '-4s' }}
          />
        </div>

        {/* Clean Transparent Top Bar Floating Over Full-Page Blue Wind */}
        <header className="relative z-40">
          <div className="relative z-10 mx-auto flex h-20 max-w-[1200px] items-center justify-between gap-6 px-5 sm:h-[88px] sm:px-8">
            {/* Big Animated Brand Logo & Wordmark */}
            <button
              type="button"
              onClick={() => selectTab('home')}
              className="group flex items-center gap-3.5 whitespace-nowrap shrink-0"
            >
              <span className="relative flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className="header-logo-glow absolute -inset-1.5 rounded-[20px] bg-gradient-to-br from-sky-400/50 via-blue-500/40 to-indigo-400/35 blur-md"
                />
                <motion.img
                  src={FROSTED_VEIL_LOGO}
                  alt="Precloak logo"
                  referrerPolicy="no-referrer"
                  whileHover={{ rotate: 8, scale: 1.1 }}
                  whileTap={{ scale: 0.94 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 20 }}
                  className="header-logo-float relative z-10 h-12 w-12 object-contain drop-shadow-[0_10px_20px_rgba(37,99,235,0.4)] sm:h-[54px] sm:w-[54px]"
                />
              </span>
              <span className="font-display bg-gradient-to-r from-[#0A1120] via-[#1E3A8A] to-[#0284C7] bg-clip-text text-[25px] font-bold tracking-[-0.045em] text-transparent sm:text-[30px]">
                Precloak
              </span>
            </button>

            {/* Clean Text Navigation with Sliding Underline */}
            <nav
              aria-label="Primary navigation"
              className="hidden xl:flex h-full items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`relative flex h-full items-center whitespace-nowrap shrink-0 px-2.5 text-[13px] font-medium transition-colors ${
                      active ? 'text-[#0A1120]' : 'text-[#526077] hover:text-[#0A1120]'
                    }`}
                  >
                    <span className="flex items-center gap-1">
                      {item.label}
                      {item.soon ? (
                        <span className="rounded-[5px] bg-blue-500/12 px-1 py-[1px] text-[8.5px] font-bold uppercase tracking-[0.06em] text-blue-700/80">
                          soon
                        </span>
                      ) : null}
                    </span>
                    {active && (
                      <motion.span
                        layoutId="activeNavUnderline"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-full bg-gradient-to-r from-blue-600 to-sky-500"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {signedIn ? (
                <button
                  type="button"
                  onClick={() => selectTab('dashboard')}
                  className="btn-secondary-saas inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold"
                  title="Open your dashboard"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-sky-500 text-[10px] font-bold text-white">
                    {(account.account?.name ?? 'A').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-[110px] truncate sm:inline">{account.account?.name}</span>
                  <span className="hidden rounded-md bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-blue-700 md:inline">
                    {(account.account?.credits ?? 0).toLocaleString('en-US')}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => selectTab('dashboard')}
                  className="btn-primary-saas inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Get API key</span>
                </button>
              )}

              {config?.authRequired && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setKeyOpen((v) => !v)}
                    className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                    <span className="hidden sm:inline">Session key</span>
                  </button>
                  <AnimatePresence>
                    {keyOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.96 }}
                        transition={{ duration: 0.18 }}
                        className="lg-surface-elevated absolute right-0 top-11 z-50 w-72 rounded-2xl p-4 space-y-2"
                      >
                        <p className="text-xs font-semibold text-[#0B1528]">Gateway session key</p>
                        <p className="text-[11px] text-[#526480]">
                          Held in memory only. Sent as Bearer header on scan and proxy requests.
                        </p>
                        <input
                          type="password"
                          value={sessionApiKey}
                          onChange={(e) => setSessionApiKey(e.target.value)}
                          placeholder="PRECLOAK_API_KEY"
                          className="saas-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              <button
                type="button"
                aria-label="Open menu"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="btn-secondary-saas inline-flex h-9 w-9 items-center justify-center rounded-xl xl:hidden"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Nav Drawer */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.nav
                initial={{ opacity: 0, y: -10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="lg-surface-elevated mx-auto mt-2 grid max-w-[1260px] grid-cols-2 gap-1.5 rounded-2xl p-2 sm:grid-cols-3 xl:hidden"
              >
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-gradient-to-r from-blue-600 to-sky-500 text-white'
                          : 'text-[#3A5173] hover:bg-white/80'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                      {item.soon ? (
                        <span
                          className={`ml-auto rounded-[5px] px-1 py-[1px] text-[8.5px] font-bold uppercase tracking-[0.06em] ${
                            active ? 'bg-white/20 text-white' : 'bg-blue-500/12 text-blue-700/80'
                          }`}
                        >
                          soon
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </motion.nav>
            )}
          </AnimatePresence>
        </header>

        {/* Main Viewport */}
        <main className="relative z-10 mx-auto w-full max-w-[1200px] px-5 pb-16 pt-10 sm:px-8 sm:pt-12">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'home' && <LandingView onNavigate={selectTab} />}
              {activeTab === 'personal' && (
                <ComingSoonView onNavigate={(tab) => selectTab(tab)} />
              )}
              {activeTab === 'playground' && (
                <PlaygroundView
                  config={config}
                  apiKey={sessionApiKey}
                  onGatewayEvent={refreshTelemetry}
                />
              )}
              {activeTab === 'overview' && (
                <OverviewView
                  stats={stats}
                  events={events}
                  config={config}
                  onNavigate={selectTab}
                  onOpenExport={() => setExportOpen(true)}
                />
              )}
              {activeTab === 'rules' && (
                <RulesView catalog={catalog} policy={policy} onRefresh={loadAll} />
              )}
              {activeTab === 'alerts' && (
                <AlertsView
                  webhooks={webhooks}
                  deliveries={deliveries}
                  highSeverityCategories={highSeverityCats}
                  onRefresh={loadAll}
                />
              )}
              {needsAuth && (
                <AuthView
                  account={account}
                  intent={
                    activeTab === 'dashboard'
                      ? 'Create your account to open the developer dashboard'
                      : 'Create your account to get an API key and API setup'
                  }
                  onSignedIn={() => {
                    // Stay where they were headed: the dashboard gate opens the
                    // dashboard, the API gate opens the docs (which include key
                    // creation). No surprise redirects.
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              )}

              {activeTab === 'dashboard' && signedIn && (
                <AccountPortal
                  account={account}
                  onSignOut={() => {
                    void account.logout();
                    selectTab('home');
                  }}
                  onOpenDocs={() => selectTab('api')}
                />
              )}

              {activeTab === 'api' && signedIn && (
                <ApiDocsView
                  config={config}
                  sessionApiKey={sessionApiKey}
                  onKeyCreated={(secret) => setSessionApiKey(secret)}
                />
              )}
              {activeTab === 'activity' && (
                <ActivityView
                  events={events}
                  onRefresh={refreshTelemetry}
                  onOpenExport={() => setExportOpen(true)}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <ExportReportModal
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          events={events}
          stats={stats}
        />
      </div>
    </MotionConfig>
  );
}
