import { createDefaultPolicyConfig, isSecretCategory } from './patterns.ts';
import type {
  ActivityEvent,
  CustomRule,
  DetectionCategory,
  DetectionPolicyConfig,
  GatewayStats,
  PhoneRegion,
} from './types.ts';

const MAX_ACTIVITY_EVENTS = 250;

/**
 * In-memory MVP store for rules and safe request metadata.
 *
 * Security invariants:
 * - Stores ZERO raw prompts, raw AI responses, or detected sensitive values.
 * - Clearly tags seeded demo entries with `isDemo: true` so the UI never
 *   misrepresents demo metrics as production usage.
 */
class DataVeilStore {
  private policy: DetectionPolicyConfig;
  private events: ActivityEvent[];

  constructor() {
    this.policy = createDefaultPolicyConfig();
    this.events = [];
  }

  getPolicy(): DetectionPolicyConfig {
    return {
      enabledCategories: { ...this.policy.enabledCategories },
      phoneRegion: this.policy.phoneRegion,
      configuredNames: [...this.policy.configuredNames],
      configuredIdentifiers: [...this.policy.configuredIdentifiers],
      customRules: this.policy.customRules.map((r) => ({ ...r })),
    };
  }

  updatePolicy(patch: {
    enabledCategories?: Partial<Record<DetectionCategory, boolean>>;
    phoneRegion?: PhoneRegion;
    configuredNames?: string[];
    configuredIdentifiers?: string[];
  }): DetectionPolicyConfig {
    if (patch.enabledCategories) {
      for (const [key, value] of Object.entries(patch.enabledCategories)) {
        if (typeof value === 'boolean' && key in this.policy.enabledCategories) {
          this.policy.enabledCategories[key as DetectionCategory] = value;
        }
      }
    }
    if (patch.phoneRegion) {
      this.policy.phoneRegion = patch.phoneRegion;
    }
    if (patch.configuredNames) {
      this.policy.configuredNames = Array.from(new Set(patch.configuredNames.map((n) => n.trim()).filter(Boolean)));
    }
    if (patch.configuredIdentifiers) {
      this.policy.configuredIdentifiers = Array.from(
        new Set(patch.configuredIdentifiers.map((id) => id.trim()).filter(Boolean))
      );
    }
    return this.getPolicy();
  }

  addCustomRule(rule: CustomRule): CustomRule {
    this.policy.customRules.unshift(rule);
    return { ...rule };
  }

  updateCustomRule(id: string, patch: Partial<Omit<CustomRule, 'id' | 'createdAt'>>): CustomRule | null {
    const idx = this.policy.customRules.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const updated: CustomRule = {
      ...this.policy.customRules[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.policy.customRules[idx] = updated;
    return { ...updated };
  }

  deleteCustomRule(id: string): boolean {
    const before = this.policy.customRules.length;
    this.policy.customRules = this.policy.customRules.filter((r) => r.id !== id);
    return this.policy.customRules.length < before;
  }

  /**
   * Records safe request metadata only. Raw content fields do not exist on ActivityEvent.
   */
  recordEvent(event: Omit<ActivityEvent, 'isDemo'>): ActivityEvent {
    const safeEvent: ActivityEvent = {
      requestId: event.requestId,
      timestamp: event.timestamp,
      maskedCount: Math.max(0, event.maskedCount),
      restoredCount: Math.max(0, event.restoredCount),
      categories: Array.from(new Set(event.categories)),
      processingTimeMs: Math.round(event.processingTimeMs * 100) / 100,
      status: event.status,
      mode: event.mode,
      model: event.model,
      isDemo: false,
      httpStatus: event.httpStatus,
      note: event.note,
    };
    this.events.unshift(safeEvent);
    if (this.events.length > MAX_ACTIVITY_EVENTS) {
      this.events.length = MAX_ACTIVITY_EVENTS;
    }
    return safeEvent;
  }

  getEvents(limit = 100): ActivityEvent[] {
    return this.events.slice(0, limit).map((e) => ({
      ...e,
      categories: [...e.categories],
    }));
  }

  clearDemoEvents(): void {
    this.events = this.events.filter((e) => !e.isDemo);
  }

  getStats(): GatewayStats {
    let liveRequests = 0;
    let demoRequests = 0;
    let totalValuesDetected = 0;
    let totalRestored = 0;
    let requestsBlocked = 0;
    let totalTime = 0;
    const categoryCounts: Record<string, number> = {};

    for (const ev of this.events) {
      if (ev.isDemo) demoRequests += 1;
      else liveRequests += 1;

      totalValuesDetected += ev.maskedCount;
      totalRestored += ev.restoredCount;
      if (ev.status === 'blocked') requestsBlocked += 1;
      totalTime += ev.processingTimeMs;

      for (const cat of ev.categories) {
        categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
      }
    }

    // Build 6 clean time buckets for the Overview chart
    const bucketLabels = ['2h+ ago', '90m ago', '60m ago', '30m ago', '15m ago', 'Now'];
    const now = Date.now();
    const recentTimeline = bucketLabels.map((label) => ({ label, requests: 0, masked: 0 }));

    for (const ev of this.events) {
      const ageMin = (now - new Date(ev.timestamp).getTime()) / 60_000;
      let idx = 5;
      if (ageMin > 110) idx = 0;
      else if (ageMin > 75) idx = 1;
      else if (ageMin > 45) idx = 2;
      else if (ageMin > 22) idx = 3;
      else if (ageMin > 10) idx = 4;
      recentTimeline[idx].requests += 1;
      recentTimeline[idx].masked += ev.maskedCount;
    }

    return {
      totalRequests: this.events.length,
      liveRequests,
      demoRequests,
      totalValuesDetected,
      totalPlaceholdersCreated: totalValuesDetected,
      totalRestored,
      requestsBlocked,
      avgProcessingTimeMs: this.events.length > 0 ? Math.round((totalTime / this.events.length) * 100) / 100 : 0,
      categoryCounts,
      recentTimeline,
      hasDemoData: demoRequests > 0,
    };
  }
}

export const gatewayStore = new DataVeilStore();

/**
 * Parses DATAVEIL_RESTORE_CATEGORIES env variable safely, strictly dropping any
 * secret categories so secrets can never be restored by default env config.
 */
export function parseEnvRestoreCategories(rawValue: string | undefined): DetectionCategory[] {
  if (!rawValue || rawValue.trim().length === 0) {
    return [];
  }
  const valid = new Set<DetectionCategory>([
    'email',
    'phone',
    'person_name',
    'personal_id',
    'custom',
  ]);
  const out = new Set<DetectionCategory>();
  for (const part of rawValue.split(',')) {
    const trimmed = part.trim().toLowerCase() as DetectionCategory;
    if (trimmed && !isSecretCategory(trimmed) && valid.has(trimmed)) {
      out.add(trimmed);
    }
  }
  return Array.from(out);
}
