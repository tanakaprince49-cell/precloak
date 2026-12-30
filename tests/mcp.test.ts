import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMcpApp } from '../mcp/app.ts';
import type { CustomerConfig } from '../mcp/config.ts';

const TOKEN = 'test_token_that_is_definitely_long_enough';

const CONFIG: CustomerConfig = {
  token: TOKEN,
  allowAnonymous: false,
  terms: ['Thabo Ncube'],
  identifiers: ['LSE-2026-8842'],
  blocklist: ['Project Blackbird'],
  style: 'token',
};

let server: http.Server;
let baseUrl: string;

function rpc(method: string, params?: unknown, id: number | null = 1) {
  return { jsonrpc: '2.0' as const, id, method, ...(params ? { params } : {}) };
}

async function post(payload: unknown, token: string | null = TOKEN) {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  return { status: response.status, text, json: text ? JSON.parse(text) : null };
}

async function callTool(name: string, args: Record<string, unknown>) {
  const { json } = await post(rpc('tools/call', { name, arguments: args }));
  return json.result as { content: Array<{ type: string; text: string }>; isError?: boolean };
}

beforeAll(async () => {
  const app = createMcpApp(CONFIG);
  server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});

describe('MCP connector — transport & auth', () => {
  it('reports health without exposing rules or secrets', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.auth_required).toBe(true);
    expect(body.transport).toBe('streamable-http');
    // The configured phrases themselves must never be echoed back.
    expect(JSON.stringify(body)).not.toContain('Blackbird');
  });

  it('rejects unauthenticated MCP calls', async () => {
    const { status, json } = await post(rpc('tools/list'), null);
    expect(status).toBe(401);
    expect(json.error.code).toBe(-32600);
  });

  it('rejects a wrong token', async () => {
    const { status } = await post(rpc('tools/list'), 'wrong_token_but_long_enough_to_hash');
    expect(status).toBe(401);
  });

  it('accepts a capability-URL path token for clients that cannot send headers', async () => {
    const ok = await fetch(`${baseUrl}/t/${TOKEN}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rpc('tools/list')),
    });
    expect(ok.status).toBe(200);

    const wrong = await fetch(`${baseUrl}/t/not_the_right_token_value_here/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rpc('tools/list')),
    });
    expect(wrong.status).toBe(404);
  });

  it('completes the initialize handshake with a session id', async () => {
    const response = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(
        rpc('initialize', {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'vitest', version: '1.0.0' },
        })
      ),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('mcp-session-id')).toBeTruthy();

    const body = (await response.json()) as { result: Record<string, unknown> };
    expect(body.result.protocolVersion).toBe('2025-06-18');
    expect((body.result.serverInfo as { name: string }).name).toBe('precloak');
    expect(body.result.capabilities).toHaveProperty('tools');
  });

  it('accepts notifications with an empty 202 response', async () => {
    const { status, text } = await post(rpc('notifications/initialized', undefined, null));
    expect(status).toBe(202);
    expect(text).toBe('');
  });

  it('returns method-not-found for unknown methods', async () => {
    const { json } = await post(rpc('resources/list'));
    expect(json.error.code).toBe(-32601);
  });
});

