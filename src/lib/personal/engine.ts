/**
 * Precloak Personal masking engine.
 *
 * Reuses the deterministic detector from the Precloak developer gateway
 * (same rules, same overlap resolution, same "no AI inference" property) and
 * layers on the three things a consumer product needs:
 *
 *  1. Three masking styles — token, surrogate, redact.
 *  2. Your own terms — literal phrases you always want hidden.
 *  3. Emergency blocking — a blocklist that hard-stops the copy step.
 *
 * Everything here is pure and synchronous. No fetch, no server, no storage.
 */

import { detectSensitiveData } from '../precloak/detector.ts';
import {
  CATEGORY_MAP,
  createDefaultPolicyConfig,
  escapeRegExp,
  isSecretCategory,
} from '../precloak/patterns.ts';
import type { DetectionCategory, DetectionPolicyConfig } from '../precloak/types.ts';
import { generateSurrogate } from './surrogate.ts';
import {
  RESTORABLE_CATEGORIES,
  SECRET_CATEGORY_LIST,
  type BlockHit,
  type MaskStyle,
  type PersonalMatch,
  type PersonalRules,
  type PersonalSettings,
  type RestoreResult,
  type ShieldResult,
  type VaultEntry,
} from './types.ts';

const MAX_TERM_INDEX = 500;

/** Random 24-bit uppercase hex suffix so tokens cannot be guessed or forged. */
function randomSuffix(): string {
  const bytes = new Uint8Array(3);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function createDefaultPersonalRules(): PersonalRules {
  const base = createDefaultPolicyConfig();
  return {
    enabledCategories: { ...base.enabledCategories },
    phoneRegion: base.phoneRegion,
    names: [],
    identifiers: [],
    customTerms: [],
    blocklist: [],
  };
}

export function createDefaultPersonalSettings(): PersonalSettings {
  return {
    style: 'token',
    rules: createDefaultPersonalRules(),
    restoreCategories: [...RESTORABLE_CATEGORIES],
    vaultMode: 'session',
  };
}

/**
 * Translates Personal rules into the shared gateway policy shape so both
 * products run the exact same detection code path.
 */
export function buildPersonalPolicy(rules: PersonalRules): DetectionPolicyConfig {
  const now = new Date(0).toISOString();
  const terms = rules.customTerms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, MAX_TERM_INDEX);

  return {
    enabledCategories: { ...createDefaultPolicyConfig().enabledCategories, ...rules.enabledCategories },
    phoneRegion: rules.phoneRegion,
    configuredNames: rules.names.map((n) => n.trim()).filter((n) => n.length >= 2),
    configuredIdentifiers: rules.identifiers.map((i) => i.trim()).filter((i) => i.length >= 3),
    customRules: terms.map((term, i) => ({
      id: `personal_term_${i}`,
      name: `Your term: ${term}`,
      category: 'custom' as DetectionCategory,
      pattern: `\\b${escapeRegExp(term)}\\b`,
      flags: 'gi',
      description: 'Literal phrase from Precloak Personal rules.',
      enabled: true,
      createdAt: now,
      updatedAt: now,
    })),
  };
}

function buildPlaceholder(
  category: DetectionCategory,
  value: string,
  index: number,
  style: MaskStyle,
  used: Set<string>
): string {
  const tokenLabel = CATEGORY_MAP[category]?.tokenLabel ?? 'VALUE';
  const secret = isSecretCategory(category);

  // Secrets are never given a realistic stand-in and never a "soft" redaction.
  if (secret) {
    return `[PC_${tokenLabel}_${index}_${randomSuffix()}]`;
  }

  if (style === 'token') {
    return `[PC_${tokenLabel}_${index}_${randomSuffix()}]`;
  }

  if (style === 'redact') {
    const barLength = Math.min(Math.max(value.length, 4), 18);
    return `[${'█'.repeat(barLength)} ${tokenLabel}#${index}]`;
  }

  const surrogate = generateSurrogate(category, index, used);
  return surrogate || `[PC_${tokenLabel}_${index}_${randomSuffix()}]`;
}

/** Case-insensitive literal blocklist scan. Used for emergency blocking only. */
export function scanBlocklist(text: string, blocklist: string[]): BlockHit[] {
  if (!text || blocklist.length === 0) return [];

  const haystack = text.toLowerCase();
  const hits: BlockHit[] = [];

  for (const raw of blocklist) {
    const term = raw.trim();
    if (term.length < 2) continue;
    const needle = term.toLowerCase();
    let count = 0;
    let from = 0;
    while (count < 100) {
      const at = haystack.indexOf(needle, from);
      if (at === -1) break;
      count += 1;
      from = at + needle.length;
    }
    if (count > 0) hits.push({ term, count });
  }

  return hits;
}

/**
 * Masks sensitive values in a block of text.
 *
 * Repeated values share one placeholder within the call, so an AI sees a
 * consistent cast of characters instead of unrelated tokens.
 */
