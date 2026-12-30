import type {
  CategoryMeta,
  DetectionCategory,
  DetectionPolicyConfig,
  PhoneRegion,
  SecretCategory,
} from './types.ts';

/**
 * Categories classified as secrets.
 * Security invariant: secrets are NEVER restored automatically by policy.
 */
export const SECRET_CATEGORIES: ReadonlySet<DetectionCategory> = new Set<SecretCategory>([
  'api_key',
  'github_token',
  'aws_access_key',
  'stripe_key',
  'slack_token',
  'private_key',
  'password',
  'bearer_token',
  'payment_card',
]);

export function isSecretCategory(category: DetectionCategory): boolean {
  return SECRET_CATEGORIES.has(category);
}

export const CATEGORY_CATALOG: CategoryMeta[] = [
  // Secrets
  {
    id: 'private_key',
    label: 'Private Keys (PEM)',
    group: 'secret',
    tokenLabel: 'PRIVATE_KEY',
    description: 'RSA, EC, OpenSSH, and PKCS#8 PEM-encoded private key blocks.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: ['-----BEGIN PRIVATE KEY-----...'],
  },
  {
    id: 'aws_access_key',
    label: 'AWS Access Keys',
    group: 'secret',
    tokenLabel: 'AWS_KEY',
    description: 'AWS long-term (AKIA) and temporary (ASIA) access key IDs.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: [['AKIA', 'IOSFODNN7EXAMPLE'].join('')],
  },
  {
    id: 'github_token',
    label: 'GitHub Tokens',
    group: 'secret',
    tokenLabel: 'GITHUB_TOKEN',
    description: 'Classic and fine-grained GitHub personal access and OAuth tokens.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: ['ghp_XXXXXXXXXXXXXXXXXXXX...'],
  },
  {
    id: 'stripe_key',
    label: 'Stripe Secret Keys',
    group: 'secret',
    tokenLabel: 'STRIPE_KEY',
    description: 'Stripe live, test, and restricted secret API keys.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: [['sk', 'test', '51ExampleKeyValue'].join('_')],
  },
  {
    id: 'slack_token',
    label: 'Slack Tokens',
    group: 'secret',
    tokenLabel: 'SLACK_TOKEN',
    description: 'Slack bot, user, app-level, and refresh tokens (xoxb/xoxp/xoxe).',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: [['xoxb', '123456', '789012', 'example'].join('-')],
  },
  {
    id: 'bearer_token',
    label: 'Bearer & JWT Tokens',
    group: 'secret',
    tokenLabel: 'BEARER',
    description: 'Authorization Bearer headers and three-segment JWT-style tokens.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: ['Authorization: Bearer eyJ...'],
  },
  {
    id: 'api_key',
    label: 'API Keys',
    group: 'secret',
    tokenLabel: 'SECRET',
    description: 'Provider-style keys (sk-, AIza) and labelled api_key / secret_key assignments.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: ['sk-proj-EXAMPLE123456', 'api_key="example_val"'],
  },
  {
    id: 'password',
    label: 'Passwords',
    group: 'secret',
    tokenLabel: 'PASSWORD',
    description: 'Passwords inside labelled key-value expressions (password=, passwd:, pwd:).',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: ['password: "example-value"'],
  },

  {
    id: 'payment_card',
    label: 'Payment Card Numbers',
    group: 'secret',
    tokenLabel: 'CARD',
    description: 'Card numbers with 13-19 digits, confirmed by a Luhn checksum.',
    defaultEnabled: true,
    restorableByPolicy: false,
    examples: ['4111 1111 1111 1111'],
  },

  // Personal Information
  {
    id: 'email',
    label: 'Email Addresses',
    group: 'personal',
    tokenLabel: 'EMAIL',
    description: 'Standard email address patterns (user@domain.tld).',
    defaultEnabled: true,
    restorableByPolicy: true,
    examples: ['john.smith@example.com'],
  },
  {
    id: 'phone',
    label: 'Phone Numbers',
    group: 'personal',
    tokenLabel: 'PHONE',
    description: 'Configurable region-aware phone formats (not exhaustive worldwide).',
    defaultEnabled: true,
    restorableByPolicy: true,
    examples: ['+1 (555) 234-5678', '+44 7700 900123'],
  },
  {
    id: 'person_name',
    label: 'Configured Names',
    group: 'personal',
    tokenLabel: 'PERSON',
    description: 'Explicit names configured by your team to avoid false positives on ordinary words.',
    defaultEnabled: true,
    restorableByPolicy: true,
    examples: ['John Smith', 'Elena Rostova'],
  },
  {
    id: 'personal_id',
    label: 'Personal Identifiers',
    group: 'personal',
    tokenLabel: 'ID',
    description: 'Configured personal identifiers plus labelled ID/SSN/passport expressions.',
    defaultEnabled: true,
    restorableByPolicy: true,
    examples: ['SSN: 000-12-3456', 'EMP-48291'],
  },

  // Custom
  {
    id: 'custom',
    label: 'Custom Rules',
    group: 'custom',
    tokenLabel: 'CUSTOM',
    description: 'Developer-defined regular expression rules for internal codes and identifiers.',
    defaultEnabled: true,
    restorableByPolicy: true,
    examples: ['PROJ-ATLAS-2026'],
  },
];

