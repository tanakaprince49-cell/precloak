import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createPrecloakApp } from '../serverApp.ts';
import { ApiKeyStore, apiKeyStore } from '../src/lib/precloak/apiKeys.ts';
import {
  buildPersonalPolicy,
  createDefaultPersonalSettings,
  restorePersonalText,
  scanBlocklist,
  shieldText,
} from '../src/lib/personal/engine.ts';
import type { DetectionCategory } from '../src/lib/precloak/types.ts';
import type { MaskStyle, PersonalSettings } from '../src/lib/personal/types.ts';

function settingsWith(patch: Partial<PersonalSettings> = {}, style: MaskStyle = 'token'): PersonalSettings {
  const base = createDefaultPersonalSettings();
  return {
    ...base,
    ...patch,
    style,
    rules: { ...base.rules, ...(patch.rules ?? {}) },
  };
}

/**
 * Synthetic, non-functional fixture. It is assembled at runtime so repository
 * push protection does not mistake a test value for a real Stripe credential —
 * it matches Stripe's key *shape* only, and nothing here is a live secret.
 */
const FAKE_STRIPE_KEY = ['sk', 'test', '51FakeFixtureValue000001'].join('_');

describe('Precloak Personal — masking engine', () => {
  it('masks secrets and personal data, and never leaks the raw value', () => {
    const text = `Contact maria.duarte@example.com about the refund. Card key: ${FAKE_STRIPE_KEY}.`;
    const result = shieldText(text, settingsWith());

    expect(result.maskedText).not.toContain('maria.duarte@example.com');
    expect(result.maskedText).not.toContain(FAKE_STRIPE_KEY);
    expect(result.maskedText).toMatch(/\[PC_EMAIL_1_[A-F0-9]{6}\]/);
    expect(result.unique).toBe(2);
    expect(result.total).toBe(2);
    expect(result.counts.secrets).toBe(1);
    expect(result.counts.personal).toBe(1);
  });

  it('reuses one placeholder for a repeated value inside a session', () => {
    const text = 'Write to sam@example.com. Later, follow up with sam@example.com again.';
    const result = shieldText(text, settingsWith());

    expect(result.total).toBe(2);
    expect(result.unique).toBe(1);
    expect(result.matches[0].occurrences).toBe(2);
    const tokens = result.maskedText.match(/\[PC_EMAIL_1_[A-F0-9]{6}\]/g) ?? [];
    expect(tokens).toHaveLength(2);
    expect(new Set(tokens).size).toBe(1);
  });

  it('produces realistic surrogates that round-trip through restore', () => {
    const email = 'john.smith@example.com';
    const result = shieldText(`Reach me at ${email} please.`, settingsWith({}, 'surrogate'));

    expect(result.maskedText).not.toContain(email);
    expect(result.maskedText).toMatch(/@example\.com/);

    const restored = restorePersonalText(result.maskedText, result.entries, ['email']);
    expect(restored.restoredText).toBe(`Reach me at ${email} please.`);
    expect(restored.restored).toBe(1);
  });

  it('supports blackout redaction while keeping tokens restorable', () => {
    const email = 'zoe.haddad@example.com';
    const result = shieldText(`Mail ${email}.`, settingsWith({}, 'redact'));

    expect(result.maskedText).not.toContain(email);
    expect(result.maskedText).toContain('█');
    expect(restorePersonalText(result.maskedText, result.entries, ['email']).restoredText).toContain(email);
  });

  it('never restores secrets, even when a caller asks for them', () => {
    const secret = ['ghp', 'EXAMPLEpersonalFakeToken1234567890'].join('_');
    const result = shieldText(`token=${secret}`, settingsWith());
    expect(result.counts.secrets).toBe(1);

    const restored = restorePersonalText(
      result.maskedText,
      result.entries,
      ['github_token', 'api_key', 'email'] as DetectionCategory[]
    );

    expect(restored.restored).toBe(0);
    expect(restored.skipped).toBe(1);
    expect(restored.restoredText).not.toContain(secret);
  });

  it('only restores placeholders from the selected session', () => {
    const result = shieldText('Mail me at kim@example.com', settingsWith());
    const restored = restorePersonalText(
      'Sure — I noted [PC_EMAIL_9_ABCDEF] and [PC_EMAIL_1_FFFFFF] for you.',
      result.entries,
      ['email']
    );

    expect(restored.restored).toBe(0);
    // Both tokens are placeholder-shaped but were never issued by this session.
    expect(restored.unknown).toBe(2);
    expect(restored.restoredText).toContain('[PC_EMAIL_9_ABCDEF]');
    expect(restored.restoredText).not.toContain('kim@example.com');
  });

  it('masks configured names, identifiers, and custom phrases', () => {
    const settings = settingsWith({
      rules: {
        ...createDefaultPersonalSettings().rules,
        names: ['Thabo Ncube'],
        identifiers: ['LSE-2026-8842'],
        customTerms: ['Blackbird Programme'],
      },
    });
    const result = shieldText(
      'Thabo Ncube signed LSE-2026-8842 under the Blackbird Programme.',
      settings
    );

    expect(result.maskedText).not.toContain('Thabo Ncube');
    expect(result.maskedText).not.toContain('LSE-2026-8842');
    expect(result.maskedText).not.toContain('Blackbird Programme');
    expect(result.counts.custom).toBe(1);
    expect(result.counts.personal).toBe(2);
  });

  it('honours disabled categories', () => {
    const settings = settingsWith({
      rules: {
        ...createDefaultPersonalSettings().rules,
        enabledCategories: {
          ...createDefaultPersonalSettings().rules.enabledCategories,
          email: false,
        },
      },
    });
    const result = shieldText('Mail me at kim@example.com', settings);
    expect(result.total).toBe(0);
    expect(result.maskedText).toBe('Mail me at kim@example.com');
  });

  it('detects emergency-blocked terms case-insensitively', () => {
    expect(scanBlocklist('the Project Blackbird deck', ['project blackbird'])).toEqual([
      { term: 'project blackbird', count: 1 },
    ]);
    expect(scanBlocklist('nothing here', ['project blackbird'])).toEqual([]);

    const settings = settingsWith({
      rules: {
        ...createDefaultPersonalSettings().rules,
        blocklist: ['Project Blackbird'],
      },
    });
    const result = shieldText('Send the PROJECT BLACKBIRD deck', settings);
    expect(result.blocked).toHaveLength(1);
    expect(result.blocked[0].count).toBe(1);
  });

  it('builds a shared detector policy that rejects unsafe custom terms', () => {
    const policy = buildPersonalPolicy({
      ...createDefaultPersonalSettings().rules,
      customTerms: ['Acme Corp', 'x'],
    });
    // Single-character terms are dropped rather than compiled into a broad regex.
    expect(policy.customRules).toHaveLength(1);
    expect(policy.customRules[0].pattern).toBe('\\bAcme Corp\\b');
  });

  it('returns an empty result for empty input', () => {
    const result = shieldText('', settingsWith());
    expect(result.total).toBe(0);
    expect(result.maskedText).toBe('');
    expect(result.entries).toEqual([]);
  });
});