describe('MCP connector — tools', () => {
  it('advertises read-only tools with schemas', async () => {
    const { json } = await post(rpc('tools/list'));
    const tools = json.result.tools as Array<{
      name: string;
      description: string;
      inputSchema: { type: string };
      annotations: { readOnlyHint: boolean };
    }>;

    expect(tools.length).toBeGreaterThanOrEqual(4);
    for (const tool of tools) {
      expect(tool.name.startsWith('precloak_')).toBe(true);
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.description.length).toBeGreaterThan(30);
    }
    expect(tools.map((tool) => tool.name)).toContain('precloak_redact_text');
    // There must never be a tool that hands secrets back to a model.
    expect(tools.map((tool) => tool.name)).not.toContain('precloak_restore');
  });

  it('scans text without ever returning the sensitive values', async () => {
    const result = await callTool('precloak_scan_text', {
      text: 'Mail kim@example.com, my id is LSE-2026-8842 and api_key="example_abc123"',
    });

    const payload = JSON.parse(result.content[0].text) as {
      summary: { total_replacements: number; secrets: number; personal: number };
      handles: Array<{ placeholder: string; category: string; value: string }>;
    };

    expect(payload.summary.total_replacements).toBeGreaterThanOrEqual(3);
    expect(payload.summary.secrets).toBeGreaterThanOrEqual(1);

    // The security property: raw values never appear anywhere in the response.
    const raw = result.content[0].text;
    expect(raw).not.toContain('kim@example.com');
    expect(raw).not.toContain('LSE-2026-8842');
    expect(raw).not.toContain('example_abc123');
    expect(payload.handles.every((handle) => handle.value === '[redacted by Precloak]')).toBe(true);
    expect(payload.handles.some((handle) => handle.placeholder.startsWith('[PC_'))).toBe(true);
  });

  it('redacts text and honours the requested style', async () => {
    const tokenResult = await callTool('precloak_redact_text', {
      text: 'Reach me at kim@example.com',
    });
    const tokenPayload = JSON.parse(tokenResult.content[0].text) as { sanitized_text: string; style: string };
    expect(tokenPayload.sanitized_text).toMatch(/\[PC_EMAIL_1_[A-F0-9]{6}\]/);
    expect(tokenPayload.sanitized_text).not.toContain('kim@example.com');
    expect(tokenPayload.style).toBe('token');

    const surrogate = await callTool('precloak_redact_text', {
      text: 'Reach me at kim@example.com',
      style: 'surrogate',
    });
    const surrogatePayload = JSON.parse(surrogate.content[0].text) as { sanitized_text: string };
    expect(surrogatePayload.sanitized_text).toContain('@example.com');
    expect(surrogatePayload.sanitized_text).not.toContain('kim@example.com');
  });

  it('catches card numbers but not digit strings that fail the checksum', async () => {
    const card = await callTool('precloak_redact_text', {
      text: 'charge 4111 1111 1111 1111 please',
    });
    const cardPayload = JSON.parse(card.content[0].text) as { sanitized_text: string };
    expect(cardPayload.sanitized_text).toContain('[PC_CARD_1_');
    expect(cardPayload.sanitized_text).not.toContain('4111');

    const notACard = await callTool('precloak_redact_text', {
      text: 'order ref 1234 5678 9012 3456 shipped',
    });
    const plainPayload = JSON.parse(notACard.content[0].text) as {
      sanitized_text: string;
      replacements: number;
    };
    expect(plainPayload.sanitized_text).toContain('1234 5678 9012 3456');
    expect(plainPayload.replacements).toBe(0);
  });

  it('flags blocked phrases', async () => {
    const safe = await callTool('precloak_safe_to_send', { text: 'Lunch at noon?' });
    expect(JSON.parse(safe.content[0].text).safe).toBe(true);

    const blocked = await callTool('precloak_safe_to_send', {
      text: 'Send the project blackbird deck',
    });
    const payload = JSON.parse(blocked.content[0].text) as { safe: boolean; blocked_terms_matched: string[] };
    expect(payload.safe).toBe(false);
    expect(payload.blocked_terms_matched[0].toLowerCase()).toBe('project blackbird');
  });

  it('describes the active policy without leaking the configured phrases', async () => {
    const result = await callTool('precloak_policy', {});
    const payload = JSON.parse(result.content[0].text) as Record<string, unknown>;
    expect(payload.style).toBe('token');
    expect(payload.blocked_phrases_configured).toBe(1);
    expect(String(payload.never_restored)).toContain('never');
    expect(result.content[0].text).not.toContain('Blackbird');
    expect(result.content[0].text).not.toContain('Thabo');
  });

  it('rejects invalid tool input and unknown tools', async () => {
    const empty = await callTool('precloak_redact_text', { text: '' });
    expect(empty.isError).toBe(true);

    const missing = await callTool('precloak_scan_text', {});
    expect(missing.isError).toBe(true);

    const { json } = await post(rpc('tools/call', { name: 'precloak_restore', arguments: { text: 'x' } }));
    expect(json.error.code).toBe(-32602);
  });
});
