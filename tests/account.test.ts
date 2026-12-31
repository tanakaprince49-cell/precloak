import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrecloakApp } from '../serverApp.ts';
import { accountStore } from '../src/lib/account/store.ts';
import { apiKeyStore } from '../src/lib/precloak/apiKeys.ts';
import { siteStore } from '../src/lib/badge/sites.ts';
import { resetThrottle } from '../src/lib/account/auth.ts';
import { resetSignupThrottle } from '../src/lib/account/routes.ts';
import { resetRestoreSecret, signRestoreToken, verifyRestoreToken } from '../src/lib/account/token.ts';

let server: http.Server;
let baseUrl: string;
let cookie = '';

const EMAIL = 'founder@acme.test';
const PASSWORD = 'correct-horse-battery';

function start() {
  const app = createPrecloakApp({ mockMode: true });
  return new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
}

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...(init.headers ?? {}),
    },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

beforeAll(async () => {
  server = await start();
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
});

beforeEach(() => {
  accountStore.reset();
  apiKeyStore.reset();
  siteStore.reset();
  resetThrottle();
  resetSignupThrottle();
  cookie = '';
});

describe('Account signup and sessions', () => {
  it('creates an account with starter credits and signs the visitor in', async () => {
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, name: 'Tanaka', password: PASSWORD }),
    });

    expect(signup.status).toBe(201);
    expect(signup.body.account.email).toBe(EMAIL);
    expect(signup.body.account.credits).toBe(2500);
    expect(signup.body.account.creditsUsed).toBe(0);
    // The cookie is httpOnly and the response never contains the password.
    expect(signup.headers.get('set-cookie')).toContain('HttpOnly');
    expect(JSON.stringify(signup.body)).not.toContain(PASSWORD);

    const me = await api('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.account.email).toBe(EMAIL);
  });

  it('rejects weak passwords, duplicate emails and bad credentials', async () => {
    const weak = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'short' }),
    });
    expect(weak.status).toBe(400);

    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const duplicate = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    expect(duplicate.status).toBe(409);

    const wrong = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'not-the-password' }),
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('invalid_credentials');

    // Unknown email looks identical to a wrong password.
    const unknown = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'nobody@acme.test', password: PASSWORD }),
    });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('signs out by clearing the session', async () => {
    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    expect((await api('/api/auth/me')).status).toBe(200);

    await api('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    cookie = '';
    expect((await api('/api/auth/me')).status).toBe(401);
  });

  it('gates every portal endpoint behind a session', async () => {
    for (const path of ['/api/account/overview', '/api/account/keys', '/api/account/logs']) {
      const res = await api(path);
      expect(res.status).toBe(401);
    }
  });
});

describe('Credits and metering', () => {
  it('charges one credit per masked value on scans and shows the balance', async () => {
    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const keyRes = await api('/api/account/keys', {
      method: 'POST',
      body: JSON.stringify({ name: 'prod', scopes: ['scan', 'chat'] }),
    });
    expect(keyRes.status).toBe(201);
    const secret = keyRes.body.secret as string;

    const scan = await api('/api/v1/scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ text: 'Mail kim@example.com, card 4111 1111 1111 1111.' }),
    });

    expect(scan.status).toBe(200);
    expect(scan.body.credits_charged).toBe(2);
    expect(scan.body.credits_remaining).toBe(2498);
    expect(scan.headers.get('x-precloak-credits-remaining')).toBe('2498');

    const overview = await api('/api/account/overview?days=7');
    expect(overview.status).toBe(200);
    expect(overview.body.account.credits).toBe(2498);
    expect(overview.body.account.creditsUsed).toBe(2);
    expect(overview.body.totals.requestsInRange).toBe(1);
    expect(overview.body.usage.at(-1).credits).toBe(2);

    const logs = await api('/api/account/logs');
    expect(logs.body.logs[0].endpoint).toBe('scan');
    expect(logs.body.logs[0].masked).toBe(2);
    // Logs record metadata only — never the payload or the values.
    expect(JSON.stringify(logs.body)).not.toContain('kim@example.com');
  });

  it('refuses work once credits run out, without leaking the prompt to a provider', async () => {
    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const account = accountStore.findByEmail(EMAIL)!;
    account.credits = 1;

    const keyRes = await api('/api/account/keys', { method: 'POST', body: JSON.stringify({ name: 'low' }) });
    const secret = keyRes.body.secret as string;

    const blocked = await api('/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        model: 'precloak-mock-1',
        messages: [{ role: 'user', content: 'Email kim@example.com and ann@example.com' }],
      }),
    });

    expect(blocked.status).toBe(402);
    expect(blocked.body.error.code).toBe('insufficient_credits');
    expect(blocked.body.precloak.credits_required).toBe(2);
    expect(blocked.body.precloak.credits_remaining).toBe(1);
    // Nothing was charged, and nothing reached a provider.
    expect(accountStore.findByEmail(EMAIL)!.credits).toBe(1);
    expect(accountStore.logsFor(accountStore.findByEmail(EMAIL)!.id)).toHaveLength(0);
  });

  it('tracks usage per day and tops up on demand', async () => {
    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const keyRes = await api('/api/account/keys', { method: 'POST', body: JSON.stringify({ name: 'k' }) });
    const secret = keyRes.body.secret as string;

    await api('/api/v1/scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ text: 'one@example.com two@example.com three@example.com' }),
    });

    const before = await api('/api/account/overview?days=7');
    expect(before.body.usage).toHaveLength(7);
    expect(before.body.usage.at(-1).requests).toBe(1);

    const topup = await api('/api/account/topup', { method: 'POST', body: JSON.stringify({ pack: 'growth' }) });
    expect(topup.status).toBe(200);
    expect(topup.body.account.credits).toBe(before.body.account.credits + 150_000);
    expect(topup.body.account.plan).toBe('team');
  });
});

