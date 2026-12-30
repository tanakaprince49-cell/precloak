/**
 * Precloak's MCP tools.
 *
 * The security property that matters: **no tool ever returns an original
 * sensitive value.** Everything below either reports metadata about what was
 * found, or returns text with the sensitive parts already replaced. There is
 * deliberately no "restore" tool — restoration is a human-facing action, and a
 * tool that handed real secrets back to a model would defeat the entire product.
 */

import { shieldText } from '../src/lib/personal/engine.ts';
import { createDefaultPersonalSettings } from '../src/lib/personal/engine.ts';
import { CATEGORY_CATALOG, isSecretCategory } from '../src/lib/precloak/patterns.ts';
import type { CustomerConfig } from './config.ts';
import type { McpTool, McpToolResult } from './protocol.ts';

const MAX_TEXT_CHARS = 100_000;

function settingsFor(config: CustomerConfig) {
  const base = createDefaultPersonalSettings();
  return {
    ...base,
    style: config.style,
    rules: {
      ...base.rules,
      names: config.terms,
      identifiers: config.identifiers,
      blocklist: config.blocklist,
    },
  } as ReturnType<typeof createDefaultPersonalSettings>;
}

function textResult(payload: Record<string, unknown>, isError = false): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const TOOLS: McpTool[] = [
  {
    name: 'precloak_scan_text',
    title: 'Scan text for secrets and personal data',
    description:
      'Detects secrets (API keys, tokens, passwords, private keys) and personal data (emails, phones, ' +
      'names, identifiers) in text using deterministic regex rules. Returns counts, categories, and ' +
      'placeholder handles only — never the detected values themselves.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to inspect. Never returned verbatim.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'precloak_redact_text',
    title: 'Redact text',
    description:
      'Returns the supplied text with sensitive values replaced by placeholders (or realistic surrogates). ' +
      'Use this when you need to quote, summarize, log, or store user text. The original values are never ' +
      'included in the response.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to redact.' },
        style: {
          type: 'string',
          enum: ['token', 'surrogate', 'redact'],
          description:
            'token: [PC_EMAIL_1_9F3A2B]. surrogate: realistic stand-in from example domains. redact: blackout bars.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'precloak_safe_to_send',
    title: 'Check whether text is safe to send',
    description:
      'Checks text against the owner’s never-send blocklist and returns whether it may be used, plus a ' +
      'list of the blocked phrases that matched. Use before drafting, emailing, or posting on the ' +
      'owner’s behalf.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Draft text to check.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'precloak_policy',
    title: 'Describe the active privacy policy',
    description:
      'Returns the owner’s active Precloak policy: enabled categories, phone region, replacement style, ' +
      'how many custom terms and blocked phrases are configured, and which categories may be restored. ' +
      'Useful for explaining to the user what will and will not be protected.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
];

function requireText(args: Record<string, unknown>): { ok: true; text: string } | { ok: false; message: string } {
  const text = args.text;
  if (typeof text !== 'string') return { ok: false, message: 'Parameter "text" must be a string.' };
  if (text.trim().length === 0) return { ok: false, message: 'Parameter "text" is empty.' };
  if (text.length > MAX_TEXT_CHARS) {
    return { ok: false, message: `Text exceeds the ${MAX_TEXT_CHARS} character limit.` };
  }
  return { ok: true, text };
}

export function callTool(name: string, args: Record<string, unknown>, config: CustomerConfig): McpToolResult {
  const settings = settingsFor(config);

  switch (name) {
    case 'precloak_scan_text': {
      const input = requireText(args);
      if (!input.ok) return textResult({ error: input.message }, true);

      const result = shieldText(input.text, settings);
      const byCategory: Record<string, number> = {};
      for (const entry of result.entries) {
        byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
      }

      return textResult({
        summary: {
          total_replacements: result.total,
          distinct_values: result.unique,
          secrets: result.counts.secrets,
          personal: result.counts.personal,
          custom_terms: result.counts.custom,
        },
        categories: byCategory,
        handles: result.matches.map((match) => ({
          placeholder: match.placeholder,
          category: match.category,
          rule: match.ruleName,
          occurrences: match.occurrences,
          // Explicit, so a model cannot mistake this for missing data.
          value: '[redacted by Precloak]',
        })),
        blocked_terms_matched: result.blocked.map((hit) => hit.term),
        note: 'Original values are never returned by Precloak.',
      });
    }

    case 'precloak_redact_text': {
      const input = requireText(args);
      if (!input.ok) return textResult({ error: input.message }, true);

      const style = args.style;
      const effective =
        style === 'token' || style === 'surrogate' || style === 'redact'
          ? { ...settings, style }
          : settings;

      const result = shieldText(input.text, effective as typeof settings);

      return textResult({
        sanitized_text: result.maskedText,
        replacements: result.total,
        distinct_values: result.unique,
        handles: result.matches.map((match) => ({
          placeholder: match.placeholder,
          category: match.category,
          occurrences: match.occurrences,
        })),
        blocked_terms_matched: result.blocked.map((hit) => hit.term),
        style: style ?? config.style,
      });
    }

    case 'precloak_safe_to_send': {
      const input = requireText(args);
      if (!input.ok) return textResult({ error: input.message }, true);

      const result = shieldText(input.text, settings);
      const blocked = result.blocked;

      return textResult({
        safe: blocked.length === 0,
        blocked_terms_matched: blocked.map((hit) => hit.term),
        reason:
          blocked.length === 0
            ? 'No blocked phrases found.'
            : 'This text contains phrases the owner has forbidden. Do not send, post, or quote it.',
        // A blocked phrase may itself be sensitive, so only name it when matched.
        advisory:
          result.total > 0
            ? 'Text also contains values that should be redacted before being repeated.'
            : undefined,
        would_redact: result.total,
      });
    }

    case 'precloak_policy': {
      const enabled = Object.entries(settings.rules.enabledCategories)
        .filter(([, on]) => on)
        .map(([category]) => category);

      return textResult({
        style: config.style,
        enabled_categories: enabled,
        disabled_categories: Object.entries(settings.rules.enabledCategories)
          .filter(([, on]) => !on)
          .map(([category]) => category),
        phone_region: settings.rules.phoneRegion,
        secret_categories: CATEGORY_CATALOG.filter((meta) => isSecretCategory(meta.id)).map((meta) => meta.id),
        restorable_categories: settings.restoreCategories,
        never_restored: 'Secrets are never restorable by Precloak, in any client.',
        custom_terms_configured: settings.rules.names.length + settings.rules.customTerms.length,
        identifiers_configured: settings.rules.identifiers.length,
        blocked_phrases_configured: settings.rules.blocklist.length,
        limits: {
          max_text_characters: MAX_TEXT_CHARS,
          detection: 'deterministic regex — shapes, not meanings',
        },
      });
    }

    default:
      return textResult({ error: `Unknown tool: ${name}` }, true);
  }
}
