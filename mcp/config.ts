/**
 * Configuration for the Precloak MCP connector.
 *
 * A connector holds your rules, so configuration is explicit, environment-driven,
 * and validated at boot rather than discovered at call time.
 */

import type { MaskStyle } from '../src/lib/personal/types.ts';

export interface CustomerConfig {
  /** Bearer token clients must present. Empty string means "no auth" (dev only). */
  token: string;
  /** Literal phrases / names to always mask. */
  terms: string[];
  identifiers: string[];
  blocklist: string[];
  style: MaskStyle;
  /** When true, the server will run without a token. Never enable in public. */
  allowAnonymous: boolean;
}

function csv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
    .slice(0, 200);
}

function parseStyle(raw: string | undefined): MaskStyle {
  return raw === 'surrogate' || raw === 'redact' ? raw : 'token';
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): CustomerConfig {
  const allowAnonymous =
    (env.PRECLOAK_MCP_ALLOW_ANON ?? '').toLowerCase() === 'true';
  const token = (env.PRECLOAK_MCP_TOKEN ?? '').trim();

  if (!token && !allowAnonymous) {
    throw new Error(
      'PRECLOAK_MCP_TOKEN is required. Set it to a long random string (the connector will require it as a ' +
        'bearer token). Set PRECLOAK_MCP_ALLOW_ANON=true only for local testing.'
    );
  }

  if (token && token.length < 24) {
    throw new Error('PRECLOAK_MCP_TOKEN must be at least 24 characters.');
  }

  return {
    token,
    allowAnonymous,
    terms: csv(env.PRECLOAK_MCP_TERMS),
    identifiers: csv(env.PRECLOAK_MCP_IDENTIFIERS),
    blocklist: csv(env.PRECLOAK_MCP_BLOCKLIST),
    style: parseStyle(env.PRECLOAK_MCP_STYLE),
  };
}