describe('Account key ownership', () => {
  it('only lets an account see and revoke its own keys', async () => {
    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const mine = await api('/api/account/keys', { method: 'POST', body: JSON.stringify({ name: 'mine' }) });
    const myKeyId = mine.body.key.id as string;

    // A second account.
    const second = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'other@acme.test', password: PASSWORD }),
    });
    const otherCookie = (second.headers.get('set-cookie') ?? '').split(';')[0];

    const otherList = await fetch(`${baseUrl}/api/account/keys`, { headers: { cookie: otherCookie } });
    expect((await otherList.json()).keys).toHaveLength(0);

    const crossRevoke = await fetch(`${baseUrl}/api/account/keys/${myKeyId}`, {
      method: 'DELETE',
      headers: { cookie: otherCookie },
    });
    expect(crossRevoke.status).toBe(404);

    const stillThere = await api('/api/account/keys');
    expect(stillThere.body.keys).toHaveLength(1);
  });

  it('updates settings and keeps the account view free of secrets', async () => {
    await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    const patched = await api('/api/account/settings', {
      method: 'PATCH',
      body: JSON.stringify({ lowCreditAlertPct: 35, workspace: 'Acme production' }),
    });

    expect(patched.status).toBe(200);
    expect(patched.body.account.settings.lowCreditAlertPct).toBe(35);
    expect(patched.body.account.settings.workspace).toBe('Acme production');
    expect(patched.body.account.passwordHash).toBeUndefined();
    expect(patched.body.account.salt).toBeUndefined();
  });
});

