import {
  BUILT_IN_RULES,
  createDefaultPolicyConfig,
  escapeRegExp,
  getPhoneRulesForRegion,
  validateCustomRegex,
} from './patterns.ts';
import type { DetectionPolicyConfig, InternalMatchSpan } from './types.ts';

const MAX_MATCHES_PER_RULE = 200;

/**
 * Words that should never be masked as a password when they appear as
 * plain-prose filler after "password is ..." (e.g., "password is required").
 */
const PASSWORD_STOPWORDS = new Set([
  'required',
  'invalid',
  'incorrect',
  'wrong',
  'expired',
  'missing',
  'empty',
  'reset',
  'changed',
  'updated',
  'stored',
  'hashed',
  'encrypted',
  'not',
  'none',
  'null',
  'true',
  'false',
]);

function collectRuleMatches(
  text: string,
  regex: RegExp,
  meta: Pick<InternalMatchSpan, 'category' | 'ruleName' | 'priority'>,
  captureGroup = 0,
  validate?: (value: string) => boolean
): InternalMatchSpan[] {
  const results: InternalMatchSpan[] = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const cloned = new RegExp(regex.source, flags);

  let match: RegExpExecArray | null;
  let guard = 0;

  while ((match = cloned.exec(text)) !== null && guard < MAX_MATCHES_PER_RULE) {
    guard += 1;

    if (match[0].length === 0) {
      cloned.lastIndex += 1;
      continue;
    }

    let start = match.index;
    let value = match[0];

    if (captureGroup > 0 && typeof match[captureGroup] === 'string' && match[captureGroup].length > 0) {
      const groupVal = match[captureGroup];
      const offsetInFull = match[0].indexOf(groupVal);
      if (offsetInFull >= 0) {
        start = match.index + offsetInFull;
        value = groupVal;
      }
    }

    // Extra precision guard for labelled password expressions
    if (meta.category === 'password' && PASSWORD_STOPWORDS.has(value.toLowerCase())) {
      continue;
    }

    // Extra precision guard for generic phone numbers (require at least 7 digits)
    if (meta.category === 'phone') {
      const digitCount = (value.match(/\d/g) ?? []).length;
      if (digitCount < 7 || digitCount > 15) {
        continue;
      }
    }

    if (validate && !validate(value)) {
      continue;
    }

    results.push({
      start,
      end: start + value.length,
      value,
      category: meta.category,
      ruleName: meta.ruleName,
      priority: meta.priority,
    });
  }

  return results;
}

/**
 * Resolves overlapping spans deterministically:
 * higher priority wins; ties break by longer span, then earlier start index.
 */
function resolveOverlaps(spans: InternalMatchSpan[]): InternalMatchSpan[] {
  if (spans.length <= 1) {
    return spans;
  }

  const ranked = [...spans].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted: InternalMatchSpan[] = [];
  for (const candidate of ranked) {
    const overlaps = accepted.some(
      (existing) => candidate.start < existing.end && candidate.end > existing.start
    );
    if (!overlaps) {
      accepted.push(candidate);
    }
  }

  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Deterministically detects sensitive values in plain text using rules,
 * regular expressions, and configured identifiers. Never invokes AI models.
 */
export function detectSensitiveData(
  text: string,
  config: DetectionPolicyConfig = createDefaultPolicyConfig()
): InternalMatchSpan[] {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }

  const allMatches: InternalMatchSpan[] = [];

  // 1. Built-in high-confidence rules
  for (const rule of BUILT_IN_RULES) {
    if (!config.enabledCategories[rule.category]) {
      continue;
    }
    const matches = collectRuleMatches(
      text,
      rule.regex,
      {
        category: rule.category,
        ruleName: rule.name,
        priority: rule.priority,
      },
      rule.captureGroup ?? 0,
      rule.validate
    );
    allMatches.push(...matches);
  }

  // 2. Region-aware phone rules
  if (config.enabledCategories.phone) {
    const phoneRules = getPhoneRulesForRegion(config.phoneRegion);
    for (const rule of phoneRules) {
      allMatches.push(
        ...collectRuleMatches(text, rule.regex, {
          category: rule.category,
          ruleName: rule.name,
          priority: rule.priority,
        })
      );
    }
  }

  // 3. Configured person names (explicit list prevents masking ordinary words)
  if (config.enabledCategories.person_name && config.configuredNames.length > 0) {
    const sortedNames = [...config.configuredNames]
      .map((n) => n.trim())
      .filter((n) => n.length >= 2)
      .sort((a, b) => b.length - a.length);

    if (sortedNames.length > 0) {
      const pattern = `\\b(?:${sortedNames.map(escapeRegExp).join('|')})\\b`;
      const regex = new RegExp(pattern, 'gi');
      allMatches.push(
        ...collectRuleMatches(text, regex, {
          category: 'person_name',
          ruleName: 'Configured Name',
          priority: 65,
        })
      );
    }
  }

  // 4. Configured personal identifiers
  if (config.enabledCategories.personal_id && config.configuredIdentifiers.length > 0) {
    const sortedIds = [...config.configuredIdentifiers]
      .map((id) => id.trim())
      .filter((id) => id.length >= 3)
      .sort((a, b) => b.length - a.length);

    if (sortedIds.length > 0) {
      const pattern = `\\b(?:${sortedIds.map(escapeRegExp).join('|')})\\b`;
      const regex = new RegExp(pattern, 'g');
      allMatches.push(
        ...collectRuleMatches(text, regex, {
          category: 'personal_id',
          ruleName: 'Configured Identifier',
          priority: 69,
        })
      );
    }
  }

  // 5. Custom developer-defined rules
  if (config.enabledCategories.custom && config.customRules.length > 0) {
    for (const rule of config.customRules) {
      if (!rule.enabled) continue;
      if (!config.enabledCategories[rule.category]) continue;

      const validated = validateCustomRegex(rule.pattern, rule.flags ?? 'g');
      if (!validated.ok) continue;

      allMatches.push(
        ...collectRuleMatches(text, validated.regex, {
          category: rule.category,
          ruleName: rule.name,
          priority: 75,
        })
      );
    }
  }

  return resolveOverlaps(allMatches);
}
