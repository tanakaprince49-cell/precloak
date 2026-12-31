import crypto from 'node:crypto';
import { isSecretCategory } from './patterns.ts';
import type { DetectionCategory } from './types.ts';

/**
 * Issued gateway credentials for Precloak for Developers.
 *
 * Security invariants:
 * - Raw key material is returned exactly once, at creation, and never stored.
 *   Only a SHA-256 digest is kept in memory.
 * - Comparison is constant-time over digests, so neither length nor prefix
 *   timing leaks whether a guess was close.
 * - Revocation is immediate and permanent for the process lifetime.
 * - Keys carry a scope allowlist, an environment, an optional per-key policy,
 *   and usage counters that feed the dashboard without ever recording prompt
 *   content.
 */

export type ApiKeyScope = 'scan' | 'chat';
export const API_KEY_SCOPES: ApiKeyScope[] = ['scan', 'chat'];

/** `test` keys are for staging; `live` keys are what production carries. */
export type KeyEnvironment = 'test' | 'live';
export const KEY_ENVIRONMENTS: KeyEnvironment[] = ['test', 'live'];

/**
 * Per-key policy. Merged on top of the operator policy, so a key can tighten
 * (or widen, if the operator allows it) the categories its traffic is scanned
 * for, and pick its own default restore allowlist.
 *
 * Secrets are never restorable regardless of what a key asks for.
 */
export interface KeyPolicy {
  /** Category overrides. Omitted categories inherit the operator policy. */
  enabledCategories?: Partial<Record<DetectionCategory, boolean>>;
  /** Default restoration allowlist for this key. Secret categories are ignored. */
  restoreCategories?: DetectionCategory[];
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
  requestCount: number;
  revokedAt: string | null;
  scopes: ApiKeyScope[];
  environment: KeyEnvironment;
  policy: KeyPolicy;
  /** Owning customer account, when the key was issued from the portal. */
  accountId?: string;
}

/** Dashboard-safe view. Never includes the digest or the raw secret. */
export interface PublicApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  requestCount: number;
  revoked: boolean;
  status: 'active' | 'revoked';
  scopes: ApiKeyScope[];
  environment: KeyEnvironment;
  policy: KeyPolicy;
  accountId?: string;
}

export interface IssuedApiKey {
  key: PublicApiKey;
  secret: string;
}

export interface IssueOptions {
  environment?: KeyEnvironment;
  policy?: KeyPolicy;
  accountId?: string;
}

const MAX_KEYS = 20;

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function toPublic(record: ApiKeyRecord): PublicApiKey {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt,
    requestCount: record.requestCount,
    revoked: record.revokedAt !== null,
    status: record.revokedAt !== null ? 'revoked' : 'active',
    scopes: [...record.scopes],
    environment: record.environment,
    ...(record.accountId ? { accountId: record.accountId } : {}),
    policy: {
      ...(record.policy.enabledCategories ? { enabledCategories: { ...record.policy.enabledCategories } } : {}),
      ...(record.policy.restoreCategories ? { restoreCategories: [...record.policy.restoreCategories] } : {}),
    },
  };
}

export class ApiKeyStore {
  private keys: ApiKeyRecord[] = [];

  /** Issues a new key. The raw secret is present only in this return value. */
  issue(
    name: string,
    scopes: ApiKeyScope[] = API_KEY_SCOPES,
    options: IssueOptions = {}
  ): { ok: true; value: IssuedApiKey } | { ok: false; error: string } {
    const active = this.keys.filter((k) => k.revokedAt === null);
    if (active.length >= MAX_KEYS) {
      return { ok: false, error: `Key limit reached (${MAX_KEYS} active keys). Revoke one first.` };
    }

    const environment: KeyEnvironment = options.environment === 'test' ? 'test' : 'live';
    const cleanName = name.trim().slice(0, 80) || 'Untitled key';
    const raw = `pc_${environment}_${crypto.randomBytes(16).toString('hex')}`;
    const record: ApiKeyRecord = {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: cleanName,
      prefix: raw.slice(0, environment.length + 11),
      hash: sha256(raw).toString('hex'),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      requestCount: 0,
      revokedAt: null,
      scopes: scopes.length > 0 ? [...scopes] : [...API_KEY_SCOPES],
      environment,
      policy: {},
      ...(options.accountId ? { accountId: options.accountId } : {}),
    };

    if (options.policy) {
      this.applyPolicy(record, options.policy);
    }

    this.keys.unshift(record);
    return { ok: true, value: { key: toPublic(record), secret: raw } };
  }

  list(): PublicApiKey[] {
    return this.keys.map(toPublic);
  }

  /** Replaces a key's policy. Returns the updated public view, or null if unknown. */
  setPolicy(id: string, policy: KeyPolicy): PublicApiKey | null {
    const record = this.keys.find((k) => k.id === id);
    if (!record) return null;
    record.policy = {};
    this.applyPolicy(record, policy);
    return toPublic(record);
  }

