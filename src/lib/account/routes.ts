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
import { siteStore } from '../badge/sites.ts';
import { accountStore } from './store.ts';
import { signRestoreToken, verifyRestoreToken } from './token.ts';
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
    res.status(201).json({
      account: created.account,
      session: { expiresAt: session.expiresAt },
      // The browser mirrors its account; this token lets it hand the account back
      // after a restart, without the server keeping a database.
      restoreToken: signRestoreToken(created.account.id, created.account.email),
    });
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
    const publicAccount = accountStore.publicView(account.id)!;
    res.json({
      account: publicAccount,
      session: { expiresAt: session.expiresAt },
      restoreToken: signRestoreToken(publicAccount.id, publicAccount.email),
    });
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

  /**
   * Puts the account (and its keys) back after the process forgot them.
   *
   * The browser is the only durable place this build has, so the portal mirrors
   * its own account in localStorage and replays it here. Only a client holding a
   * valid signed token for that account id can do this, and an account that still
   * exists on the server is never modified — server state wins.
   */
  app.post('/api/auth/restore', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      restoreToken?: unknown;
      state?: {
        name?: unknown;
        credits?: unknown;
        creditsGranted?: unknown;
        creditsUsed?: unknown;
        plan?: unknown;
        createdAt?: unknown;
        settings?: { workspace?: unknown; lowCreditAlertPct?: unknown };
        keys?: unknown;
        sites?: unknown;
      };
    };

    const claim = verifyRestoreToken(body.restoreToken);
    if (!claim) {
      res.status(401).json({
        error: { message: 'This account can no longer be restored here.', type: 'authentication_error', code: 'invalid_restore_token' },
      });
      return;
    }

    const state = body.state ?? {};
    const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

    const restored = accountStore.restore({
      id: claim.accountId,
      email: claim.email,
      name: typeof state.name === 'string' ? state.name : '',
      credits: num(state.credits, 0),
      creditsGranted: num(state.creditsGranted, 0),
      creditsUsed: num(state.creditsUsed, 0),
      plan: state.plan === 'team' ? 'team' : 'trial',
      createdAt: typeof state.createdAt === 'string' ? state.createdAt : undefined,
      settings: {
        workspace: typeof state.settings?.workspace === 'string' ? state.settings.workspace : undefined,
        lowCreditAlertPct: num(state.settings?.lowCreditAlertPct, 20),
      },
    });

    // Re-seat this account's keys from the mirror. Secrets are re-hashed here and
    // never stored in the clear; a key that already exists is left untouched.
    const rawKeys = Array.isArray(state.keys) ? state.keys.slice(0, 10) : [];
    for (const candidate of rawKeys) {
      const key = candidate as Record<string, unknown>;
      if (typeof key?.id !== 'string' || typeof key?.secret !== 'string') continue;
      apiKeyStore.restoreKey({
        id: key.id,
        accountId: claim.accountId,
        name: typeof key.name === 'string' ? key.name : 'Restored key',
        prefix: typeof key.prefix === 'string' ? key.prefix : '',
        secret: key.secret,
        environment: key.environment === 'test' ? 'test' : 'live',
        scopes: Array.isArray(key.scopes)
          ? (key.scopes.filter((scope) => scope === 'scan' || scope === 'chat') as ApiKeyScope[])
          : undefined,
        createdAt: typeof key.createdAt === 'string' ? key.createdAt : undefined,
      });
    }

    // And this account's badge sites, keeping their original ids so the tag
    // already pasted into a customer's HTML keeps resolving to the same seal.
    const rawSites = Array.isArray(state.sites) ? state.sites.slice(0, 5) : [];
    for (const candidate of rawSites) {
      const site = candidate as Record<string, unknown>;
      if (typeof site?.id !== 'string' || typeof site?.domain !== 'string') continue;
      siteStore.restoreSite({
        id: site.id,
        accountId: claim.accountId,
        label: typeof site.label === 'string' ? site.label : undefined,
        domain: site.domain,
        createdAt: typeof site.createdAt === 'string' ? site.createdAt : undefined,
      });
    }

    const session = accountStore.createSession(restored.account.id);
    setSessionCookie(res, session.token);

    res.status(restored.created ? 201 : 200).json({
      account: restored.account,
      restored: restored.created,
      keys: apiKeyStore.listForAccount(restored.account.id),
      sites: siteStore.listForAccount(restored.account.id),
      session: { expiresAt: session.expiresAt },
      restoreToken: signRestoreToken(restored.account.id, restored.account.email),
    });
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

  /* -------------------------------------------------------- badge / sites */

  /** Sites that may display the "Protected by Precloak" badge. */
  app.get('/api/account/sites', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    res.json({ sites: siteStore.listForAccount(account.id) });
  });

  app.post('/api/account/sites', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    const body = (req.body ?? {}) as { label?: unknown; domain?: unknown };

    const created = siteStore.create(account.id, {
      label: typeof body.label === 'string' ? body.label : undefined,
      domain: typeof body.domain === 'string' ? body.domain : undefined,
    });
    if (!created.ok) {
      res.status(400).json({
        error: { message: created.error, type: 'invalid_request_error', code: 'validation_error' },
      });
      return;
    }
    res.status(201).json({ site: created.site });
  });

  app.delete('/api/account/sites/:id', requireAccount, (req: Request, res: Response) => {
    const account = currentAccount(req)!;
    const removed = siteStore.remove(account.id, req.params.id);
    if (!removed) {
      res.status(404).json({
        error: { message: 'Site not found.', type: 'invalid_request_error', code: 'not_found' },
      });
      return;
    }
    res.json({ deleted: true });
  });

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
