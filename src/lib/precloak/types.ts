/**
 * Core type definitions for Precloak's deterministic privacy gateway.
 *
 * Security note: Detection metadata and activity event types deliberately
 * omit raw sensitive values so callers, logs, and analytics cannot leak them.
 */

export type SecretCategory =
  | 'api_key'
  | 'github_token'
  | 'aws_access_key'
  | 'stripe_key'
  | 'slack_token'
  | 'private_key'
  | 'password'
  | 'bearer_token'
  | 'payment_card';

export type PersonalCategory =
  | 'email'
  | 'phone'
  | 'person_name'
  | 'personal_id';

export type CustomCategory = 'custom';

export type DetectionCategory = SecretCategory | PersonalCategory | CustomCategory;

export type PhoneRegion = 'ALL' | 'US' | 'UK' | 'INTL';

export interface CustomRule {
  id: string;
  name: string;
  category: DetectionCategory;
  pattern: string;
  flags?: string;
  description?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DetectionPolicyConfig {
  enabledCategories: Record<DetectionCategory, boolean>;
  phoneRegion: PhoneRegion;
  configuredNames: string[];
  configuredIdentifiers: string[];
  customRules: CustomRule[];
}

export interface CategoryMeta {
  id: DetectionCategory;
  label: string;
  group: 'secret' | 'personal' | 'custom';
  tokenLabel: string;
  description: string;
  defaultEnabled: boolean;
  restorableByPolicy: boolean;
  examples: string[];
}

/**
 * Internal match span used strictly inside the masking pipeline.
 * Never serialize DetectionMatch directly to API responses or logs.
 */
export interface InternalMatchSpan {
  start: number;
  end: number;
  value: string;
  category: DetectionCategory;
  ruleName: string;
  priority: number;
}

/**
 * Public, redacted detection summary safe for API responses and dashboards.
 */
export interface DetectionSummary {
  category: DetectionCategory;
  placeholder: string;
  ruleName: string;
  occurrences: number;
}

/**
 * Request-scoped placeholder entry kept solely in memory during a single request.
 */
export interface PlaceholderEntry {
  value: string;
  category: DetectionCategory;
  ruleName: string;
}

export interface MaskResult {
  sanitizedText: string;
  maskedCount: number;
  uniqueCount: number;
  categories: DetectionCategory[];
  detections: DetectionSummary[];
  /** Ephemeral request-scoped map; never persist or return over the network. */
  mapping: Map<string, PlaceholderEntry>;
}

export interface RestorationPolicy {
  /** Whether any restoration is permitted at all (defaults to false). */
  enabled: boolean;
  /** Explicit allowlist of non-secret categories permitted for restoration. */
  allowedCategories: DetectionCategory[];
  /**
   * Hard safeguard: secrets are blocked from restoration even if accidentally
   * listed in allowedCategories. Only override in controlled unit tests.
   */
  allowSecretRestoration?: boolean;
}

export interface RestorationResult {
  restoredText: string;
  restoredCount: number;
  skippedCount: number;
  restoredCategories: DetectionCategory[];
}

export interface ScanResponse {
  request_id: string;
  sanitized_text: string;
  masked_count: number;
  unique_count: number;
  categories: DetectionCategory[];
  detections: Array<{
    category: DetectionCategory;
    placeholder: string;
    rule_name?: string;
    occurrences?: number;
  }>;
  processing_time_ms: number;
}

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ContentPartText {
  type: 'text';
  text: string;
}

export type MessageContent = string | null | Array<ContentPartText | Record<string, unknown>>;

export interface ChatMessage {
  role: ChatRole;
  content?: MessageContent;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  tools?: Array<Record<string, unknown>>;
  tool_choice?: unknown;
  /** Optional per-request restoration hint (intersected with server policy). */
  precloak?: {
    restore_categories?: DetectionCategory[];
    echo_sanitized?: boolean;
  };
}

export interface ChatCompletionChoice {
  index: number;
  message: ChatMessage;
  finish_reason: string;
}

export interface ChatCompletionResponse {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  choices: ChatCompletionChoice[];
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  precloak?: {
    request_id: string;
    mode: 'mock' | 'upstream';
    masked_count: number;
    restored_count: number;
    skipped_restoration_count: number;
    categories_detected: DetectionCategory[];
    restored_categories: DetectionCategory[];
    processing_time_ms: number;
    /** Safe preview proving what the mock provider actually received. */
    mock_provider_received?: string;
    mock_provider_response_raw?: string;
  };
}

export type ActivityStatus =
  | 'mock_proxied'
  | 'upstream_proxied'
  | 'mock_streamed'
  | 'upstream_streamed'
  | 'scanned'
  | 'blocked'
  | 'error';

/**
 * Safe analytics record stored in memory. Never contains raw text or sensitive values.
 */
export interface ActivityEvent {
  requestId: string;
  timestamp: string;
  maskedCount: number;
  restoredCount: number;
  categories: DetectionCategory[];
  processingTimeMs: number;
  status: ActivityStatus;
  mode: 'mock' | 'upstream' | 'scan';
  model?: string;
  isDemo: boolean;
  httpStatus: number;
  note?: string;
}

export interface GatewayStats {
  totalRequests: number;
  liveRequests: number;
  demoRequests: number;
  totalValuesDetected: number;
  totalPlaceholdersCreated: number;
  totalRestored: number;
  requestsBlocked: number;
  avgProcessingTimeMs: number;
  categoryCounts: Record<string, number>;
  recentTimeline: Array<{
    label: string;
    requests: number;
    masked: number;
  }>;
  hasDemoData: boolean;
}

export interface PublicGatewayConfig {
  mockMode: boolean;
  upstreamConfigured: boolean;
  authRequired: boolean;
  restoreCategories: DetectionCategory[];
  streamingSupported: boolean;
  maxBodyBytes: number;
  upstreamTimeoutMs: number;
  secretCategories: SecretCategory[];
}