describe('Account restore after the process forgets it', () => {
  it('signs a token that verifies, and rejects tampering', () => {
    const token = signRestoreToken('acct_abc123', 'founder@acme.test');
    expect(verifyRestoreToken(token)).toMatchObject({ accountId: 'acct_abc123', email: 'founder@acme.test' });

    const [payload, signature] = token.split('.');
    // Flip one character of the signature: verification must fail.
    const tampered = `${payload}.${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`;
    expect(verifyRestoreToken(tampered)).toBeNull();
    expect(verifyRestoreToken('nonsense')).toBeNull();
    expect(verifyRestoreToken(undefined)).toBeNull();
    resetRestoreSecret();
  });

  it('gives an account back with its keys and balance after a wipe', async () => {
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, name: 'Tanaka', password: PASSWORD }),
    });
    expect(signup.status).toBe(201);
    const restoreToken = signup.body.restoreToken as string;
    expect(typeof restoreToken).toBe('string');

    const issued = await api('/api/account/keys', {
      method: 'POST',
      body: JSON.stringify({ name: 'production', environment: 'live', scopes: ['scan', 'chat'] }),
    });
    expect(issued.status).toBe(201);
    const secret = issued.body.secret as string;
    const keyId = issued.body.key.id as string;
    const keyPrefix = issued.body.key.prefix as string;

    // Spend a credit so the balance is not the starter number.
    const scan = await api('/api/v1/scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ text: 'mail kim@acme.test card 4111 1111 1111 1111' }),
    });
    expect(scan.status).toBe(200);
    expect(scan.body.credits_remaining).toBe(2498);

    // Simulate a redeploy: memory is gone, the cookie points at nothing.
    accountStore.reset();
    apiKeyStore.reset();
    cookie = '';
    expect((await api('/api/auth/me')).status).toBe(401);

    const restored = await api('/api/auth/restore', {
      method: 'POST',
      body: JSON.stringify({
        restoreToken,
        state: {
          name: 'Tanaka',
          credits: 2498,
          creditsGranted: 2500,
          creditsUsed: 2,
          settings: { workspace: 'Acme AI', lowCreditAlertPct: 25 },
          keys: [
            {
              id: keyId,
              name: 'production',
              prefix: keyPrefix,
              environment: 'live',
              scopes: ['scan', 'chat'],
              secret,
              createdAt: new Date().toISOString(),
            },
          ],
        },
      }),
    });

    expect(restored.status).toBe(201);
    expect(restored.body.restored).toBe(true);
    expect(restored.body.account.credits).toBe(2498);
    expect(restored.body.account.settings.workspace).toBe('Acme AI');
    expect(restored.body.keys).toHaveLength(1);
    expect(restored.headers.get('set-cookie')).toContain('HttpOnly');
    // The mirror's secret is re-hashed, never echoed back.
    expect(JSON.stringify(restored.body)).not.toContain(secret);

    // The session works again, and so does the key that came back with it.
    expect((await api('/api/auth/me')).body.account.email).toBe(EMAIL);
    const after = await api('/api/v1/scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ text: 'mail kim@acme.test' }),
    });
    expect(after.status).toBe(200);
    expect(after.body.credits_remaining).toBe(2497);
  });

  it('refuses to restore without a valid token, and never mutates a live account', async () => {
    const bad = await api('/api/auth/restore', {
      method: 'POST',
      body: JSON.stringify({ restoreToken: 'forged.token', state: { credits: 999999 } }),
    });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('invalid_restore_token');

    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, name: 'Tanaka', password: PASSWORD }),
    });
    const restoreToken = signup.body.restoreToken as string;

    // The account still exists: replaying the mirror must not overwrite its balance.
    const replay = await api('/api/auth/restore', {
      method: 'POST',
      body: JSON.stringify({ restoreToken, state: { credits: 999999, creditsGranted: 999999 } }),
    });
    expect(replay.status).toBe(200);
    expect(replay.body.restored).toBe(false);
    expect(replay.body.account.credits).toBe(2500);
  });
});

