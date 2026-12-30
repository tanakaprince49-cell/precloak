import { isSecretCategory } from './patterns.ts';
import type {
  DetectionCategory,
  PlaceholderEntry,
  RestorationPolicy,
  RestorationResult,
} from './types.ts';

/**
 * Matches DataVeil placeholder tokens emitted by the masking engine.
 * Used strictly for counting unmapped/arbitrary placeholder-like strings.
 */
const PLACEHOLDER_TOKEN_REGEX = /\[DV_[A-Z_]+_\d+_[A-F0-9]{6}\]/g;

/**
 * Restores recognized placeholders inside text returned by an AI provider.
 *
 * Security invariants:
 * 1. Disabled by default (returns text unchanged when policy.enabled is false).
 * 2. Only restores placeholders present in THIS request's in-memory mapping.
 * 3. Arbitrary placeholder-looking strings are ignored.
 * 4. Secret categories are blocked from restoration by default even if listed
 *    in allowedCategories.
 */
export function restorePlaceholders(
  text: string,
  mapping: Map<string, PlaceholderEntry>,
  policy: RestorationPolicy
): RestorationResult {
  if (typeof text !== 'string' || text.length === 0) {
    return {
      restoredText: text,
      restoredCount: 0,
      skippedCount: 0,
      restoredCategories: [],
    };
  }

  // If restoration is disabled or mapping is empty, never alter provider output
  if (!policy.enabled || mapping.size === 0) {
    const tokenMatches = text.match(PLACEHOLDER_TOKEN_REGEX);
    return {
      restoredText: text,
      restoredCount: 0,
      skippedCount: tokenMatches ? tokenMatches.length : 0,
      restoredCategories: [],
    };
  }

  const allowedSet = new Set<DetectionCategory>(policy.allowedCategories);
  let restoredCount = 0;
  let skippedCount = 0;
  const restoredCategorySet = new Set<DetectionCategory>();

  const restoredText = text.replace(PLACEHOLDER_TOKEN_REGEX, (token) => {
    const entry = mapping.get(token);

    // Ignore arbitrary or cross-request placeholder-looking strings
    if (!entry) {
      skippedCount += 1;
      return token;
    }

    // Hard block secret restoration unless explicitly overridden
    if (isSecretCategory(entry.category) && !policy.allowSecretRestoration) {
      skippedCount += 1;
      return token;
    }

    // Restore only explicitly allowlisted categories
    if (!allowedSet.has(entry.category)) {
      skippedCount += 1;
      return token;
    }

    restoredCount += 1;
    restoredCategorySet.add(entry.category);
    return entry.value;
  });

  return {
    restoredText,
    restoredCount,
    skippedCount,
    restoredCategories: Array.from(restoredCategorySet),
  };
}
