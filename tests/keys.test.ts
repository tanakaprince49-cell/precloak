import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrecloakApp } from '../serverApp.ts';

const OPERATOR_KEY = 'operator_test_key_that_is_long_enough_1234';

let server: http.Server;
let baseUrl: string;

function start() {
  const app = createPrecloakApp({ apiKey: OPERATOR_KEY, mockMode: true });
  return new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
}

async function api(path: string, init: RequestInit = {}, key = OPERATOR_KEY) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function issueKey(payload: Record<string, unknown>) {
  const { status, body } = await api('/api/keys', { method: 'POST', body: JSON.stringify(payload) });
  expect(status).toBe(201);
  return body as { key: { id: string; prefix: string }; secret: string };
}

const SAMPLE = 'Ann at ann@acme.test, +263 77 111 2222, card 4111 1111 1111 1111.';

beforeAll(async () => {
  server = await start();
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
});

describe('Per-key policy', () => {
  it('issues scoped keys with an environment and its own policy', async () => {
    const issued = await issueKey({
      name: 'tenant-acme staging',
      environment: 'test',
      scopes: ['scan', 'chat'],
      policy: { enabledCategories: { phone: false }, restoreCategories: ['email'] },
    });

    expect(issued.secret.startsWith('pc_test_')).toBe(true);
    expect(issued.key.prefix.startsWith('pc_test_')).toBe(true);

    const { body } = await api('/api/keys');
    const created = body.keys.find((k: { id: string }) => k.id === issued.key.id);
    expect(created.environment).toBe('test');
    expect(created.policy.enabledCategories).toEqual({ phone: false });
    expect(created.policy.restoreCategories).toEqual(['email']);
    // The secret itself is never in the dashboard payload.
    expect(JSON.stringify(body)).not.toContain(issued.secret);
  });

  it('applies a key policy to its own traffic only', async () => {
    const tenant = await issueKey({
      name: 'no-phone-tenant',
      policy: { enabledCategories: { phone: false } },
    });

    const withOperator = await api('/api/v1/scan', { method: 'POST', body: JSON.stringify({ text: SAMPLE }) });
    const withTenant = await api(
      '/api/v1/scan',
      { method: 'POST', body: JSON.stringify({ text: SAMPLE }) },
      tenant.secret
    );

    expect(withOperator.body.categories).toContain('phone');
    expect(withTenant.body.categories).not.toContain('phone');
    // Everything else still gets masked.
    expect(withTenant.body.categories).toEqual(expect.arrayContaining(['email', 'payment_card']));
    expect(withTenant.body.sanitized_text).toContain('+263 77 111 2222');
  });

  it('uses the key restore allowlist when the request does not override it', async () => {
    const tenant = await issueKey({
      name: 'restore-email-only',
      policy: { restoreCategories: ['email'] },
    });

    const { status, body } = await api(
      '/api/v1/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({
          model: 'precloak-mock-1',
          messages: [{ role: 'user', content: `Reply to ${SAMPLE}` }],
        }),
      },
      tenant.secret
    );

    expect(status).toBe(200);
    const reply = body.choices[0].message.content as string;
    expect(reply).toContain('ann@acme.test');
    expect(reply).not.toContain('4111 1111 1111 1111');
    expect(body.precloak.restored_categories).toEqual(['email']);
  });

  it('strips secret categories from a requested restore list', async () => {
    const tenant = await issueKey({ name: 'asks-for-secrets' });

    const { status, body } = await api(`/api/keys/${tenant.key.id}/policy`, {
      method: 'PUT',
      body: JSON.stringify({ policy: { restoreCategories: ['email', 'payment_card', 'api_key'] } }),
    });

    expect(status).toBe(200);
    expect(body.key.policy.restoreCategories).toEqual(['email']);
    expect(body.warning).toContain('never restored');
  });

  it('enforces scopes and revocation', async () => {
    const scanOnly = await issueKey({ name: 'scan-only', scopes: ['scan'] });

    const blockedChat = await api(
      '/api/v1/chat/completions',
      {
        method: 'POST',
        body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }),
      },
      scanOnly.secret
    );
    expect(blockedChat.status).toBe(401);

    const allowedScan = await api(
      '/api/v1/scan',
      { method: 'POST', body: JSON.stringify({ text: SAMPLE }) },
      scanOnly.secret
    );
    expect(allowedScan.status).toBe(200);

    const revoked = await api(`/api/keys/${scanOnly.key.id}`, { method: 'DELETE' });
    expect(revoked.status).toBe(200);

    const afterRevoke = await api(
      '/api/v1/scan',
      { method: 'POST', body: JSON.stringify({ text: SAMPLE }) },
      scanOnly.secret
    );
    expect(afterRevoke.status).toBe(401);
  });
});
