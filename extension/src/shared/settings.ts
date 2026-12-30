/**
 * Extension settings.
 *
 * The shape is deliberately identical to Precloak Personal's settings so the
 * same masking engine and the same mental model apply everywhere. Settings are
 * stored under a single versioned key and sanitised on read, because storage is
 * user-editable and must never crash the content script.
 */

import { createDefaultPersonalSettings } from '../../../src/lib/personal/engine.ts';
import type { DetectionCategory, PhoneRegion } from '../../../src/lib/precloak/types.ts';
import type { MaskStyle, PersonalRules, PersonalSettings } from '../../../src/lib/personal/types.ts';
import { RESTORABLE_CATEGORIES } from '../../../src/lib/personal/types.ts';
import { getValue, setValue } from './storage.ts';

export const SETTINGS_KEY = 'pc.settings.v1';

export const MASK_STYLES: Array<{ id: MaskStyle; label: string; sample: string }> = [
  { id: 'token', label: 'Token', sample: '[PC_EMAIL_1_9F3A2B]' },
  { id: 'surrogate', label: 'Surrogate', sample: 'ava.chen@example.com' },
  { id: 'redact', label: 'Redact', sample: '[██████████ EMAIL#1]' },
];

function asStringArray(value: unknown, minLength: number, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length >= minLength)
    .slice(0, maxItems);
}

export function sanitizeSettings(raw: unknown): PersonalSettings {
  const base = createDefaultPersonalSettings();
  // The extension always stores on-device, so vaultMode is pinned rather than
  // inherited from the personal-app default.
  if (!raw || typeof raw !== 'object') return { ...base, vaultMode: 'device' };
  const input = raw as Partial<PersonalSettings>;

  const style: MaskStyle =
    input.style === 'surrogate' || input.style === 'redact' || input.style === 'token'
      ? input.style
      : base.style;

  const rules: PersonalRules = {
    ...base.rules,
    ...(input.rules ?? {}),
    enabledCategories: {
      ...base.rules.enabledCategories,
      ...(input.rules?.enabledCategories ?? {}),
    } as Record<DetectionCategory, boolean>,
    phoneRegion: (['ALL', 'US', 'UK', 'INTL'] as PhoneRegion[]).includes(
      input.rules?.phoneRegion as PhoneRegion
    )
      ? (input.rules?.phoneRegion as PhoneRegion)
      : base.rules.phoneRegion,
    names: asStringArray(input.rules?.names, 2, 200),
    identifiers: asStringArray(input.rules?.identifiers, 3, 200),
    customTerms: asStringArray(input.rules?.customTerms, 2, 200),
    blocklist: asStringArray(input.rules?.blocklist, 2, 200),
  };

  const restoreCategories = Array.isArray(input.restoreCategories)
    ? (input.restoreCategories.filter((c) => RESTORABLE_CATEGORIES.includes(c)) as DetectionCategory[])
    : base.restoreCategories;

  return {
    style,
    rules,
    restoreCategories,
    vaultMode: 'device',
  };
}

export async function loadSettings(): Promise<PersonalSettings> {
  return sanitizeSettings(await getValue<unknown>(SETTINGS_KEY, null));
}

export async function saveSettings(settings: PersonalSettings): Promise<void> {
  await setValue(SETTINGS_KEY, settings);
}

export function defaultSettings(): PersonalSettings {
  return createDefaultPersonalSettings();
}
