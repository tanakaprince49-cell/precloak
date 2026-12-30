import crypto from 'node:crypto';
import type { Request, Response } from 'express';

/**
 * Password hashing, session cookies and login throttling.
 *
 * scrypt with a per-account salt; comparison is constant-time. Sessions live
 * server-side and are carried in an httpOnly cookie so browser code can never
 * read the token.
 */

const SCRYPT_KEYLEN = 64;
export const SESSION_COOKIE = 'pc_session';
const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

export function hashPassword(password: string): { passwordHash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return { passwordHash, salt };
}

export function verifyPassword(password: string, passwordHash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    const stored = Buffer.from(passwordHash, 'hex');
    if (stored.length !== derived.length) return false;
    return crypto.timingSafeEqual(stored, derived);
  } catch {
    return false;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

export function sessionTokenFromRequest(req: Request): string | undefined {
  const cookies = parseCookies(req.header('cookie'));
  return cookies[SESSION_COOKIE];
}

export function setSessionCookie(res: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_S}${secure}`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/* --------------------------------------------------------------- validation */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateSignup(body: unknown): { ok: true; email: string; name: string; password: string } | { ok: false; error: string } {
  const input = (body ?? {}) as { email?: unknown; name?: unknown; password?: unknown };
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  if (password.length < 10) return { ok: false, error: 'Use a password of at least 10 characters.' };
  if (password.length > 200) return { ok: false, error: 'That password is too long.' };
  return { ok: true, email, name: name.slice(0, 60), password };
}

/* ---------------------------------------------------------- login throttling */

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const attempts = new Map<string, { count: number; resetAt: number }>();

export function loginThrottleKey(req: Request, email: string): string {
  const ip = (req.header('x-forwarded-for') ?? req.ip ?? 'unknown').split(',')[0].trim();
  return `${ip}:${email.toLowerCase()}`;
}

export function isThrottled(key: string): boolean {
  const record = attempts.get(key);
  if (!record) return false;
  if (Date.now() > record.resetAt) {
    attempts.delete(key);
    return false;
  }
  return record.count >= MAX_ATTEMPTS;
}

export function noteFailedAttempt(key: string): void {
  const now = Date.now();
  const record = attempts.get(key);
  if (!record || now > record.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return;
  }
  record.count += 1;
}

export function clearAttempts(key: string): void {
  attempts.delete(key);
}

export function resetThrottle(): void {
  attempts.clear();
}
