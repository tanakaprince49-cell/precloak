import type { Express, NextFunction, Request, Response } from 'express';
import { apiKeyStore, type ApiKeyScope } from '../precloak/apiKeys.ts';
import {
  clearAttempts,
  clearSessionCookie,
  hashPassword,
  isThrottled,
  loginThrottleKey,
  noteFailedAttempt,
  sessionTokenFromRequest,
  setSessionCookie,
  validateSignup,
  verifyPassword,
} from './auth.ts';
import { currentAccount, requireAccount } from './meter.ts';
import { accountStore } from './store.ts';
import { CREDIT_PACKS } from './types.ts';

/**
 * Customer-facing account API.
 *
 * Signup, sign-in and session management, plus the portal endpoints the
 * dashboard consumes: credit balance and usage, the account's own API keys,
 * request logs, top-ups and settings.
 */

function ipKey(req: Request): string {
  return (req.header('x-forwarded-for') ?? req.ip ?? 'unknown').split(',')[0].trim();
}

/** Cheap per-IP ceiling on signup so the store cannot be spammed. */
const signupAttempts = new Map<string, { count: number; resetAt: number }>();
function signupAllowed(ip: string): boolean {
  const now = Date.now();
  const record = signupAttempts.get(ip);
  if (!record || now > record.resetAt) {
    signupAttempts.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  record.count += 1;
  return record.count <= 20;
}

/** Test helper: clear the per-IP signup ceiling. */
export function resetSignupThrottle(): void {
  signupAttempts.clear();
}

export function registerAccountRoutes(app: Express): void {
  /* ------------------------------------------------------------------ auth */

  app.post('/api/auth/signup', (req: Request, res: Response) => {
    if (!signupAllowed(ipKey(req))) {
      res.status(429).json({
        error: { message: 'Too many accounts created from here. Try again later.', type: 'rate_limit_error', code: 'rate_limited' },
      });
      return;
    }

    const parsed = validateSignup(req.body);
    if (!parsed.ok) {
      res.status(400).json({
        error: { message: parsed.error, type: 'invalid_request_error', code: 'validation_error' },
      });
      return;
    }

    const { passwordHash, salt } = hashPassword(parsed.password);
    const created = accountStore.create({
      email: parsed.email,
      name: parsed.name,
      passwordHash,
      salt,
    });

    if (!created.ok) {
      res.status(409).json({
        error: { message: created.error, type: 'invalid_request_error', code: 'email_taken' },
      });
      return;
    }

    const session = accountStore.createSession(created.account.id);
    setSessionCookie(res, session.token);
    res.status(201).json({ account: created.account, session: { expiresAt: session.expiresAt } });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({
        error: { message: 'Email and password are required.', type: 'invalid_request_error', code: 'validation_error' },
      });
      return;
    }

    const throttleKey = loginThrottleKey(req, email);
    if (isThrottled(throttleKey)) {
      res.status(429).json({
        error: { message: 'Too many attempts. Try again in 15 minutes.', type: 'rate_limit_error', code: 'rate_limited' },
      });
      return;
    }

    const account = accountStore.findByEmail(email);
    // Same response for unknown email and wrong password: no account enumeration.
    if (!account || !verifyPassword(password, account.passwordHash, account.salt)) {
      noteFailedAttempt(throttleKey);
      res.status(401).json({
        error: { message: 'Email or password is incorrect.', type: 'authentication_error', code: 'invalid_credentials' },
      });
      return;
    }

    clearAttempts(throttleKey);
    const session = accountStore.createSession(account.id);
    setSessionCookie(res, session.token);
    res.json({ account: accountStore.publicView(account.id), session: { expiresAt: session.expiresAt } });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    accountStore.destroySession(sessionTokenFromRequest(req));
    clearSessionCookie(res);
    res.json({ signedOut: true });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const account = accountStore.accountForSession(sessionTokenFromRequest(req));
    if (!account) {
      res.status(401).json({
        error: { message: 'Not signed in.', type: 'authentication_error', code: 'unauthenticated' },
      });
      return;
    }
    res.json({ account });
  });

  /* -------------------------------------------------------------- overview */

  app.get('/api/account/overview', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    const days = Math.min(90, Math.max(7, Number(req.query.days) || 14));
    const usage = accountStore.usageSeries(account.id, days);
    const keys = apiKeyStore.listForAccount(account.id);

    res.json({
      account,
      usage,
      totals: {
        creditsInRange: usage.reduce((sum, bucket) => sum + bucket.credits, 0),
        requestsInRange: usage.reduce((sum, bucket) => sum + bucket.requests, 0),
        maskedInRange: usage.reduce((sum, bucket) => sum + bucket.masked, 0),
      },
      keys: {
        total: keys.length,
        active: keys.filter((key) => key.status === 'active').length,
      },
      packs: CREDIT_PACKS,
    });
  });

  app.get('/api/account/logs', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    res.json({ logs: accountStore.logsFor(account.id, limit) });
  });

  /* ------------------------------------------------------------------ keys */

  app.get('/api/account/keys', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    res.json({ keys: apiKeyStore.listForAccount(account.id), maxKeys: 10 });
  });

  app.post('/api/account/keys', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    if (apiKeyStore.activeCountForAccount(account.id) >= 10) {
      res.status(409).json({
        error: { message: 'Key limit reached for this account (10 active keys).', type: 'invalid_request_error', code: 'key_limit_reached' },
      });
      return;
    }

    const body = (req.body ?? {}) as { name?: unknown; scopes?: unknown; environment?: unknown };
    const name = typeof body.name === 'string' && body.name.trim().length > 0 ? body.name.trim() : 'Default key';
    const scopes: ApiKeyScope[] = Array.isArray(body.scopes)
      ? (body.scopes.filter((scope) => scope === 'scan' || scope === 'chat') as ApiKeyScope[])
      : ['scan', 'chat'];

    const issued = apiKeyStore.issue(name, scopes.length > 0 ? scopes : ['scan', 'chat'], {
      environment: body.environment === 'test' ? 'test' : 'live',
      accountId: account.id,
    });

    if (!issued.ok) {
      res.status(409).json({ error: { message: issued.error, type: 'invalid_request_error', code: 'key_limit_reached' } });
      return;
    }

    res.status(201).json({ key: issued.value.key, secret: issued.value.secret });
  });

  app.delete('/api/account/keys/:id', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    if (!apiKeyStore.ownedBy(req.params.id, account.id)) {
      res.status(404).json({ error: { message: 'Key not found.', type: 'invalid_request_error', code: 'not_found' } });
      return;
    }
    apiKeyStore.revoke(req.params.id);
    res.json({ revoked: true, keys: apiKeyStore.listForAccount(account.id) });
  });

  /* ---------------------------------------------------------------- billing */

  app.post('/api/account/topup', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    const packId = typeof (req.body as { pack?: unknown })?.pack === 'string' ? (req.body as { pack: string }).pack : '';

    const result = accountStore.topUp(account.id, packId);
    if (!result.ok) {
      res.status(400).json({ error: { message: result.error, type: 'invalid_request_error', code: 'invalid_pack' } });
      return;
    }

    // Demo checkout: no card is taken. A production build swaps this for Stripe.
    res.json({ account: result.account, pack: CREDIT_PACKS.find((pack) => pack.id === packId), mode: 'demo' });
  });

  /* --------------------------------------------------------------- settings */

  app.patch('/api/account/settings', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    const body = (req.body ?? {}) as { lowCreditAlertPct?: unknown; workspace?: unknown };
    const updated = accountStore.updateSettings(account.id, {
      ...(typeof body.lowCreditAlertPct === 'number' ? { lowCreditAlertPct: body.lowCreditAlertPct } : {}),
      ...(typeof body.workspace === 'string' ? { workspace: body.workspace } : {}),
    });
    res.json({ account: updated });
  });

  // Account endpoints answer JSON for unknown paths rather than falling through
  // to the SPA handler.
  app.use('/api/account', (_req: Request, res: Response, _next: NextFunction) => {
    res.status(404).json({ error: { message: 'Not found.', type: 'invalid_request_error', code: 'not_found' } });
  });
}
