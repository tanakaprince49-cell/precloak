import { detectSensitiveData } from './detector.ts';
import { CATEGORY_MAP, createDefaultPolicyConfig } from './patterns.ts';
import type {
  DetectionCategory,
  DetectionPolicyConfig,
  DetectionSummary,
  MaskResult,
  PlaceholderEntry,
} from './types.ts';

/**
 * Generates a short cryptographically random uppercase hex suffix
 * (24 bits of entropy) so placeholders cannot collide across requests or
 * be easily forged by external prompt injection.
 */
function generateRandomSuffix(): string {
  const bytes = new Uint8Array(3);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    // Fallback should never trigger in Node 22+ or modern browsers
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export interface MaskContext {
  valueToPlaceholder: Map<string, string>;
  mapping: Map<string, PlaceholderEntry>;
  categoryCounters: Map<DetectionCategory, number>;
  summaryByPlaceholder: Map<string, DetectionSummary>;
  totalMasked: number;
}

/**
 * Creates a request-scoped masking context so repeated occurrences of the
 * exact same value across multiple messages in ONE request share the same
 * placeholder, while completely isolating different requests.
 */
export function createMaskContext(): MaskContext {
  return {
    valueToPlaceholder: new Map(),
    mapping: new Map(),
    categoryCounters: new Map(),
    summaryByPlaceholder: new Map(),
    totalMasked: 0,
  };
}

/**
 * Masks sensitive values inside a single string using the supplied
 * request-scoped MaskContext.
 */
export function maskTextWithContext(
  text: string,
  config: DetectionPolicyConfig,
  context: MaskContext
): string {
  if (typeof text !== 'string' || text.length === 0) {
    return text;
  }

  const spans = detectSensitiveData(text, config);
  if (spans.length === 0) {
    return text;
  }

  let output = '';
  let cursor = 0;

  for (const span of spans) {
    output += text.slice(cursor, span.start);

    const lookupKey = `${span.category}::${span.value}`;
    let placeholder = context.valueToPlaceholder.get(lookupKey);

    if (!placeholder) {
      const nextIndex = (context.categoryCounters.get(span.category) ?? 0) + 1;
      context.categoryCounters.set(span.category, nextIndex);
      const tokenLabel = CATEGORY_MAP[span.category]?.tokenLabel ?? 'VALUE';
      const suffix = generateRandomSuffix();
      placeholder = `[PC_${tokenLabel}_${nextIndex}_${suffix}]`;

      context.valueToPlaceholder.set(lookupKey, placeholder);
      context.mapping.set(placeholder, {
        value: span.value,
        category: span.category,
        ruleName: span.ruleName,
      });
      context.summaryByPlaceholder.set(placeholder, {
        category: span.category,
        placeholder,
        ruleName: span.ruleName,
        occurrences: 0,
      });
    }

    const summary = context.summaryByPlaceholder.get(placeholder)!;
    summary.occurrences += 1;
    context.totalMasked += 1;

    output += placeholder;
    cursor = span.end;
  }

  output += text.slice(cursor);
  return output;
}

export function finalizeMaskContext(sanitizedText: string, context: MaskContext): MaskResult {
  const detections = Array.from(context.summaryByPlaceholder.values());
  const categories = Array.from(new Set(detections.map((d) => d.category)));

  return {
    sanitizedText,
    maskedCount: context.totalMasked,
    uniqueCount: detections.length,
    categories,
    detections,
    mapping: context.mapping,
  };
}

/**
 * Convenience function that masks a single text string in its own isolated
 * request-scoped context. Never modifies input that has no detections.
 */
export function maskSensitiveData(
  text: string,
  config: DetectionPolicyConfig = createDefaultPolicyConfig()
): MaskResult {
  const context = createMaskContext();
  const sanitizedText = maskTextWithContext(text, config, context);
  return finalizeMaskContext(sanitizedText, context);
}
