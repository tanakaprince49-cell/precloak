/**
 * Customer accounts for Precloak for Developers.
 *
 * A visitor who wants the developer pack or API setup creates an account, gets a
 * starter credit balance, and lands on a dashboard showing credits left, usage
 * over time, their keys and their request log.
 *
 * Security invariants:
 * - Passwords are stored as scrypt digests with a per-account salt; the raw
 *   password never touches disk or a log line.
 * - Session tokens are 32 CSPRNG bytes, held server-side, and expire.
 * - Nothing sensitive is ever recorded in usage data: only counts, categories,
 *   timings and key prefixes.
 */

export interface AccountSettings {
  /** Warn on the dashboard when credits fall below this percentage. */
  lowCreditAlertPct: number;
  /** Human label for the workspace, shown in the portal header. */
  workspace: string;
}

export interface Account {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  passwordHash: string;
  salt: string;
  plan: 'trial' | 'team';
  credits: number;
  creditsGranted: number;
  creditsUsed: number;
  settings: AccountSettings;
}

/** Dashboard-safe projection. Never includes credentials. */
export interface PublicAccount {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  plan: 'trial' | 'team';
  credits: number;
  creditsGranted: number;
  creditsUsed: number;
  settings: AccountSettings;
}

export interface UsageBucket {
  /** ISO date, UTC. */
  date: string;
  credits: number;
  requests: number;
  masked: number;
}

export interface AccountLogEntry {
  id: string;
  ts: string;
  endpoint: 'scan' | 'chat' | 'stream';
  masked: number;
  credits: number;
  categories: string[];
  status: number;
  keyPrefix: string;
}

export interface CreditPack {
  id: string;
  label: string;
  credits: number;
  priceUsd: number;
}

export const CREDIT_PACKS: CreditPack[] = [
  { id: 'starter', label: 'Starter', credits: 25_000, priceUsd: 19 },
  { id: 'growth', label: 'Growth', credits: 150_000, priceUsd: 99 },
  { id: 'scale', label: 'Scale', credits: 1_000_000, priceUsd: 499 },
];

export const STARTER_CREDITS = 2_500;
/** One credit per masked value, with a floor of one credit per request. */
export const MIN_CREDITS_PER_REQUEST = 1;
