import type { NextFunction, Request, Response } from 'express';
import { apiKeyStore, type ApiKeyRecord } from '../precloak/apiKeys.ts';
import { accountStore } from './store.ts';
import { sessionTokenFromRequest } from './auth.ts';
import type { PublicAccount } from './types.ts';

/**
 * Meters gateway traffic against the owning account.
 *
 * Requests authenticated with a dashboard-issued key are billed to that key's
 * account. Operator traffic (the PRECLOAK_API_KEY env key, or unauthenticated
 * local development) is never metered.
 */

export type RequestWithKey = Request & { precloakKey?: ApiKeyRecord };

export interface ChargeOutcome {
  metered: boolean;
  ok: boolean;
  cost: number;
  remaining: number;
  account?: PublicAccount;
}

export function accountForRequest(req: Request): PublicAccount | null {
  const key = (req as RequestWithKey).precloakKey;
  if (!key?.accountId) return null;
  return accountStore.publicView(key.accountId);
}

export function chargeRequest(
  req: Request,
  input: { endpoint: 'scan' | 'chat' | 'stream'; maskedCount: number; categories: string[] }
): ChargeOutcome {
  const key = (req as RequestWithKey).precloakKey;
  if (!key?.accountId) {
    return { metered: false, ok: true, cost: 0, remaining: 0 };
  }

  const result = accountStore.charge(key.accountId, {
    endpoint: input.endpoint,
    maskedCount: input.maskedCount,
    categories: input.categories,
    keyPrefix: key.prefix,
  });

  return {
    metered: true,
    ok: result.ok,
    cost: result.cost,
    remaining: result.remaining,
    account: accountStore.publicView(key.accountId) ?? undefined,
  };
}

/** Express middleware: requires a signed-in account. */
export function requireAccount(req: Request, res: Response, next: NextFunction): void {
  const token = sessionTokenFromRequest(req);
  const account = accountStore.accountForSession(token);
  if (!account) {
    res.status(401).json({
      error: { message: 'Sign in to access this resource.', type: 'authentication_error', code: 'unauthenticated' },
    });
    return;
  }
  (req as Request & { account?: PublicAccount }).account = account;
  next();
}

export function currentAccount(req: Request): PublicAccount | null {
  return (req as Request & { account?: PublicAccount }).account ?? null;
}

/** Registers a dashboard key against an account so its traffic can be billed. */
export function attachKeyToAccount(keyId: string, accountId: string): void {
  apiKeyStore.assignAccount(keyId, accountId);
}