  private applyPolicy(record: ApiKeyRecord, policy: KeyPolicy): void {
    if (policy.enabledCategories && typeof policy.enabledCategories === 'object') {
      const entries = Object.entries(policy.enabledCategories).filter(([, value]) => typeof value === 'boolean');
      if (entries.length > 0) {
        record.policy.enabledCategories = Object.fromEntries(entries) as Partial<Record<DetectionCategory, boolean>>;
      }
    }
    if (Array.isArray(policy.restoreCategories)) {
      // Secrets are stripped at write time so stored state always matches
      // behaviour: a key can ask, but it can never actually restore a secret.
      record.policy.restoreCategories = Array.from(
        new Set(policy.restoreCategories.filter((category) => Boolean(category) && !isSecretCategory(category)))
      );
    }
  }

  /**
   * Re-creates a key from a browser mirror after the process forgot it.
   *
   * The client sends the secret it was given at creation time; only its digest is
   * stored here, exactly as `issue()` would have done. The id is preserved so the
   * mirror, the logs and the dashboard keep pointing at the same key.
   */
  restoreKey(input: {
    id: string;
    accountId: string;
    name: string;
    prefix: string;
    secret: string;
    environment?: KeyEnvironment;
    scopes?: ApiKeyScope[];
    createdAt?: string;
    requestCount?: number;
    lastUsedAt?: string | null;
  }): boolean {
    if (!input.id || !input.accountId || !input.secret) return false;

    const existing = this.keys.find((key) => key.id === input.id);
    if (existing) {
      // Already known: never overwrite a live record from client state.
      if (!existing.accountId) existing.accountId = input.accountId;
      return true;
    }

    const environment: KeyEnvironment = input.environment === 'test' ? 'test' : 'live';
    this.keys.push({
      id: input.id,
      name: (input.name || 'Restored key').trim().slice(0, 80),
      prefix: input.prefix || input.secret.slice(0, environment.length + 11),
      hash: sha256(input.secret).toString('hex'),
      createdAt: input.createdAt ?? new Date().toISOString(),
      lastUsedAt: input.lastUsedAt ?? null,
      requestCount: Math.max(0, Math.trunc(input.requestCount ?? 0)),
      revokedAt: null,
      scopes: input.scopes && input.scopes.length > 0 ? [...input.scopes] : [...API_KEY_SCOPES],
      environment,
      policy: {},
      accountId: input.accountId,
    });
    return true;
  }

  /** Keys owned by one account, newest first. */
  listForAccount(accountId: string): PublicApiKey[] {
    return this.keys.filter((key) => key.accountId === accountId).map(toPublic);
  }

  /** Binds an issued key to an account so its traffic can be billed. */
  assignAccount(id: string, accountId: string): boolean {
    const record = this.keys.find((key) => key.id === id);
    if (!record) return false;
    record.accountId = accountId;
    return true;
  }

  /** An account's own active-key count, used to enforce per-account limits. */
  activeCountForAccount(accountId: string): number {
    return this.keys.filter((key) => key.accountId === accountId && key.revokedAt === null).length;
  }

  /** True when the key exists and belongs to the given account. */
  ownedBy(id: string, accountId: string): boolean {
    const record = this.keys.find((key) => key.id === id);
    return Boolean(record && record.accountId === accountId);
  }

  revoke(id: string): boolean {
    const record = this.keys.find((k) => k.id === id);
    if (!record || record.revokedAt !== null) return false;
    record.revokedAt = new Date().toISOString();
    return true;
  }

  activeCount(): number {
    return this.keys.filter((k) => k.revokedAt === null).length;
  }

  /**
   * Verifies a presented secret. Returns the matching record (which carries the
   * per-key policy), or null when the key is unknown, revoked, or out of scope.
   */
  authenticate(secret: string, scope?: ApiKeyScope): ApiKeyRecord | null {
    if (!secret || typeof secret !== 'string') return null;
    const presented = sha256(secret);

    for (const record of this.keys) {
      if (record.revokedAt !== null) continue;
      const stored = Buffer.from(record.hash, 'hex');
      if (stored.length !== presented.length) continue;
      if (!crypto.timingSafeEqual(stored, presented)) continue;
      if (scope && !record.scopes.includes(scope)) return null;
      return record;
    }
    return null;
  }

  /** Records usage metadata only (timestamp + counter). No content is stored. */
  touch(record: ApiKeyRecord): void {
    record.lastUsedAt = new Date().toISOString();
    record.requestCount += 1;
  }

  /** Test helper: drop all issued keys. */
  reset(): void {
    this.keys = [];
  }
}

export const apiKeyStore = new ApiKeyStore();