describe('Precloak for Developers — API key store', () => {
  it('issues a key once, stores only a digest, and authenticates it', () => {
    const store = new ApiKeyStore();
    const issued = store.issue('ci-pipeline', ['scan', 'chat']);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.value.secret).toMatch(/^pc_live_[a-f0-9]{32}$/);
    const listed = store.list();
    expect(listed).toHaveLength(1);
    // The raw secret and digest never leave the store.
    expect(JSON.stringify(listed)).not.toContain(issued.value.secret);
    expect(JSON.stringify(listed)).not.toContain('hash');

    expect(store.authenticate(issued.value.secret, 'scan')).not.toBeNull();
    expect(store.authenticate(issued.value.secret, 'chat')).not.toBeNull();
    expect(store.authenticate(`${issued.value.secret}x`, 'scan')).toBeNull();
    expect(store.authenticate('pc_live_deadbeef', 'scan')).toBeNull();
  });

  it('enforces scopes and revocation', () => {
    const store = new ApiKeyStore();
    const issued = store.issue('scan-only', ['scan']);
    if (!issued.ok) throw new Error('issue failed');

    expect(store.authenticate(issued.value.secret, 'scan')).not.toBeNull();
    expect(store.authenticate(issued.value.secret, 'chat')).toBeNull();

    expect(store.revoke(issued.value.key.id)).toBe(true);
    expect(store.revoke(issued.value.key.id)).toBe(false);
    expect(store.authenticate(issued.value.secret, 'scan')).toBeNull();
    expect(store.activeCount()).toBe(0);
  });

  it('caps the number of active keys', () => {
    const store = new ApiKeyStore();
    for (let i = 0; i < 20; i += 1) {
      expect(store.issue(`key-${i}`).ok).toBe(true);
    }
    const overflow = store.issue('one-too-many');
    expect(overflow.ok).toBe(false);
  });
});

describe('Precloak for Developers — issued-key authentication over HTTP', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createPrecloakApp({ mockMode: true, restoreCategories: [] });
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    apiKeyStore.reset();
  });

  afterAll(async () => {
    apiKeyStore.reset();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  });

  it('locks the gateway as soon as a key exists, and accepts that key', async () => {
    const openHealth = await (await fetch(`${baseUrl}/api/health`)).json();
    expect(openHealth.auth_required).toBe(false);

    const created = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'integration-test', scopes: ['scan', 'chat'] }),
    });
    expect(created.status).toBe(201);
    const { secret, key } = (await created.json()) as { secret: string; key: { id: string } };
    expect(secret).toMatch(/^pc_live_/);

    const lockedHealth = await (await fetch(`${baseUrl}/api/health`)).json();
    expect(lockedHealth.auth_required).toBe(true);
    expect(lockedHealth.issued_keys).toBe(1);

    const unauthenticated = await fetch(`${baseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'mail me at kim@example.com' }),
    });
    expect(unauthenticated.status).toBe(401);

    const authenticated = await fetch(`${baseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ text: 'mail me at kim@example.com' }),
    });
    expect(authenticated.status).toBe(200);
    const scan = (await authenticated.json()) as { masked_count: number; categories: string[] };
    expect(scan.masked_count).toBe(1);
    expect(scan.categories).toContain('email');

    // The key list stays redacted.
    const list = await (await fetch(`${baseUrl}/api/keys`)).text();
    expect(list).not.toContain(secret);

    const revoked = await fetch(`${baseUrl}/api/keys/${key.id}`, { method: 'DELETE' });
    expect(revoked.status).toBe(200);

    const afterRevoke = await fetch(`${baseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ text: 'mail me at kim@example.com' }),
    });
    // No active keys and no env key left => gateway returns to open local mode.
    expect(afterRevoke.status).toBe(200);
  });

  it('rejects a key that does not cover the requested scope', async () => {
    const created = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'scan-only', scopes: ['scan'] }),
    });
    const { secret } = (await created.json()) as { secret: string };

    const scan = await fetch(`${baseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': secret },
      body: JSON.stringify({ text: 'hello' }),
    });
    expect(scan.status).toBe(200);

    const chat = await fetch(`${baseUrl}/api/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': secret },
      body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect(chat.status).toBe(401);
  });
});
