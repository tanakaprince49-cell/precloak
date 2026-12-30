import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Precloak, PrecloakError } from '../sdk/precloak.ts';
import { createPrecloakApp } from '../serverApp.ts';
import {
  createDefaultPolicyConfig,
  gatewayStore,
  maskSensitiveData,
  restorePlaceholders,
  validateCustomRegex,
  validateUpstreamBaseUrl,
} from '../src/lib/precloak/index.ts';

function startTestServer(options?: Parameters<typeof createPrecloakApp>[0]) {
  const app = createPrecloakApp(options);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function stopTestServer(server: http.Server) {
  return new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('Precloak Detection & Masking Engine', () => {
  it('detects and masks email addresses', () => {
    const input = 'Please reply to john.smith@example.com for details.';
    const res = maskSensitiveData(input);
    expect(res.maskedCount).toBe(1);
    expect(res.categories).toContain('email');
    expect(res.sanitizedText).not.toContain('john.smith@example.com');
    expect(res.sanitizedText).toMatch(/\[PC_EMAIL_1_[A-F0-9]{6}\]/);
    // Original value must never appear in metadata
    expect(JSON.stringify(res.detections)).not.toContain('john.smith@example.com');
  });

  it('detects US and UK phone numbers based on region config', () => {
    const usPolicy = createDefaultPolicyConfig();
    usPolicy.phoneRegion = 'US';
    const usRes = maskSensitiveData('Call +1 (555) 234-5678 tomorrow.', usPolicy);
    expect(usRes.maskedCount).toBe(1);
    expect(usRes.categories).toContain('phone');
    expect(usRes.sanitizedText).not.toContain('555');

    const ukPolicy = createDefaultPolicyConfig();
    ukPolicy.phoneRegion = 'UK';
    const ukRes = maskSensitiveData('Mobile: +44 7700 900123.', ukPolicy);
    expect(ukRes.maskedCount).toBe(1);
    expect(ukRes.categories).toContain('phone');
    expect(ukRes.sanitizedText).not.toContain('900123');
  });

  it('detects API keys, GitHub, AWS, Stripe, Slack, Bearer tokens, and PEM private keys', () => {
    const fakeKey = ['sk', 'test', '51ExampleFakeStripeKey998877'].join('_');
    const fakeGh = ['ghp', 'FakeExampleTokenValue1234567890'].join('_');
    const fakeAws = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
    const fakeSlack = ['xoxb', '123456789012', '123456789012', 'FakeSlackTokenVal'].join('-');
    const fakeBearer = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.FakeSignature12345';
    const fakePem =
      '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wFAKEKEYEXAMPLE\n-----END PRIVATE KEY-----';

    const input = [
      `stripe=${fakeKey}`,
      `gh=${fakeGh}`,
      `aws=${fakeAws}`,
      `slack=${fakeSlack}`,
      `Authorization: Bearer ${fakeBearer}`,
      fakePem,
    ].join('\n');

    const res = maskSensitiveData(input);
    expect(res.maskedCount).toBe(6);
    expect(res.sanitizedText).not.toContain(fakeKey);
    expect(res.sanitizedText).not.toContain(fakeGh);
    expect(res.sanitizedText).not.toContain(fakeAws);
    expect(res.sanitizedText).not.toContain(fakeSlack);
    expect(res.sanitizedText).not.toContain(fakeBearer);
    expect(res.sanitizedText).not.toContain('MIIBVQIBADAN');
    expect(res.categories).toEqual(
      expect.arrayContaining([
        'stripe_key',
        'github_token',
        'aws_access_key',
        'slack_token',
        'bearer_token',
        'private_key',
      ])
    );
  });

  it('detects labelled passwords without masking ordinary prose stopwords', () => {
    const secretRes = maskSensitiveData('Login using password="fake-demo-password-99"');
    expect(secretRes.maskedCount).toBe(1);
    expect(secretRes.categories).toContain('password');
    expect(secretRes.sanitizedText).not.toContain('fake-demo-password-99');

    const proseRes = maskSensitiveData('Your password is required before continuing.');
    expect(proseRes.maskedCount).toBe(0);
    expect(proseRes.sanitizedText).toBe('Your password is required before continuing.');
  });

  it('handles multiple sensitive values and reuses the same placeholder for repeats', () => {
    const input = 'Send to alice@example.com and cc alice@example.com plus bob@example.org.';
    const res = maskSensitiveData(input);

    expect(res.maskedCount).toBe(3);
    expect(res.uniqueCount).toBe(2);

    const aliceDetection = res.detections.find((d) => d.occurrences === 2);
    expect(aliceDetection).toBeDefined();
    expect(res.sanitizedText.split(aliceDetection!.placeholder).length - 1).toBe(2);
  });

  it('supports enabled/disabled custom patterns and rejects unsafe regexes', () => {
    const policy = createDefaultPolicyConfig();
    policy.customRules = [
      {
        id: 'c1',
        name: 'Internal Code',
        category: 'custom',
        pattern: '\\bINTERNAL-\\d{4}\\b',
        flags: 'g',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'c2',
        name: 'Disabled Rule',
        category: 'custom',
        pattern: '\\bIGNORE-\\d{4}\\b',
        flags: 'g',
        enabled: false,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const res = maskSensitiveData('Code INTERNAL-1042 and IGNORE-9999.', policy);
    expect(res.maskedCount).toBe(1);
    expect(res.sanitizedText).not.toContain('INTERNAL-1042');
    expect(res.sanitizedText).toContain('IGNORE-9999');

    // Unsafe nested quantifier rejected
    const badRegex = validateCustomRegex('(a+)+$', 'g');
    expect(badRegex.ok).toBe(false);
    const invalidSyntax = validateCustomRegex('[unclosed', 'g');
    expect(invalidSyntax.ok).toBe(false);
  });

  it('leaves input with no detections completely unchanged', () => {
    const clean = 'Summarize the benefits of stateless HTTP API design.';
    const res = maskSensitiveData(clean);
    expect(res.maskedCount).toBe(0);
    expect(res.uniqueCount).toBe(0);
    expect(res.detections).toHaveLength(0);
    expect(res.sanitizedText).toBe(clean);
  });
});

describe('Precloak Restoration Security Policies', () => {
  it('returns placeholders unchanged when restoration is disabled', () => {
    const masked = maskSensitiveData('Email: user@example.com');
    const restored = restorePlaceholders(masked.sanitizedText, masked.mapping, {
      enabled: false,
      allowedCategories: ['email'],
    });
    expect(restored.restoredCount).toBe(0);
    expect(restored.restoredText).toBe(masked.sanitizedText);
    expect(restored.restoredText).not.toContain('user@example.com');
  });

  it('restores explicitly enabled non-secret categories only', () => {
    const fakeStripe = ['sk', 'test', '51ExampleFakeKey99'].join('_');
    const masked = maskSensitiveData(`Email: user@example.com, key: ${fakeStripe}`);
    const restored = restorePlaceholders(masked.sanitizedText, masked.mapping, {
      enabled: true,
      allowedCategories: ['email'],
    });
    expect(restored.restoredCount).toBe(1);
    expect(restored.skippedCount).toBe(1);
    expect(restored.restoredText).toContain('user@example.com');
    expect(restored.restoredText).not.toContain('sk_test_51ExampleFakeKey99');
  });

  it('blocks secret restoration by default even if secret category is listed', () => {
    const masked = maskSensitiveData('Key: sk_test_51ExampleFakeKey99, password="demo-password-42"');
    const restored = restorePlaceholders(masked.sanitizedText, masked.mapping, {
      enabled: true,
      allowedCategories: ['stripe_key', 'password'],
    });
    expect(restored.restoredCount).toBe(0);
    expect(restored.skippedCount).toBe(2);
    expect(restored.restoredText).not.toContain('sk_test_51ExampleFakeKey99');
    expect(restored.restoredText).not.toContain('demo-password-42');
  });

  it('enforces cross-request isolation and ignores arbitrary placeholder-looking strings', () => {
    const reqA = maskSensitiveData('Email: alice@example.com');
    const reqB = maskSensitiveData('Email: bob@example.com');
    const fakeToken = '[PC_EMAIL_99_ABCDEF]';

    const attempted = restorePlaceholders(
      `${reqA.sanitizedText} and ${fakeToken}`,
      reqB.mapping,
      {
        enabled: true,
        allowedCategories: ['email'],
      }
    );

    expect(attempted.restoredCount).toBe(0);
    expect(attempted.restoredText).not.toContain('alice@example.com');
    expect(attempted.restoredText).toContain(fakeToken);
  });
});

describe('SSRF Protection', () => {
  it('blocks localhost, private IPs, metadata endpoints, and non-http schemes', () => {
    expect(validateUpstreamBaseUrl('http://localhost:8080').ok).toBe(false);
    expect(validateUpstreamBaseUrl('http://127.0.0.1:11434').ok).toBe(false);
    expect(validateUpstreamBaseUrl('http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateUpstreamBaseUrl('http://10.0.0.5/v1').ok).toBe(false);
    expect(validateUpstreamBaseUrl('http://192.168.1.10/v1').ok).toBe(false);
    expect(validateUpstreamBaseUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateUpstreamBaseUrl('https://user:pass@api.example.com/v1').ok).toBe(false);
    expect(validateUpstreamBaseUrl('https://api.openai.com/v1').ok).toBe(true);
  });
});

describe('Precloak HTTP Gateway, Mock Provider & SDK', () => {
  let openServer: http.Server;
  let openBaseUrl: string;
  let authServer: http.Server;
  let authBaseUrl: string;
  const TEST_API_KEY = 'pc_test_gateway_key_12345';

  beforeAll(async () => {
    const open = await startTestServer({ mockMode: true, restoreCategories: [] });
    openServer = open.server;
    openBaseUrl = open.baseUrl;

    const authed = await startTestServer({
      mockMode: true,
      apiKey: TEST_API_KEY,
      restoreCategories: ['email'],
    });
    authServer = authed.server;
    authBaseUrl = authed.baseUrl;
  });

  afterAll(async () => {
    await stopTestServer(openServer);
    await stopTestServer(authServer);
  });

  it('reports health without leaking credentials', async () => {
    const res = await fetch(`${openBaseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.mode).toBe('mock');
    expect(body.streaming_supported).toBe(true);
  });

  it('runs the full mock provider pipeline proving raw secrets never reach the provider', async () => {
    const fakeEmail = 'jane.doe@example.com';
    const fakeSecret = 'sk_test_51MockPipelineSecret99';

    const cloak = new Precloak({ baseURL: openBaseUrl });
    const result = await cloak.chat.completions.create({
      model: 'precloak-mock-1',
      messages: [
        {
          role: 'user',
          content: `Contact ${fakeEmail}. Key is ${fakeSecret}.`,
        },
      ],
      precloak: {
        restore_categories: ['email', 'stripe_key'], // stripe_key must remain blocked!
        echo_sanitized: true,
      },
    });

    expect(result._headers?.requestId).toMatch(/^pc_/);
    expect(result._headers?.maskedCount).toBe(2);
    expect(result._headers?.mode).toBe('mock');

    // Mock provider MUST receive only placeholders
    expect(result.precloak?.mock_provider_received).not.toContain(fakeEmail);
    expect(result.precloak?.mock_provider_received).not.toContain(fakeSecret);
    expect(result.precloak?.mock_provider_received).toMatch(/\[PC_EMAIL_1_[A-F0-9]{6}\]/);
    expect(result.precloak?.mock_provider_received).toMatch(/\[PC_STRIPE_KEY_1_[A-F0-9]{6}\]/);

    // Final reply restores email (opt-in) but NEVER restores stripe_key
    const reply = result.choices[0].message.content as string;
    expect(reply).toContain(fakeEmail);
    expect(reply).not.toContain(fakeSecret);

    // Activity metadata must NEVER contain original sensitive values
    const eventsJson = JSON.stringify(gatewayStore.getEvents(10));
    expect(eventsJson).not.toContain(fakeEmail);
    expect(eventsJson).not.toContain(fakeSecret);
  });

  it('streams SSE deltas, restores allowed placeholders, and never splits a placeholder', async () => {
    const email = 'stream.user@example.com';
    const secret = ['AKIA', 'IOSFODNN7STREAMX'].join('');
    const card = '4111 1111 1111 1111';

    const res = await fetch(`${openBaseUrl}/api/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({
        model: 'precloak-mock-1',
        stream: true,
        messages: [{ role: 'user', content: `Mail ${email}, card ${card}, key ${secret}.` }],
        precloak: { restore_categories: ['email'] },
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('x-precloak-streaming')).toBe('true');
    expect(res.headers.get('x-precloak-masked-count')).toBe('3');

    const raw = await res.text();
    let assembled = '';
    let frameCount = 0;

    for (const line of raw.split('\n')) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6);
      if (data === '[DONE]') break;
      const chunk = JSON.parse(data);
      frameCount += 1;
      assembled += chunk.choices?.[0]?.delta?.content ?? '';
    }

    expect(frameCount).toBeGreaterThan(3);

    // Placeholders are never cut in half, even though the mock provider chunks
    // straight through them.
    const opens = assembled.split('[PC_').length - 1;
    const wellFormed = assembled.match(/\[PC_[A-Z_]+_\d+_[A-F0-9]{6}\]/g) ?? [];
    expect(opens - wellFormed.length).toBe(0);

    // Allowed category restored; secrets never.
    expect(assembled).toContain(email);
    expect(assembled).not.toContain(secret);
    expect(assembled).not.toContain(card);
    expect(assembled).toMatch(/\[PC_CARD_1_[A-F0-9]{6}\]/);

    // End-of-stream telemetry travels as an SSE comment, which clients ignore.
    expect(raw).toContain(': precloak request=');
  });

  it('streams through the SDK with the same guarantees', async () => {
    const cloak = new Precloak({ baseURL: openBaseUrl });
    const email = 'sdk.stream@example.com';
    let text = '';
    let events = 0;

    for await (const event of cloak.chat.completions.stream({
      model: 'precloak-mock-1',
      messages: [{ role: 'user', content: `Ping ${email} please.` }],
      precloak: { restore_categories: ['email'] },
    })) {
      events += 1;
      text += event.delta;
    }

    expect(events).toBeGreaterThan(2);
    expect(text).toContain(email);
  });

  it('keeps create() as the non-streaming path and says so', async () => {
    const cloak = new Precloak({ baseURL: openBaseUrl });
    await expect(
      cloak.chat.completions.create({
        model: 'precloak-mock-1',
        stream: true,
        messages: [{ role: 'user', content: 'Hello' }],
      })
    ).rejects.toThrow(/chat\.completions\.stream/);
  });

  it('rejects malformed and oversized requests safely', async () => {
    const badJson = await fetch(`${openBaseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid json',
    });
    expect(badJson.status).toBe(400);

    const oversized = await fetch(`${openBaseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'A'.repeat(300_000) }),
    });
    expect(oversized.status).toBe(413);
  });

  it('enforces PRECLOAK_API_KEY authentication when configured', async () => {
    const unauthed = await fetch(`${authBaseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'john@example.com' }),
    });
    expect(unauthed.status).toBe(401);

    const wrongKey = await fetch(`${authBaseUrl}/api/v1/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wrong-key',
      },
      body: JSON.stringify({ text: 'john@example.com' }),
    });
    expect(wrongKey.status).toBe(401);

    const cloak = new Precloak({ baseURL: authBaseUrl, apiKey: TEST_API_KEY });
    const scanRes = await cloak.scan('Email me at john@example.com');
    expect(scanRes.masked_count).toBe(1);
    expect(scanRes.sanitized_text).not.toContain('john@example.com');
    expect(JSON.stringify(scanRes)).not.toContain('john@example.com');
  });

  it('manages webhooks safely, blocks SSRF URLs, hides signing secrets, and simulates redacted alerts', async () => {
    // Reject localhost / metadata webhook URLs
    const badWh = await fetch(`${openBaseUrl}/api/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bad SSRF Hook',
        url: 'http://169.254.169.254/latest/meta-data',
      }),
    });
    expect(badWh.status).toBe(400);

    // Create valid webhook with secret
    const secretVal = 'whsec_super_secret_test_value';
    const createRes = await fetch(`${openBaseUrl}/api/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'SecOps Relay',
        url: 'https://alerts.example.com/hook',
        signingSecret: secretVal,
        minSeverity: 'high',
        triggerOnScan: false,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.webhook.hasSecret).toBe(true);
    // Secret must never be returned to clients
    expect(JSON.stringify(created)).not.toContain(secretVal);

    // Simulate alert test delivery
    const testRes = await fetch(`${openBaseUrl}/api/webhooks/${created.webhook.id}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true }),
    });
    expect(testRes.status).toBe(200);
    const testBody = await testRes.json();
    expect(testBody.delivery.status).toBe('delivered');
    expect(testBody.delivery.deliveryType).toBe('simulated');
    expect(testBody.payload.event).toBe('precloak.test_alert');
    expect(testBody.payload.privacy_notice).toContain('never transmitted');

    // Clean up
    const delRes = await fetch(`${openBaseUrl}/api/webhooks/${created.webhook.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
  });
});

describe('Webhook Signing & Safe CSV Export', () => {
  it('computes deterministic HMAC-SHA256 webhook signatures', async () => {
    const { signWebhookPayload, buildAlertPayload } = await import('../src/lib/precloak/webhooks.ts');
    const payload = buildAlertPayload({
      event: 'precloak.high_severity_intercepted',
      requestId: 'pc_abc123',
      severity: 'critical',
      mode: 'mock',
      categories: ['email', 'stripe_key'],
      highSeverityCategories: ['stripe_key'],
      maskedCount: 2,
    });
    const sig1 = signWebhookPayload(JSON.stringify(payload), 'test-secret');
    const sig2 = signWebhookPayload(JSON.stringify(payload), 'test-secret');
    expect(sig1).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(sig1).toBe(sig2);
  });

  it('neutralizes spreadsheet formula injection and excludes raw values in CSV export', async () => {
    const { buildAuditCsv } = await import('../src/lib/precloak/exportReport.ts');
    const csv = buildAuditCsv(
      [
        {
          requestId: 'pc_csv_1',
          timestamp: '2026-12-29T10:00:00.000Z',
          maskedCount: 2,
          restoredCount: 0,
          categories: ['stripe_key', 'email'],
          processingTimeMs: 1.5,
          status: 'mock_proxied',
          mode: 'mock',
          model: '=HYPERLINK("https://evil.example")',
          isDemo: false,
          httpStatus: 200,
          note: '+cmd|calc',
        },
      ],
      { scope: 'combined', includeDemo: false }
    );
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+cmd|calc");
    expect(csv).toContain('High-Severity Secret Intercepts,1');
    expect(csv).toContain('Zero raw prompts or detected values included');
  });
});
