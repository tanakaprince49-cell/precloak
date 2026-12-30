import crypto from 'node:crypto';

/**
 * Issued gateway credentials for Precloak for Developers.
 *
 * Security invariants:
 * - Raw key material is returned exactly once, at creation, and never stored.
 *   Only a SHA-256 digest is kept in memory.
 * - Comparison is constant-time over digests, so neither length nor prefix
 *   timing leaks whether a guess was close.
 * - Revocation is immediate and permanent for the process lifetime.
 * - Keys carry a scope allowlist and per-key usage counters that feed the
 *   dashboard without ever recording prompt content.
 */

export type ApiKeyScope = 'scan' | 'chat';

export const API_KEY_SCOPES: ApiKeyScope[] = ['scan', 'chat'];

interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
  requestCount: number;
  revokedAt: string | null;
  scopes: ApiKeyScope[];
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
}

export interface IssuedApiKey {
  key: PublicApiKey;
  secret: string;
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
  };
}

export class ApiKeyStore {
  private keys: ApiKeyRecord[] = [];

  /** Issues a new key. The raw secret is present only in this return value. */
  issue(
    name: string,
    scopes: ApiKeyScope[] = API_KEY_SCOPES
  ): { ok: true; value: IssuedApiKey } | { ok: false; error: string } {
    const active = this.keys.filter((k) => k.revokedAt === null);
    if (active.length >= MAX_KEYS) {
      return { ok: false, error: `Key limit reached (${MAX_KEYS} active keys). Revoke one first.` };
    }

    const cleanName = name.trim().slice(0, 80) || 'Untitled key';
    const raw = `pc_live_${crypto.randomBytes(16).toString('hex')}`;
    const record: ApiKeyRecord = {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: cleanName,
      prefix: raw.slice(0, 14),
      hash: sha256(raw).toString('hex'),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      requestCount: 0,
      revokedAt: null,
      scopes: scopes.length > 0 ? [...scopes] : [...API_KEY_SCOPES],
    };

    this.keys.unshift(record);
    return { ok: true, value: { key: toPublic(record), secret: raw } };
  }

  list(): PublicApiKey[] {
    return this.keys.map(toPublic);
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
   * Verifies a presented secret. Returns the matching record plus whether the
   * requested scope is allowed, or null when the key is unknown/revoked.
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
