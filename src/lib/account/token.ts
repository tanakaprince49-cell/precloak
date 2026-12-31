import crypto from 'node:crypto';

/**
 * Restore tokens.
 *
 * The gateway keeps accounts in process memory, so a restart (or a serverless
 * cold start) forgets them. A restore token lets the browser — which also holds
 * a mirror of its own account — hand the account back to the server without a
 * database, and without the server trusting the client blindly.
 *
 * The token is stateless and HMAC-signed, so any instance can verify it:
 *
 *   <base64url payload>.<base64url hmac-sha256>
 *
 * The signing secret must be stable across deploys, otherwise tokens signed by
 * the previous build stop verifying. It comes from PRECLOAK_SESSION_SECRET, or
 * falls back to PRECLOAK_API_KEY. With neither set a random per-process secret is
 * used, which keeps local development working but makes tokens worthless after a
 * restart — in that case we warn once, loudly, because it means accounts will
 * disappear on redeploy exactly like before.
 */

let fallbackSecret: string | null = null;
let warned = false;

function signingSecret(): string {
  const explicit = process.env.PRECLOAK_SESSION_SECRET?.trim();
  if (explicit) return explicit;

  const operator = process.env.PRECLOAK_API_KEY?.trim();
  if (operator) return `restore:${operator}`;

  if (!fallbackSecret) {
    fallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  if (!warned && process.env.NODE_ENV === 'production') {
    warned = true;
    console.warn(
      '[precloak] PRECLOAK_SESSION_SECRET and PRECLOAK_API_KEY are both unset — ' +
        'restore tokens use a per-process secret, so accounts will not survive a restart.'
    );
  }
  return fallbackSecret;
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', signingSecret()).update(payload).digest('base64url');
}

export function signRestoreToken(accountId: string, email: string): string {
  const payload = Buffer.from(JSON.stringify({ aid: accountId, email, iat: Date.now() })).toString(
    'base64url'
  );
  return `${payload}.${sign(payload)}`;
}

export function verifyRestoreToken(token: unknown): { accountId: string; email: string } | null {
  if (typeof token !== 'string' || token.length < 16 || token.length > 2048) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return null;

  const expected = Buffer.from(sign(payload));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length) return null;
  if (!crypto.timingSafeEqual(expected, provided)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      aid?: unknown;
      email?: unknown;
    };
    if (typeof decoded.aid !== 'string' || typeof decoded.email !== 'string') return null;
    return { accountId: decoded.aid, email: decoded.email.trim().toLowerCase() };
  } catch {
    return null;
  }
}

/** Test helper: forget the generated fallback secret. */
export function resetRestoreSecret(): void {
  fallbackSecret = null;
  warned = false;
}