describe('Protected by Precloak badge', () => {
  it('registers a site and backs the seal with real traffic', async () => {
    await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, name: 'Tanaka', password: PASSWORD }),
    });

    const site = await api('/api/account/sites', {
      method: 'POST',
      body: JSON.stringify({ domain: 'https://app.acme.test/path', label: 'Acme app' }),
    });
    expect(site.status).toBe(201);
    // The stored domain is normalised, and the id is unguessable rather than sequential.
    expect(site.body.site.domain).toBe('app.acme.test');
    expect(site.body.site.id).toMatch(/^site_[0-9a-f]{18}$/);
    const siteId = site.body.site.id as string;

    const key = await api('/api/account/keys', {
      method: 'POST',
      body: JSON.stringify({ name: 'badge', environment: 'live', scopes: ['scan', 'chat'] }),
    });
    const scan = await api('/api/v1/scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key.body.secret}` },
      body: JSON.stringify({ text: 'mail kim@acme.test card 4111 1111 1111 1111' }),
    });
    expect(scan.status).toBe(200);

    const status = await api(`/api/badge/status?site=${siteId}`);
    expect(status.status).toBe(200);
    expect(status.body.verified).toBe(true);
    expect(status.body.requests).toBe(1);
    expect(status.body.masked).toBe(2);
    // Public status never leaks the account behind the site.
    expect(JSON.stringify(status.body)).not.toContain(EMAIL);
    expect(JSON.stringify(status.body)).not.toContain('accountId');

    const page = await fetch(`${baseUrl}/verify?site=${siteId}`);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain('masks its AI traffic');
    expect(html).toContain('app.acme.test');
    expect(html).toContain('2'); // masked count rendered
  });

  it('cannot be faked: unknown ids and other accounts get nothing', async () => {
    const missing = await api('/api/badge/status?site=site_000000000000000000');
    expect(missing.status).toBe(404);
    expect(missing.body.verified).toBe(false);

    const unknownPage = await fetch(`${baseUrl}/verify?site=site_000000000000000000`);
    const unknownHtml = await unknownPage.text();
    expect(unknownHtml).toContain('not connected to anything');

    // Another account cannot see or delete this site.
    await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: 'owner@acme.test', name: 'Owner', password: PASSWORD }),
    });
    const site = await api('/api/account/sites', {
      method: 'POST',
      body: JSON.stringify({ domain: 'owner.test' }),
    });
    const siteId = site.body.site.id as string;

    cookie = '';
    await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: 'other@acme.test', name: 'Other', password: PASSWORD }),
    });
    expect((await api('/api/account/sites')).body.sites).toHaveLength(0);
    expect((await api(`/api/account/sites/${siteId}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('serves the embeddable widget as one self-contained file', async () => {
    const res = await fetch(`${baseUrl}/badge.js`);
    expect(res.status).toBe(200);
    const source = await res.text();
    expect(source).toContain('attachShadow({ mode: \'closed\' })');
    expect(source).toContain('all:initial');
    // No third-party requests, no analytics.
    expect(source).not.toMatch(/https:\/\/(?!your-gateway)/);
  });

  it('re-seats the site with the same id after the server forgets everything', async () => {
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, name: 'Tanaka', password: PASSWORD }),
    });
    const restoreToken = signup.body.restoreToken as string;
    expect(restoreToken).toBeTruthy();

    const site = await api('/api/account/sites', {
      method: 'POST',
      body: JSON.stringify({ domain: 'app.acme.test', label: 'Acme app' }),
    });
    const siteId = site.body.site.id as string;

    // Cold start: the process forgets accounts, keys and sites.
    accountStore.reset();
    apiKeyStore.reset();
    siteStore.reset();
    expect((await api(`/api/badge/status?site=${siteId}`)).status).toBe(404);

    // The browser replays its mirror.
    const restored = await api('/api/auth/restore', {
      method: 'POST',
      body: JSON.stringify({
        restoreToken,
        state: {
          name: 'Tanaka',
          credits: 2400,
          creditsGranted: 2500,
          creditsUsed: 100,
          plan: 'trial',
          keys: [],
          sites: [{ id: siteId, label: 'Acme app', domain: 'app.acme.test' }],
        },
      }),
    });

    expect(restored.status).toBe(201);
    // Same id: the snippet already pasted into the customer's HTML still works.
    expect(restored.body.sites[0].id).toBe(siteId);
    const status = await api(`/api/badge/status?site=${siteId}`);
    expect(status.status).toBe(200);
    expect(status.body.verified).toBe(true);
    expect(status.body.site.domain).toBe('app.acme.test');
  });
});

describe('CORS for browser callers', () => {
  const open = (allowedOrigins: string[]) => {
    const app = createPrecloakApp({ mockMode: true, allowedOrigins });
    return new Promise<{ url: string; close: () => void }>((resolve) => {
      const server = app.listen(0, '127.0.0.1', () => {
        resolve({
          url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
          close: () => server.close(),
        });
      });
    });
  };

  it('is closed by default, so a key is not exposed to every page', async () => {
    const gateway = await open([]);
    const preflight = await fetch(`${gateway.url}/api/v1/scan`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://aistudio.google.com', 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(403);
    expect((await preflight.json()).error.code).toBe('origin_not_allowed');
    gateway.close();
  });

  it('answers preflight and echoes back an allowlisted origin', async () => {
    const gateway = await open(['https://aistudio.google.com']);
    const preflight = await fetch(`${gateway.url}/api/v1/scan`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://aistudio.google.com', 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://aistudio.google.com');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');
    expect(preflight.headers.get('vary')).toContain('Origin');

    // A different origin on the same gateway gets nothing.
    const other = await fetch(`${gateway.url}/api/v1/scan`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.test', 'Access-Control-Request-Method': 'POST' },
    });
    expect(other.status).toBe(403);
    gateway.close();
  });

  it('supports a subdomain wildcard', async () => {
    const gateway = await open(['https://*.vercel.app']);
    const res = await fetch(`${gateway.url}/api/badge/status?site=site_x`, {
      headers: { Origin: 'https://linkup-abc.vercel.app' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://linkup-abc.vercel.app');
    gateway.close();
  });
});