export function shieldText(text: string, settings: PersonalSettings): ShieldResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const MAX_INPUT = 100_000;

  if (typeof text !== 'string' || text.length === 0) {
    return {
      maskedText: '',
      entries: [],
      matches: [],
      total: 0,
      unique: 0,
      counts: { secrets: 0, personal: 0, custom: 0 },
      blocked: [],
      elapsedMs: 0,
    };
  }

  const source = text.length > MAX_INPUT ? text.slice(0, MAX_INPUT) : text;
  const spans = detectSensitiveData(source, buildPersonalPolicy(settings.rules));

  const valueToPlaceholder = new Map<string, string>();
  const usedPlaceholders = new Set<string>();
  const counters = new Map<DetectionCategory, number>();
  const entries: VaultEntry[] = [];
  const byPlaceholder = new Map<string, PersonalMatch>();

  let maskedText = '';
  let cursor = 0;
  let total = 0;

  for (const span of spans) {
    maskedText += source.slice(cursor, span.start);

    const dedupeKey = `${span.category}::${span.value.toLowerCase()}`;
    let placeholder = valueToPlaceholder.get(dedupeKey);

    if (!placeholder) {
      const nextIndex = (counters.get(span.category) ?? 0) + 1;
      counters.set(span.category, nextIndex);

      placeholder = buildPlaceholder(span.category, span.value, nextIndex, settings.style, usedPlaceholders);
      valueToPlaceholder.set(dedupeKey, placeholder);
      usedPlaceholders.add(placeholder);

      const entry: VaultEntry = {
        placeholder,
        value: span.value,
        category: span.category,
        ruleName: span.ruleName,
      };
      entries.push(entry);
      byPlaceholder.set(placeholder, {
        placeholder,
        category: span.category,
        ruleName: span.ruleName,
        occurrences: 0,
      });
    }

    const summary = byPlaceholder.get(placeholder);
    if (summary) summary.occurrences += 1;
    total += 1;

    maskedText += placeholder;
    cursor = span.end;
  }

  maskedText += source.slice(cursor);

  let secrets = 0;
  let personal = 0;
  let custom = 0;
  for (const entry of entries) {
    if (isSecretCategory(entry.category)) secrets += 1;
    else if (entry.category === 'custom') custom += 1;
    else personal += 1;
  }

  const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    maskedText,
    entries,
    matches: Array.from(byPlaceholder.values()),
    total,
    unique: entries.length,
    counts: { secrets, personal, custom },
    blocked: scanBlocklist(source, settings.rules.blocklist),
    elapsedMs: Math.round((finishedAt - startedAt) * 100) / 100,
  };
}

/** Any Precloak-issued token shape, regardless of session or style. */
const GENERIC_PLACEHOLDER_PATTERN = /\[PC_[A-Z_]+_\d+_[A-F0-9]{6}\]|\[█+ [A-Z_]+#\d+\]/g;

function escapeForRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Restores placeholder values locally, honouring the two hard rules:
 *  - only placeholders from THIS vault session are ever substituted;
 *  - secret categories are never restored, at any setting.
 */
export function restorePersonalText(
  text: string,
  entries: VaultEntry[],
  allowedCategories: DetectionCategory[]
): RestoreResult {
  const empty: RestoreResult = {
    restoredText: text,
    restored: 0,
    skipped: 0,
    restoredCategories: [],
    unknown: 0,
  };

  if (typeof text !== 'string' || text.length === 0) return empty;

  const allowed = new Set<DetectionCategory>(
    allowedCategories.filter((c) => RESTORABLE_CATEGORIES.includes(c))
  );

  const known = new Map<string, VaultEntry>();
  for (const entry of entries) known.set(entry.placeholder, entry);

  const restoredCategories = new Set<DetectionCategory>();
  let restored = 0;
  let skipped = 0;
  let unknown = 0;

  // Longest placeholder first so one token can never shadow another.
  const candidates = entries.map((e) => e.placeholder).sort((a, b) => b.length - a.length);
  const tokenPattern =
    candidates.length > 0
      ? new RegExp(candidates.map(escapeForRegex).join('|'), 'g')
      : null;

  if (!tokenPattern) {
    const fallback = text.match(GENERIC_PLACEHOLDER_PATTERN) ?? [];
    return { ...empty, skipped: fallback.length, unknown: fallback.length };
  }

  const restoredText = text.replace(tokenPattern, (token) => {
    const entry = known.get(token);
    if (!entry) {
      unknown += 1;
      return token;
    }
    if (isSecretCategory(entry.category) || !allowed.has(entry.category)) {
      skipped += 1;
      return token;
    }
    restored += 1;
    restoredCategories.add(entry.category);
    return entry.value;
  });

  // Any placeholder-shaped string left over that this session never issued is
  // reported (never substituted) so the UI can explain the mismatch.
  const leftovers = restoredText.match(GENERIC_PLACEHOLDER_PATTERN) ?? [];
  unknown += leftovers.filter((token) => !known.has(token)).length;

  return {
    restoredText,
    restored,
    skipped,
    restoredCategories: Array.from(restoredCategories),
    unknown,
  };
}

/** Human label for a masking style, used by the UI and by tests. */
export function describeStyle(style: MaskStyle): string {
  switch (style) {
    case 'surrogate':
      return 'Surrogate';
    case 'redact':
      return 'Redact';
    case 'token':
    default:
      return 'Token';
  }
}

export const SECRETS_NOT_RESTORABLE = SECRET_CATEGORY_LIST;
