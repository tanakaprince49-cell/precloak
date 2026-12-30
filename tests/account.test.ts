import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrecloakApp } from '../serverApp.ts';
import { accountStore } from '../src/lib/account/store.ts';
import { apiKeyStore } from '../src/lib/precloak/apiKeys.ts';
import { resetThrottle } from '../src/lib/account/auth.ts';
import { resetSignupThrottle } from '../src/lib/account/routes.ts';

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