export const CATEGORY_MAP: Record<DetectionCategory, CategoryMeta> = CATEGORY_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<DetectionCategory, CategoryMeta>
);

export function createDefaultPolicyConfig(): DetectionPolicyConfig {
  const enabledCategories = {} as Record<DetectionCategory, boolean>;
  for (const cat of CATEGORY_CATALOG) {
    enabledCategories[cat.id] = cat.defaultEnabled;
  }

  return {
    enabledCategories,
    phoneRegion: 'ALL',
    configuredNames: [],
    configuredIdentifiers: [],
    customRules: [],
  };
}

export interface BuiltInRuleDef {
  name: string;
  category: DetectionCategory;
  priority: number;
  /** Group index to extract as the sensitive value (0 = full match). */
  captureGroup?: number;
  /** Optional post-match check for rules a regex alone cannot decide. */
  validate?: (value: string) => boolean;
  regex: RegExp;
}

/**
 * Luhn checksum. Used to keep ordinary long digit strings (order numbers,
 * tracking numbers) out of the card category while catching real card numbers
 * written with or without separators.
 */
export function passesLuhn(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;

  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * High-confidence built-in secret and PII detection patterns.
 *
 * Security note: Patterns are anchored or prefixed to minimize false positives
 * on ordinary prose words while keeping regex execution linear (no catastrophic
 * nested quantifiers).
 */
export const BUILT_IN_RULES: BuiltInRuleDef[] = [
  // 1. PEM Private Keys (highest priority so contents aren't split into fragments)
  {
    name: 'PEM Private Key Block',
    category: 'private_key',
    priority: 100,
    regex: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]{16,8192}?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
  },

  // 2. Vendor-specific high-confidence tokens
  {
    name: 'AWS Access Key ID',
    category: 'aws_access_key',
    priority: 95,
    regex: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
  },
  {
    name: 'GitHub Token',
    category: 'github_token',
    priority: 95,
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,255}\b|\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g,
  },
  {
    name: 'Stripe Secret Key',
    category: 'stripe_key',
    priority: 95,
    regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,120}\b/g,
  },
  {
    name: 'Slack Token',
    category: 'slack_token',
    priority: 95,
    regex: /\bxox(?:b|p|a|r|s|e)-[A-Za-z0-9-]{10,200}\b/g,
  },

  {
    name: 'Payment Card Number (Luhn-valid)',
    category: 'payment_card',
    priority: 90,
    validate: passesLuhn,
    regex: /\b\d(?:[ -]?\d){12,18}\b/g,
  },

  // 3. Bearer / JWT tokens
  {
    name: 'Authorization Bearer Token',
    category: 'bearer_token',
    priority: 90,
    captureGroup: 1,
    regex: /(?:Authorization\s*:\s*)?Bearer\s+([A-Za-z0-9._~+/=-]{16,512})/gi,
  },
  {
    name: 'JWT Token',
    category: 'bearer_token',
    priority: 88,
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },

  // 4. Generic API keys (distinct prefixes + labelled assignments)
  {
    name: 'Provider API Key Prefix',
    category: 'api_key',
    priority: 85,
    regex: /\b(?:sk-(?:proj-|ant-|svcacct-)?[A-Za-z0-9_-]{12,160}|AIza[0-9A-Za-z_-]{20,60})\b/g,
  },
  {
    name: 'Labelled API Key',
    category: 'api_key',
    priority: 82,
    captureGroup: 1,
    regex: /\b(?:api[_-]?key|x-api-key|secret[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["']?([A-Za-z0-9._~+/=-]{8,160})["']?/gi,
  },

  // 5. Passwords in labelled key-value expressions
  {
    name: 'Labelled Password',
    category: 'password',
    priority: 80,
    captureGroup: 1,
    regex: /\b(?:password|passwd|pwd|passcode|my\s+password\s+is)["']?\s*(?:[:=]\s*)?["']?([^\s"'`,;)}\]]{4,128})["']?/gi,
  },

  // 6. Email addresses
  {
    name: 'Email Address',
    category: 'email',
    priority: 70,
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}\b/g,
  },

  // 7. Labelled personal identifiers (SSN / passport / national ID style)
  {
    name: 'Labelled Personal ID',
    category: 'personal_id',
    priority: 68,
    captureGroup: 1,
    regex: /\b(?:ssn|social\s+security(?:\s+number)?|passport(?:\s+number)?|national\s+id|tax\s+id|driver'?s?\s+license)\s*(?:[:=#]|is)\s*["']?([A-Z0-9-]{5,32})["']?/gi,
  },
  {
    name: 'US SSN Format',
    category: 'personal_id',
    priority: 67,
    regex: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g,
  },
];

/**
 * Region-aware phone regex builders.
 * Note: Phone detection is heuristic and cannot guarantee coverage of every
 * global numbering plan or prevent occasional matches on digit strings.
 */
export function getPhoneRulesForRegion(region: PhoneRegion): BuiltInRuleDef[] {
  const usRule: BuiltInRuleDef = {
    name: 'Phone Number (US/CA)',
    category: 'phone',
    priority: 60,
    regex: /(?<!\w)(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\w)/g,
  };

  const ukRule: BuiltInRuleDef = {
    name: 'Phone Number (UK)',
    category: 'phone',
    priority: 60,
    regex: /(?<!\w)(?:\+44\s?|0)(?:7\d{3}|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}(?!\w)/g,
  };

  const intlRule: BuiltInRuleDef = {
    name: 'Phone Number (International)',
    category: 'phone',
    priority: 58,
    regex: /(?<!\w)\+[1-9]\d{0,2}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}(?!\w)/g,
  };

  switch (region) {
    case 'US':
      return [usRule];
    case 'UK':
      return [ukRule];
    case 'INTL':
      return [intlRule];
    case 'ALL':
    default:
      return [intlRule, ukRule, usRule];
  }
}

/**
 * Escape literal strings so configured names/identifiers compile safely as RegExp.
 */
export function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Basic validation guard against malformed or dangerous user-supplied regexes
 * (limits length, restricts flags, and rejects obvious nested quantifiers).
 */
export function validateCustomRegex(
  pattern: string,
  flags = 'g'
): { ok: true; regex: RegExp; normalizedFlags: string } | { ok: false; error: string } {
  if (typeof pattern !== 'string' || pattern.trim().length === 0) {
    return { ok: false, error: 'Pattern must be a non-empty regular expression.' };
  }
  if (pattern.length > 250) {
    return { ok: false, error: 'Pattern exceeds maximum allowed length of 250 characters.' };
  }

  // Reject nested quantifiers such as (a+)+, (a*)*, (\w+)+ to reduce ReDoS exposure
  const nestedQuantifierPattern = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*[+*{]/;
  if (nestedQuantifierPattern.test(pattern)) {
    return { ok: false, error: 'Pattern rejected because nested quantifiers can cause excessive backtracking.' };
  }

  const allowedFlags = new Set(['g', 'i', 'm']);
  const deduped = new Set<string>(['g']);
  for (const ch of flags) {
    if (!allowedFlags.has(ch)) {
      return { ok: false, error: `Unsupported regex flag "${ch}". Only g, i, and m are allowed.` };
    }
    deduped.add(ch);
  }
  const normalizedFlags = Array.from(deduped).join('');

  try {
    const regex = new RegExp(pattern, normalizedFlags);
    // Test against empty string to detect zero-width infinite-loop hazards safely
    if (regex.test('')) {
      return { ok: false, error: 'Pattern must not match an empty string.' };
    }
    return { ok: true, regex, normalizedFlags };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid regular expression: ${err.message}` : 'Invalid regular expression.',
    };
  }
}
