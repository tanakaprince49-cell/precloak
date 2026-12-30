/**
 * Precloak Personal — type surface.
 *
 * Personal is a strictly client-side product: detection, masking, storage, and
 * restoration all run inside the browser tab. Nothing in this module performs
 * a network call, and no Personal type carries a value to a server.
 */

import type { DetectionCategory, PhoneRegion, SecretCategory } from '../precloak/types.ts';

/** How detected values are replaced inside the text you send to an AI. */
export type MaskStyle = 'token' | 'surrogate' | 'redact';

/** Where (if anywhere) your protected values are written on this device. */
export type VaultMode = 'session' | 'device';

/** Rules you control in Personal > Rules. */
export interface PersonalRules {
  enabledCategories: Record<DetectionCategory, boolean>;
  phoneRegion: PhoneRegion;
  /** Names that should always be masked (people you mention often). */
  names: string[];
  /** Identifiers such as employee or account numbers you use. */
  identifiers: string[];
  /** Literal phrases you always want masked (employer, project codenames). */
  customTerms: string[];
  /** Emergency blocklist: if any of these appear, copying is refused. */
  blocklist: string[];
}

export interface PersonalSettings {
  style: MaskStyle;
  rules: PersonalRules;
  /** Non-secret categories you allow yourself to restore locally. */
  restoreCategories: DetectionCategory[];
  vaultMode: VaultMode;
}

/** One protected value together with the stand-in that replaced it. */
export interface VaultEntry {
  placeholder: string;
  value: string;
  category: DetectionCategory;
  ruleName: string;
}

/** Public-safe detection summary (never contains the value itself). */
export interface PersonalMatch {
  placeholder: string;
  category: DetectionCategory;
  ruleName: string;
  occurrences: number;
}

export interface BlockHit {
  term: string;
  count: number;
}

export interface ShieldResult {
  maskedText: string;
  entries: VaultEntry[];
  matches: PersonalMatch[];
  /** Total replacements performed (repeats counted). */
  total: number;
  /** Distinct protected values. */
  unique: number;
  counts: {
    secrets: number;
    personal: number;
    custom: number;
  };
  blocked: BlockHit[];
  elapsedMs: number;
}

export interface RestoreResult {
  restoredText: string;
  restored: number;
  skipped: number;
  restoredCategories: DetectionCategory[];
  /** Placeholder-like strings that were not part of this vault session. */
  unknown: number;
}

/** A saved masking session. Masked text is safe; entries are the secret sauce. */
export interface PersonalSession {
  id: string;
  title: string;
  createdAt: string;
  style: MaskStyle;
  maskedText: string;
  entries: VaultEntry[];
  total: number;
  counts: {
    secrets: number;
    personal: number;
    custom: number;
  };
}

/** Categories that may ever be restored. Secrets are structurally excluded. */
export const RESTORABLE_CATEGORIES: DetectionCategory[] = [
  'email',
  'phone',
  'person_name',
  'personal_id',
  'custom',
];

/** Every secret category, always blocked from restoration. */
export const SECRET_CATEGORY_LIST: SecretCategory[] = [
  'api_key',
  'github_token',
  'aws_access_key',
  'stripe_key',
  'slack_token',
  'private_key',
  'password',
  'bearer_token',
];
