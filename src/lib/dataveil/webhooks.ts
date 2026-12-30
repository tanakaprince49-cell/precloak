import crypto from 'node:crypto';
import { isSecretCategory } from './patterns.ts';
import { validateUpstreamBaseUrl } from './ssrf.ts';
import type { DetectionCategory } from './types.ts';

export type AlertSeverity = 'critical' | 'high';

export const CRITICAL_CATEGORIES: ReadonlySet<DetectionCategory> = new Set([
  'private_key',
  'aws_access_key',
  'github_token',
  'stripe_key',
  'slack_token',
]);

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  /** Stored strictly server-side; never returned in API responses. */
  signingSecret: string;
  enabled: boolean;
  minSeverity: AlertSeverity;
  categories: DetectionCategory[];
  triggerOnScan: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Public-safe DTO exposed to dashboard UI (omits signingSecret). */
export interface PublicWebhookConfig {
  id: string;
  name: string;
  url: string;
  hasSecret: boolean;
  enabled: boolean;
  minSeverity: AlertSeverity;
  categories: DetectionCategory[];
  triggerOnScan: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlertPayload {
  event: 'dataveil.high_severity_intercepted' | 'dataveil.test_alert';
  alert_id: string;
  request_id: string;
  timestamp: string;
  severity: AlertSeverity;
  mode: 'mock' | 'upstream' | 'scan' | 'test';
  categories_detected: DetectionCategory[];
  high_severity_categories: DetectionCategory[];
  masked_count: number;
  summary: string;
  privacy_notice: string;
}

export interface WebhookDeliveryRecord {
  deliveryId: string;
  alertId: string;
  webhookId: string;
  webhookName: string;
  requestId: string;
  timestamp: string;
  severity: AlertSeverity;
  categories: DetectionCategory[];
  maskedCount: number;
  deliveryType: 'live' | 'simulated';
  status: 'delivered' | 'failed' | 'blocked';
  httpStatus: number | null;
  durationMs: number;
  errorMessage?: string;
}

const MAX_DELIVERIES = 150;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 5_000;

export function getHighSeverityCategories(categories: DetectionCategory[]): DetectionCategory[] {
  return Array.from(new Set(categories.filter((c) => isSecretCategory(c))));
}

export function classifySeverity(highSeverityCategories: DetectionCategory[]): AlertSeverity | null {
  if (highSeverityCategories.length === 0) return null;
  if (highSeverityCategories.some((c) => CRITICAL_CATEGORIES.has(c))) {
    return 'critical';
  }
  return 'high';
}

export function meetsSeverityThreshold(actual: AlertSeverity, minimum: AlertSeverity): boolean {
  if (minimum === 'high') return true;
  return actual === 'critical';
}

export function signWebhookPayload(body: string, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

export function buildAlertPayload(input: {
  event: AlertPayload['event'];
  requestId: string;
  severity: AlertSeverity;
  mode: AlertPayload['mode'];
  categories: DetectionCategory[];
  highSeverityCategories: DetectionCategory[];
  maskedCount: number;
}): AlertPayload {
  const alertId = `dva_${crypto.randomBytes(6).toString('hex')}`;
  const catList = input.highSeverityCategories.join(', ') || 'none';
  return {
    event: input.event,
    alert_id: alertId,
    request_id: input.requestId,
    timestamp: new Date().toISOString(),
    severity: input.severity,
    mode: input.mode,
    categories_detected: Array.from(new Set(input.categories)),
    high_severity_categories: Array.from(new Set(input.highSeverityCategories)),
    masked_count: input.maskedCount,
    summary:
      input.event === 'dataveil.test_alert'
        ? 'Simulated test alert dispatched from DataVeil. Zero sensitive values included.'
        : `DataVeil intercepted ${input.maskedCount} sensitive value(s) including high-severity categories: ${catList}.`,
    privacy_notice:
      'Redacted alert metadata only. Raw prompts, AI responses, and matched values are never transmitted.',
  };
}

function toPublicWebhook(cfg: WebhookConfig): PublicWebhookConfig {
  return {
    id: cfg.id,
    name: cfg.name,
    url: cfg.url,
    hasSecret: cfg.signingSecret.length > 0,
    enabled: cfg.enabled,
    minSeverity: cfg.minSeverity,
    categories: [...cfg.categories],
    triggerOnScan: cfg.triggerOnScan,
    createdAt: cfg.createdAt,
    updatedAt: cfg.updatedAt,
  };
}

/**
 * In-memory webhook configuration and safe delivery log registry.
 * Stores signing secrets strictly server-side and never includes raw content.
 */
class WebhookAlertManager {
  private webhooks: WebhookConfig[] = [];
  private deliveries: WebhookDeliveryRecord[] = [];
  private envWebhookInitialized = false;

  constructor() {
    this.ensureEnvWebhook();
  }

  private ensureEnvWebhook() {
    if (this.envWebhookInitialized) return;
    this.envWebhookInitialized = true;
    const url = (process.env.DATAVEIL_ALERT_WEBHOOK_URL ?? '').trim();
    if (!url) return;
    const check = validateUpstreamBaseUrl(url);
    if (!check.ok) return;

    const now = new Date().toISOString();
    this.webhooks.push({
      id: 'wh-env-default',
      name: 'Environment Alert Webhook',
      url: check.url.toString(),
      signingSecret: (process.env.DATAVEIL_ALERT_WEBHOOK_SECRET ?? '').trim(),
      enabled: true,
      minSeverity: 'high',
      categories: [],
      triggerOnScan: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  listWebhooks(): PublicWebhookConfig[] {
    this.ensureEnvWebhook();
    return this.webhooks.map(toPublicWebhook);
  }

  getWebhookInternal(id: string): WebhookConfig | undefined {
    this.ensureEnvWebhook();
    return this.webhooks.find((w) => w.id === id);
  }

  createWebhook(input: {
    name: string;
    url: string;
    signingSecret?: string;
    enabled?: boolean;
    minSeverity?: AlertSeverity;
    categories?: DetectionCategory[];
    triggerOnScan?: boolean;
  }): PublicWebhookConfig {
    const now = new Date().toISOString();
    const webhook: WebhookConfig = {
      id: `wh-${crypto.randomBytes(4).toString('hex')}`,
      name: input.name,
      url: input.url,
      signingSecret: (input.signingSecret ?? '').trim(),
      enabled: input.enabled ?? true,
      minSeverity: input.minSeverity ?? 'high',
      categories: (input.categories ?? []).filter((c) => isSecretCategory(c)),
      triggerOnScan: input.triggerOnScan ?? false,
      createdAt: now,
      updatedAt: now,
    };
    this.webhooks.unshift(webhook);
    return toPublicWebhook(webhook);
  }

  updateWebhook(
    id: string,
    patch: {
      name?: string;
      url?: string;
      signingSecret?: string;
      enabled?: boolean;
      minSeverity?: AlertSeverity;
      categories?: DetectionCategory[];
      triggerOnScan?: boolean;
    }
  ): PublicWebhookConfig | null {
    const target = this.webhooks.find((w) => w.id === id);
    if (!target) return null;

    if (patch.name !== undefined) target.name = patch.name;
    if (patch.url !== undefined) target.url = patch.url;
    if (patch.signingSecret !== undefined) target.signingSecret = patch.signingSecret.trim();
    if (patch.enabled !== undefined) target.enabled = patch.enabled;
    if (patch.minSeverity !== undefined) target.minSeverity = patch.minSeverity;
    if (patch.categories !== undefined) {
      target.categories = patch.categories.filter((c) => isSecretCategory(c));
    }
    if (patch.triggerOnScan !== undefined) target.triggerOnScan = patch.triggerOnScan;
    target.updatedAt = new Date().toISOString();

    return toPublicWebhook(target);
  }

  deleteWebhook(id: string): boolean {
    const before = this.webhooks.length;
    this.webhooks = this.webhooks.filter((w) => w.id !== id);
    return this.webhooks.length < before;
  }

  listDeliveries(limit = 100): WebhookDeliveryRecord[] {
    return this.deliveries.slice(0, limit).map((d) => ({
      ...d,
      categories: [...d.categories],
    }));
  }

  private recordDelivery(record: WebhookDeliveryRecord) {
    this.deliveries.unshift(record);
    if (this.deliveries.length > MAX_DELIVERIES) {
      this.deliveries.length = MAX_DELIVERIES;
    }
  }

  async sendToWebhook(
    webhook: WebhookConfig,
    payload: AlertPayload,
    options?: { dryRun?: boolean; timeoutMs?: number }
  ): Promise<WebhookDeliveryRecord> {
    const startNs = process.hrtime.bigint();
    const deliveryId = `dvl_${crypto.randomBytes(5).toString('hex')}`;
    const dryRun = options?.dryRun ?? false;

    if (dryRun) {
      const durationMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1_000_000) * 100) / 100;
      const record: WebhookDeliveryRecord = {
        deliveryId,
        alertId: payload.alert_id,
        webhookId: webhook.id,
        webhookName: webhook.name,
        requestId: payload.request_id,
        timestamp: payload.timestamp,
        severity: payload.severity,
        categories: payload.high_severity_categories,
        maskedCount: payload.masked_count,
        deliveryType: 'simulated',
        status: 'delivered',
        httpStatus: 200,
        durationMs,
      };
      this.recordDelivery(record);
      return record;
    }

    // Re-validate URL against SSRF guard on every outbound dispatch
    const urlCheck = validateUpstreamBaseUrl(webhook.url);
    if (!urlCheck.ok) {
      const durationMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1_000_000) * 100) / 100;
      const record: WebhookDeliveryRecord = {
        deliveryId,
        alertId: payload.alert_id,
        webhookId: webhook.id,
        webhookName: webhook.name,
        requestId: payload.request_id,
        timestamp: payload.timestamp,
        severity: payload.severity,
        categories: payload.high_severity_categories,
        maskedCount: payload.masked_count,
        deliveryType: 'live',
        status: 'blocked',
        httpStatus: null,
        durationMs,
        errorMessage: urlCheck.reason,
      };
      this.recordDelivery(record);
      return record;
    }

    const body = JSON.stringify(payload);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'DataVeil-Alert-Webhook/1.0',
      'X-DataVeil-Alert-Id': payload.alert_id,
      'X-DataVeil-Event': payload.event,
      'X-DataVeil-Severity': payload.severity,
    };

    if (webhook.signingSecret) {
      headers['X-DataVeil-Signature'] = signWebhookPayload(body, webhook.signingSecret);
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      options?.timeoutMs ?? DEFAULT_WEBHOOK_TIMEOUT_MS
    );

    try {
      const response = await fetch(urlCheck.url.toString(), {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      const durationMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1_000_000) * 100) / 100;
      const record: WebhookDeliveryRecord = {
        deliveryId,
        alertId: payload.alert_id,
        webhookId: webhook.id,
        webhookName: webhook.name,
        requestId: payload.request_id,
        timestamp: payload.timestamp,
        severity: payload.severity,
        categories: payload.high_severity_categories,
        maskedCount: payload.masked_count,
        deliveryType: 'live',
        status: response.ok ? 'delivered' : 'failed',
        httpStatus: response.status,
        durationMs,
        ...(response.ok ? {} : { errorMessage: `Receiver responded with HTTP ${response.status}` }),
      };
      this.recordDelivery(record);
      return record;
    } catch (err) {
      const durationMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1_000_000) * 100) / 100;
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const record: WebhookDeliveryRecord = {
        deliveryId,
        alertId: payload.alert_id,
        webhookId: webhook.id,
        webhookName: webhook.name,
        requestId: payload.request_id,
        timestamp: payload.timestamp,
        severity: payload.severity,
        categories: payload.high_severity_categories,
        maskedCount: payload.masked_count,
        deliveryType: 'live',
        status: 'failed',
        httpStatus: null,
        durationMs,
        errorMessage: isTimeout ? 'Webhook delivery timed out.' : 'Unable to reach webhook endpoint.',
      };
      this.recordDelivery(record);
      return record;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Evaluates all enabled webhooks and dispatches redacted alerts whenever
   * high-severity secret categories are intercepted.
   */
  async dispatchForIntercept(input: {
    requestId: string;
    mode: 'mock' | 'upstream' | 'scan';
    categories: DetectionCategory[];
    maskedCount: number;
    dryRun?: boolean;
  }): Promise<WebhookDeliveryRecord[]> {
    this.ensureEnvWebhook();
    const highCats = getHighSeverityCategories(input.categories);
    const severity = classifySeverity(highCats);
    if (!severity || input.maskedCount <= 0) {
      return [];
    }

    const matching = this.webhooks.filter((wh) => {
      if (!wh.enabled) return false;
      if (input.mode === 'scan' && !wh.triggerOnScan) return false;
      if (!meetsSeverityThreshold(severity, wh.minSeverity)) return false;
      if (wh.categories.length > 0 && !highCats.some((c) => wh.categories.includes(c))) {
        return false;
      }
      return true;
    });

    if (matching.length === 0) return [];

    const payload = buildAlertPayload({
      event: 'dataveil.high_severity_intercepted',
      requestId: input.requestId,
      severity,
      mode: input.mode,
      categories: input.categories,
      highSeverityCategories: highCats,
      maskedCount: input.maskedCount,
    });

    return Promise.all(
      matching.map((wh) => this.sendToWebhook(wh, payload, { dryRun: optionsDryRun(input.dryRun) }))
    );
  }
}

function optionsDryRun(flag?: boolean): boolean {
  return Boolean(flag);
}

export const webhookManager = new WebhookAlertManager();
