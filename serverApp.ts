import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  API_KEY_SCOPES,
  CATEGORY_CATALOG,
  SECRET_CATEGORIES,
  apiKeyCreateSchema,
  apiKeyStore,
  buildAlertPayload,
  buildUpstreamCompletionsUrl,
  chatCompletionRequestSchema,
  chunkForStreaming,
  createSseParser,
  formatSseComment,
  formatSseData,
  SSE_HEADERS,
  StreamRestorer,
  apiKeyPolicySchema,
  classifySeverity,
  customRuleInputSchema,
  gatewayStore,
  getHighSeverityCategories,
  isSecretCategory,
  maskSensitiveData,
  parseEnvRestoreCategories,
  restoreChatResponse,
  runMockProvider,
  sanitizeChatRequest,
  scanRequestSchema,
  testRuleSchema,
  updatePolicySchema,
  validateCustomRegex,
  validateUpstreamBaseUrl,
  webhookCreateSchema,
  webhookManager,
  webhookUpdateSchema,
  type ApiKeyRecord,
  type KeyPolicy,
  type ApiKeyScope,
  type ChatCompletionRequest,
  type ChatCompletionResponse,
  type MaskResult,
  type ActivityStatus,
  type DetectionCategory,
  type DetectionPolicyConfig,
  type PublicGatewayConfig,
  type RestorationPolicy,
  type SecretCategory,
} from './src/lib/precloak/index.ts';
import { registerAccountRoutes } from './src/lib/account/routes.ts';
import { accountStore } from './src/lib/account/store.ts';
import { siteStore } from './src/lib/badge/sites.ts';
import { renderVerifyPage } from './src/lib/badge/verifyPage.ts';
import { BADGE_WIDGET_SOURCE } from './src/lib/badge/widget.ts';
import { chargeRequest } from './src/lib/account/meter.ts';

type RequestWithKey = Request & { precloakKey?: ApiKeyRecord };

/** Response for an account that has run out of credits. */
function respondOutOfCredits(res: Response, requestId: string, remaining: number, cost: number): void {
  res.setHeader('X-Precloak-Request-Id', requestId);
  res.setHeader('X-Precloak-Credits-Remaining', String(remaining));
  res.status(402).json({
    error: {
      message: `Not enough credits: this request needs ${cost}, your balance is ${remaining}. Top up in the dashboard to continue.`,
      type: 'insufficient_credits',
      code: 'insufficient_credits',
    },
    precloak: { request_id: requestId, credits_remaining: remaining, credits_required: cost },
  });
}

/**
 * Merges a key's policy on top of the operator policy.
 *
 * The operator policy is the floor and the ceiling for categories: a key may
 * flip any category it likes, but it can never introduce rules the operator did
 * not define, and it can never restore a secret.
 */
function policyForKey(base: DetectionPolicyConfig, key?: ApiKeyRecord): DetectionPolicyConfig {
  const overrides = key?.policy?.enabledCategories;
  if (!overrides) return base;

  const enabledCategories = { ...base.enabledCategories };
  for (const [category, value] of Object.entries(overrides)) {
    if (typeof value === 'boolean' && category in enabledCategories) {
      enabledCategories[category as DetectionCategory] = value;
    }
  }
  return { ...base, enabledCategories };
}

/** Default restore allowlist for a key: its own, else the operator's. */
function restoreDefaultsForKey(cfg: { restoreCategories: DetectionCategory[] }, key?: ApiKeyRecord): DetectionCategory[] {
  const own = key?.policy?.restoreCategories;
  if (!own || own.length === 0) return cfg.restoreCategories;
  return own.filter((category) => !isSecretCategory(category));
}

const MAX_BODY_BYTES = 256 * 1024; // 256 KB strict MVP request limit
const DEFAULT_TIMEOUT_MS = 15_000;

/** Shape used by the streaming path; mirrors the non-streaming route's inputs. */
interface StreamCompletionArgs {
  req: Request;
  res: Response;
  cfg: ReturnType<typeof readRuntimeConfig>;
  requestId: string;
  startNs: bigint;
  requestBody: ChatCompletionRequest;
  sanitizedRequest: ChatCompletionRequest;
  maskResult: MaskResult;
  restorationPolicy: RestorationPolicy;
  creditsRemaining?: number;
}

/**
 * Streaming (SSE) gateway path.
 *
 * Same guarantees as the non-streaming path, plus one problem unique to
 * streaming: a placeholder can be split across two provider deltas. Provider
 * text therefore flows through StreamRestorer, which holds back a small tail
 * until each placeholder is complete, then restores it with the same allowlist
 * rules. Secrets stay masked exactly as they do without streaming.
 */
async function streamChatCompletion({
  req,
  res,
  cfg,
  requestId,
  startNs,
  requestBody,
  sanitizedRequest,
  maskResult,
  restorationPolicy,
  creditsRemaining,
}: StreamCompletionArgs): Promise<void> {
  const model = requestBody.model;
  const completionId = `chatcmpl-pc_${requestId.replace(/^pc_/, '')}`;
  const created = Math.floor(Date.now() / 1000);
  const restorer = new StreamRestorer(maskResult.mapping, restorationPolicy);
  const controller = new AbortController();
  let closed = false;

  const recordEvent = (status: ActivityStatus, httpStatus: number, note?: string) => {
    gatewayStore.recordEvent({
      requestId,
      timestamp: new Date().toISOString(),
      maskedCount: maskResult.maskedCount,
      restoredCount: restorer.stats.restoredCount,
      categories: maskResult.categories,
      processingTimeMs: elapsedMs(startNs),
      status,
      mode: cfg.mockMode ? 'mock' : 'upstream',
      model,
      httpStatus,
      ...(note ? { note } : {}),
    });
  };

  const sendChunk = (content: string, finishReason: string | null = null) => {
    if (closed) return;
    res.write(
      formatSseData({
        id: completionId,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: finishReason }],
      })
    );
  };

  const sendText = (text: string) => {
    if (!text) return;
    sendChunk(text);
  };

  const finish = () => {
    if (closed) return;
    sendChunk('', 'stop');
    const stats = restorer.stats;
    // Comments are ignored by every SSE client, so telemetry cannot break one.
    res.write(
      formatSseComment(
        `precloak request=${requestId} masked=${maskResult.maskedCount} restored=${stats.restoredCount} skipped=${stats.skippedCount}`
      )
    );
    res.write('data: [DONE]\n\n');
    res.end();
    closed = true;
  };

  const fail = (message: string, code: string) => {
    if (closed) return;
    res.write(formatSseData({ error: { message, type: 'gateway_error', code } }));
    res.write('data: [DONE]\n\n');
    res.end();
    closed = true;
  };

  // Client hung up: stop reading the provider rather than burning tokens.
  // Note: we watch the *response* — `req` emits 'close' as soon as the request
  // body is consumed, which would abort every stream immediately.
  res.on('close', () => {
    if (closed || res.writableEnded) return;
    closed = true;
    controller.abort();
  });

  res.writeHead(200, {
    ...SSE_HEADERS,
    'X-Precloak-Request-Id': requestId,
    'X-Precloak-Masked-Count': String(maskResult.maskedCount),
    'X-Precloak-Mode': cfg.mockMode ? 'mock' : 'upstream',
    'X-Precloak-Streaming': 'true',
    ...(typeof creditsRemaining === 'number'
      ? { 'X-Precloak-Credits-Remaining': String(creditsRemaining) }
      : {}),
  });

  // OpenAI's first frame carries the role, so clients can render immediately.
  sendChunk('');

  try {
    if (cfg.mockMode) {
      const mockRun = runMockProvider({ ...sanitizedRequest, precloak: requestBody.precloak });
      const content =
        typeof mockRun.response.choices[0]?.message.content === 'string'
          ? mockRun.response.choices[0].message.content
          : '';

      // Deliberately cut through placeholders to exercise the re-stitcher.
      for (const piece of chunkForStreaming(content, 9)) {
        if (closed) return;
        sendText(restorer.push(piece));
        await new Promise((resolve) => setTimeout(resolve, 12));
      }

      sendText(restorer.flush());
      recordEvent('mock_streamed', 200);
      finish();
      return;
    }

    const validatedUrl = validateUpstreamBaseUrl(cfg.upstreamBaseUrl);
    if (!validatedUrl.ok) {
      recordEvent('blocked', 502, 'Blocked unsafe upstream URL configuration');
      fail(`Upstream provider configuration rejected: ${validatedUrl.reason}`, 'unsafe_upstream_url');
      return;
    }

    const upstreamHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    };
    if (cfg.upstreamApiKey) upstreamHeaders.Authorization = `Bearer ${cfg.upstreamApiKey}`;

    const timeout = setTimeout(() => controller.abort(), cfg.upstreamTimeoutMs);
    const upstreamRes = await fetch(buildUpstreamCompletionsUrl(validatedUrl.url), {
      method: 'POST',
      headers: upstreamHeaders,
      body: JSON.stringify({ ...sanitizedRequest, stream: true }),
      signal: controller.signal,
    });

    if (!upstreamRes.ok || !upstreamRes.body) {
      clearTimeout(timeout);
      recordEvent('error', upstreamRes.status, `Upstream returned HTTP ${upstreamRes.status}`);
      fail(`Upstream provider returned HTTP ${upstreamRes.status}.`, 'upstream_request_failed');
      return;
    }

    const parser = createSseParser();
    const reader = (Readable as unknown as { fromWeb: (s: unknown) => AsyncIterable<Buffer> }).fromWeb(
      upstreamRes.body
    );

    try {
      for await (const buffer of reader) {
        if (closed) return;
        for (const frame of parser.push(buffer.toString('utf8'))) {
          if (frame.data === '[DONE]') continue;
          if (!frame.data) continue;

          let payload: {
            choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
            usage?: unknown;
          };
          try {
            payload = JSON.parse(frame.data);
          } catch {
            continue;
          }

          const delta = payload.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            sendText(restorer.push(delta));
          }
        }
      }
    } finally {
      clearTimeout(timeout);
    }

    sendText(restorer.flush());
    recordEvent('upstream_streamed', 200);
    finish();
  } catch (error) {
    if (closed) return;
    const aborted = error instanceof Error && error.name === 'AbortError';
    recordEvent(aborted ? 'error' : 'error', aborted ? 504 : 502, aborted ? 'Upstream stream timed out' : 'Upstream stream error');
    fail(
      aborted ? 'Upstream provider stream timed out.' : 'Upstream provider stream failed.',
      aborted ? 'upstream_timeout' : 'upstream_error'
    );
  }
}

export interface GatewayRuntimeOptions {
  apiKey?: string;
  upstreamBaseUrl?: string;
  upstreamApiKey?: string;
  mockMode?: boolean;
  restoreCategories?: DetectionCategory[];
  upstreamTimeoutMs?: number;
  /** Extra origins allowed to call the API from a browser. `*` allows any. */
  allowedOrigins?: string[];
}

function readRuntimeConfig(overrides?: GatewayRuntimeOptions) {
  const apiKey = (overrides?.apiKey ?? process.env.PRECLOAK_API_KEY ?? '').trim();
  const upstreamBaseUrl = (overrides?.upstreamBaseUrl ?? process.env.UPSTREAM_BASE_URL ?? '').trim();
  const upstreamApiKey = (overrides?.upstreamApiKey ?? process.env.UPSTREAM_API_KEY ?? '').trim();
  const envMockFlag = (process.env.PRECLOAK_MOCK_MODE ?? '').trim().toLowerCase();

  const mockMode =
    overrides?.mockMode !== undefined
      ? overrides.mockMode
      : envMockFlag === 'true' || upstreamBaseUrl.length === 0;

  const restoreCategories =
    overrides?.restoreCategories !== undefined
      ? overrides.restoreCategories.filter((c) => !isSecretCategory(c))
      : parseEnvRestoreCategories(process.env.PRECLOAK_RESTORE_CATEGORIES);

  const parsedTimeout = Number(process.env.UPSTREAM_TIMEOUT_MS);
  const upstreamTimeoutMs =
    overrides?.upstreamTimeoutMs ??
    (Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 && parsedTimeout <= 120_000
      ? parsedTimeout
      : DEFAULT_TIMEOUT_MS);

  /**
   * Browser callers (a front-end app, a preview iframe, a local demo) need CORS.
   * Node callers never do. Closed by default: an origin is only allowed if the
   * operator names it, so adding a key does not quietly expose the gateway to
   * every page on the internet.
   */
  const allowedOrigins = (
    overrides?.allowedOrigins ??
    (process.env.PRECLOAK_ALLOWED_ORIGINS ?? '').split(',')
  )
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    apiKey,
    upstreamBaseUrl,
    upstreamApiKey,
    mockMode,
    restoreCategories,
    upstreamTimeoutMs,
    allowedOrigins,
  };
}

/**
 * Resolve a request's Origin against the allowlist.
 * Returns the value to echo back, or null when the request must not be allowed.
 */
function matchAllowedOrigin(origin: string, allowed: string[]): string | null {
  if (!origin || allowed.length === 0) return null;
  if (allowed.includes('*')) return '*';
  const normalised = origin.replace(/\/+$/, '');
  if (allowed.includes(normalised)) return normalised;
  // Subdomain wildcard: https://*.example.com
  for (const entry of allowed) {
    if (!entry.includes('*')) continue;
    const [scheme, host] = entry.split('://');
    if (!host) continue;
    const suffix = host.replace(/^\*/, '');
    if (normalised === `${scheme}://${host.replace('*', '')}`) return normalised;
    if (normalised.startsWith(`${scheme}://`) && normalised.slice(scheme.length + 3).endsWith(suffix)) {
      return normalised;
    }
  }
  return null;
}

/**
 * Constant-time token comparison using SHA-256 digests so secret length
 * and prefix timing cannot be leaked.
 */
function timingSafeEqualToken(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function extractBearerOrApiKey(req: Request): string {
  const auth = req.header('authorization') ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const xApiKey = req.header('x-api-key');
  if (typeof xApiKey === 'string') {
    return xApiKey.trim();
  }
  return '';
}

function makeRequestId(): string {
  return `pc_${crypto.randomBytes(6).toString('hex')}`;
}

function elapsedMs(startNs: bigint): number {
  const diff = Number(process.hrtime.bigint() - startNs) / 1_000_000;
  return Math.round(diff * 100) / 100;
}

/**
 * Builds the Express application for Precloak's API gateway.
 * Exported as a factory so automated tests can mount isolated instances.
 */
export function createPrecloakApp(options?: GatewayRuntimeOptions) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (never return raw secrets or encourage sniffing)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // CORS for browser callers, allowlisted per origin. Preflight is answered
  // before auth so a browser can even ask the question.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.header('origin');
    if (!origin) {
      next();
      return;
    }

    const allowed = matchAllowedOrigin(origin, readRuntimeConfig(options).allowedOrigins);
    if (!allowed) {
      // State it plainly instead of letting the browser report a mystery.
      if (req.method === 'OPTIONS') {
        res.status(403).json({
          error: {
            message: `Origin ${origin} is not allowed. Add it to PRECLOAK_ALLOWED_ORIGINS.`,
            type: 'invalid_request_error',
            code: 'origin_not_allowed',
          },
        });
        return;
      }
      next();
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', allowed);
    res.setHeader('Vary', 'Origin');
    if (allowed !== '*') res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'authorization,content-type,x-api-key,stripe-signature'
      );
      res.setHeader('Access-Control-Max-Age', '600');
      res.status(204).end();
      return;
    }

    next();
  });

  // Strict request body size limit to defend against payload abuse
  app.use(express.json({ limit: MAX_BODY_BYTES }));

  // Handle oversized bodies and malformed JSON safely without stack traces
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json({
        error: {
          message: `Request body exceeds maximum allowed size of ${MAX_BODY_BYTES} bytes.`,
          type: 'invalid_request_error',
          code: 'payload_too_large',
        },
      });
      return;
    }
    if (err instanceof SyntaxError && err.status === 400) {
      res.status(400).json({
        error: {
          message: 'Malformed JSON request body.',
          type: 'invalid_request_error',
          code: 'invalid_json',
        },
      });
      return;
    }
    next(err);
  });

  // Optional API-key auth middleware for /api/v1/* endpoints
  /**
   * Authentication for /api/v1/* endpoints.
   *
   * Two credential sources are accepted:
   *  - the operator env key (PRECLOAK_API_KEY), checked in constant time, and
   *  - any active key issued through the dashboard, checked by SHA-256 digest.
   *
   * Auth is enforced as soon as either source exists, so issuing a key can
   * never silently leave the gateway open.
   */
  const authRequired = () => Boolean(readRuntimeConfig(options).apiKey) || apiKeyStore.activeCount() > 0;

  const requireGatewayAuth =
    (scope: ApiKeyScope) => (req: Request, res: Response, next: NextFunction) => {
      const cfg = readRuntimeConfig(options);
      const enforced = Boolean(cfg.apiKey) || apiKeyStore.activeCount() > 0;

      if (!enforced) {
        next();
        return;
      }

      const provided = extractBearerOrApiKey(req);
      if (!provided) {
        res.status(401).json({
          error: {
            message: 'Missing API key. Send Authorization: Bearer <key> or x-api-key: <key>.',
            type: 'authentication_error',
            code: 'unauthorized',
          },
        });
        return;
      }

      if (cfg.apiKey && timingSafeEqualToken(provided, cfg.apiKey)) {
        next();
        return;
      }

      const issued = apiKeyStore.authenticate(provided, scope);
      if (!issued) {
        res.status(401).json({
          error: {
            message: `Invalid, revoked, or out-of-scope API key for the "${scope}" endpoint.`,
            type: 'authentication_error',
            code: 'unauthorized',
          },
        });
        return;
      }

      apiKeyStore.touch(issued);
      (req as RequestWithKey).precloakKey = issued;
      next();
    };

  // --- Customer accounts: signup, sessions, portal ---
  registerAccountRoutes(app);

  // --- The embeddable badge itself ---
  //
  // Served from the API so it works on every host, including runtimes where the
  // static build is served elsewhere. Cacheable, tiny, and identical for everyone.
  app.get('/badge.js', (_req, res) => {
    res.type('application/javascript');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(BADGE_WIDGET_SOURCE);
  });

  // --- Badge verification: public, aggregate-only, no auth ---
  //
  // The badge on a customer's site links here. It answers one question — is this
  // site actually routing its AI traffic through Precloak — using totals, never
  // payloads, never the account's identity.

  app.get('/api/badge/status', (req, res) => {
    const site = siteStore.find(String(req.query.site ?? ''));
    if (!site) {
      res.status(404).json({ verified: false, error: { message: 'Unknown site.', code: 'not_found' } });
      return;
    }

    const account = accountStore.findById(site.accountId);
    if (!account) {
      // The account predates a restart and this browser has not restored it yet.
      res.json({
        verified: false,
        pending: true,
        site: { id: site.id, label: site.label, domain: site.domain },
        note: 'Site registered. Waiting for its owner to reconnect.',
      });
      return;
    }

    const usage = accountStore.usageSeries(site.accountId, 90);
    const cfg = readRuntimeConfig(options);
    res.json({
      verified: true,
      site: { id: site.id, label: site.label, domain: site.domain, since: site.createdAt },
      requests: usage.reduce((sum, bucket) => sum + bucket.requests, 0),
      masked: usage.reduce((sum, bucket) => sum + bucket.masked, 0),
      window: '90d',
      mode: cfg.mockMode ? 'mock' : 'upstream',
      checkedAt: new Date().toISOString(),
    });
  });

  app.get('/verify', (req, res) => {
    const site = siteStore.find(String(req.query.site ?? ''));
    const account = site ? accountStore.findById(site.accountId) : null;
    const usage = site && account ? accountStore.usageSeries(site.accountId, 90) : [];

    res.type('html').send(
      renderVerifyPage({
        site,
        // A site whose account has not been restored yet is neither verified nor
        // a lie: say exactly that.
        pending: Boolean(site) && !account,
        requests: usage.reduce((sum, bucket) => sum + bucket.requests, 0),
        masked: usage.reduce((sum, bucket) => sum + bucket.masked, 0),
        origin: `${req.protocol}://${req.get('host') ?? 'localhost'}`,
      })
    );
  });

  // --- Health & Non-Secret Runtime Config ---

  app.get('/api/health', (_req, res) => {
    const cfg = readRuntimeConfig(options);
    res.json({
      status: 'ok',
      service: 'precloak-gateway',
      mode: cfg.mockMode ? 'mock' : 'upstream',
      auth_required: authRequired(),
      issued_keys: apiKeyStore.activeCount(),
      streaming_supported: true,
      restore_categories: cfg.restoreCategories,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/public', (_req, res) => {
    const cfg = readRuntimeConfig(options);
    const payload: PublicGatewayConfig = {
      mockMode: cfg.mockMode,
      upstreamConfigured: Boolean(cfg.upstreamBaseUrl),
      authRequired: authRequired(),
      restoreCategories: cfg.restoreCategories,
      streamingSupported: true,
      maxBodyBytes: MAX_BODY_BYTES,
      upstreamTimeoutMs: cfg.upstreamTimeoutMs,
      secretCategories: Array.from(SECRET_CATEGORIES) as SecretCategory[],
    };
    res.json(payload);
  });

  // --- Core Privacy Endpoints ---

  /**
   * POST /api/v1/scan
   * Dry-run endpoint that detects and masks sensitive values without contacting
   * any AI provider. Never returns original detected values.
   */
  app.post('/api/v1/scan', requireGatewayAuth('scan'), (req, res) => {
    const startNs = process.hrtime.bigint();
    const requestId = makeRequestId();

    const parsed = scanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const duration = elapsedMs(startNs);
      res.setHeader('X-Precloak-Request-Id', requestId);
      res.setHeader('X-Precloak-Masked-Count', '0');
      res.setHeader('X-Precloak-Processing-Time', `${duration}ms`);
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid scan request.',
          type: 'invalid_request_error',
          code: 'validation_error',
        },
      });
      return;
    }

    const key = (req as RequestWithKey).precloakKey;
    const policy = policyForKey(gatewayStore.getPolicy(), key);
    const maskResult = maskSensitiveData(parsed.data.text, policy);

    // Bill the owning account, if this key belongs to one.
    const charge = chargeRequest(req, {
      endpoint: 'scan',
      maskedCount: maskResult.maskedCount,
      categories: maskResult.categories,
    });
    if (!charge.ok) {
      respondOutOfCredits(res, requestId, charge.remaining, charge.cost);
      return;
    }

    const duration = elapsedMs(startNs);

    // Record safe metadata only (no raw text or matched values)
    gatewayStore.recordEvent({
      requestId,
      timestamp: new Date().toISOString(),
      maskedCount: maskResult.maskedCount,
      restoredCount: 0,
      categories: maskResult.categories,
      processingTimeMs: duration,
      status: 'scanned',
      mode: 'scan',
      httpStatus: 200,
    });

    // Non-blocking dispatch for webhooks explicitly opted into scan alerts
    const highCats = getHighSeverityCategories(maskResult.categories);
    if (highCats.length > 0) {
      void webhookManager.dispatchForIntercept({
        requestId,
        mode: 'scan',
        categories: maskResult.categories,
        maskedCount: maskResult.maskedCount,
      });
    }

    res.setHeader('X-Precloak-Request-Id', requestId);
    res.setHeader('X-Precloak-Masked-Count', String(maskResult.maskedCount));
    res.setHeader('X-Precloak-Processing-Time', `${duration}ms`);
    res.setHeader('X-Precloak-Mode', 'scan');
    if (charge.metered) res.setHeader('X-Precloak-Credits-Remaining', String(charge.remaining));

    res.json({
      request_id: requestId,
      sanitized_text: maskResult.sanitizedText,
      masked_count: maskResult.maskedCount,
      unique_count: maskResult.uniqueCount,
      categories: maskResult.categories,
      detections: maskResult.detections.map((d) => ({
        category: d.category,
        placeholder: d.placeholder,
        rule_name: d.ruleName,
        occurrences: d.occurrences,
      })),
      processing_time_ms: duration,
      ...(charge.metered ? { credits_charged: charge.cost, credits_remaining: charge.remaining } : {}),
    });
  });

  /**
   * POST /api/v1/chat/completions
   * OpenAI-compatible privacy proxy.
   * Masks sensitive values, forwards only sanitized content to either the local
   * Mock Provider or a validated operator-configured upstream provider, and
   * restores strictly permitted non-secret placeholders.
   */
  app.post('/api/v1/chat/completions', requireGatewayAuth('chat'), async (req, res) => {
    const startNs = process.hrtime.bigint();
    const requestId = makeRequestId();
    const cfg = readRuntimeConfig(options);

    const parsed = chatCompletionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      const duration = elapsedMs(startNs);
      res.setHeader('X-Precloak-Request-Id', requestId);
      res.setHeader('X-Precloak-Masked-Count', '0');
      res.setHeader('X-Precloak-Processing-Time', `${duration}ms`);
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid chat completion request.',
          type: 'invalid_request_error',
          code: 'validation_error',
        },
      });
      return;
    }

    const requestBody = parsed.data;

    const key = (req as RequestWithKey).precloakKey;
    const policy = policyForKey(gatewayStore.getPolicy(), key);
    const { sanitizedRequest, maskResult } = sanitizeChatRequest(requestBody, policy);

    // Compute restoration allowlist: secrets are always stripped.
    // In upstream mode, callers may only narrow (intersect) operator policy.
    // In mock mode, allow non-secret interactive testing via precloak.restore_categories.
    const requestedRestore = (requestBody.precloak?.restore_categories ?? []).filter(
      (c) => !isSecretCategory(c)
    );

    let effectiveAllowed: DetectionCategory[];
    if (cfg.mockMode && requestBody.precloak?.restore_categories !== undefined) {
      effectiveAllowed = requestedRestore;
    } else if (requestBody.precloak?.restore_categories !== undefined) {
      const operatorSet = new Set(cfg.restoreCategories);
      effectiveAllowed = requestedRestore.filter((c) => operatorSet.has(c));
    } else {
      effectiveAllowed = restoreDefaultsForKey(cfg, key);
    }

    const restorationPolicy: RestorationPolicy = {
      enabled: effectiveAllowed.length > 0,
      allowedCategories: effectiveAllowed,
      allowSecretRestoration: false, // Hard invariant: never restore secrets automatically
    };

    // Bill the owning account before any provider work happens.
    const charge = chargeRequest(req, {
      endpoint: requestBody.stream === true ? 'stream' : 'chat',
      maskedCount: maskResult.maskedCount,
      categories: maskResult.categories,
    });
    if (!charge.ok) {
      respondOutOfCredits(res, requestId, charge.remaining, charge.cost);
      return;
    }

    if (requestBody.stream === true) {
      await streamChatCompletion({
        req,
        res,
        cfg,
        requestId,
        startNs,
        requestBody,
        sanitizedRequest,
        maskResult,
        restorationPolicy,
        creditsRemaining: charge.metered ? charge.remaining : undefined,
      });
      return;
    }

    try {
      let rawProviderResponse: ChatCompletionResponse;
      let mockReceivedPreview: string | undefined;
      let mockRawReplyPreview: string | undefined;

      if (cfg.mockMode) {
        const mockRun = runMockProvider({
          ...sanitizedRequest,
          precloak: requestBody.precloak,
        });
        rawProviderResponse = mockRun.response;
        mockReceivedPreview = mockRun.receivedPreview;
        mockRawReplyPreview =
          typeof mockRun.response.choices[0]?.message.content === 'string'
            ? mockRun.response.choices[0].message.content
            : undefined;
      } else {
        // Validate operator-configured upstream URL against SSRF rules
        const validatedUrl = validateUpstreamBaseUrl(cfg.upstreamBaseUrl);
        if (!validatedUrl.ok) {
          const duration = elapsedMs(startNs);
          gatewayStore.recordEvent({
            requestId,
            timestamp: new Date().toISOString(),
            maskedCount: maskResult.maskedCount,
            restoredCount: 0,
            categories: maskResult.categories,
            processingTimeMs: duration,
            status: 'blocked',
            mode: 'upstream',
            model: requestBody.model,
            httpStatus: 502,
            note: 'Blocked unsafe upstream URL configuration',
          });
          res.status(502).json({
            error: {
              message: `Upstream provider configuration rejected: ${validatedUrl.reason}`,
              type: 'configuration_error',
              code: 'unsafe_upstream_url',
            },
          });
          return;
        }

        const targetUrl = buildUpstreamCompletionsUrl(validatedUrl.url);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), cfg.upstreamTimeoutMs);

        try {
          const upstreamHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (cfg.upstreamApiKey) {
            upstreamHeaders.Authorization = `Bearer ${cfg.upstreamApiKey}`;
          }

          const upstreamRes = await fetch(targetUrl, {
            method: 'POST',
            headers: upstreamHeaders,
            body: JSON.stringify(sanitizedRequest),
            signal: controller.signal,
          });

          if (!upstreamRes.ok) {
            const duration = elapsedMs(startNs);
            gatewayStore.recordEvent({
              requestId,
              timestamp: new Date().toISOString(),
              maskedCount: maskResult.maskedCount,
              restoredCount: 0,
              categories: maskResult.categories,
              processingTimeMs: duration,
              status: 'error',
              mode: 'upstream',
              model: requestBody.model,
              httpStatus: upstreamRes.status,
              note: `Upstream returned HTTP ${upstreamRes.status}`,
            });
            res.setHeader('X-Precloak-Request-Id', requestId);
            res.setHeader('X-Precloak-Masked-Count', String(maskResult.maskedCount));
            res.setHeader('X-Precloak-Processing-Time', `${duration}ms`);
            res.status(upstreamRes.status).json({
              error: {
                message: `Upstream provider returned HTTP ${upstreamRes.status}.`,
                type: 'upstream_error',
                code: 'upstream_request_failed',
              },
            });
            return;
          }

          rawProviderResponse = (await upstreamRes.json()) as ChatCompletionResponse;
          if (!rawProviderResponse || !Array.isArray(rawProviderResponse.choices)) {
            throw new Error('Upstream response missing valid choices array.');
          }
        } finally {
          clearTimeout(timeout);
        }
      }

      const { response: restoredResponse, stats: restoreStats } = restoreChatResponse(
        rawProviderResponse,
        maskResult,
        restorationPolicy
      );

      // Explicitly drop ephemeral placeholder mapping from local scope when response finishes
      maskResult.mapping.clear();

      const duration = elapsedMs(startNs);

      gatewayStore.recordEvent({
        requestId,
        timestamp: new Date().toISOString(),
        maskedCount: maskResult.maskedCount,
        restoredCount: restoreStats.restoredCount,
        categories: maskResult.categories,
        processingTimeMs: duration,
        status: cfg.mockMode ? 'mock_proxied' : 'upstream_proxied',
        mode: cfg.mockMode ? 'mock' : 'upstream',
        model: restoredResponse.model || requestBody.model,
        httpStatus: 200,
      });

      // Dispatch redacted high-severity webhook alerts asynchronously
      const highCats = getHighSeverityCategories(maskResult.categories);
      if (highCats.length > 0) {
        void webhookManager.dispatchForIntercept({
          requestId,
          mode: cfg.mockMode ? 'mock' : 'upstream',
          categories: maskResult.categories,
          maskedCount: maskResult.maskedCount,
        });
      }

      res.setHeader('X-Precloak-Request-Id', requestId);
      res.setHeader('X-Precloak-Masked-Count', String(maskResult.maskedCount));
      res.setHeader('X-Precloak-Processing-Time', `${duration}ms`);
      res.setHeader('X-Precloak-Mode', cfg.mockMode ? 'mock' : 'upstream');
      if (charge.metered) res.setHeader('X-Precloak-Credits-Remaining', String(charge.remaining));

      res.json({
        ...restoredResponse,
        precloak: {
          request_id: requestId,
          mode: cfg.mockMode ? 'mock' : 'upstream',
          masked_count: maskResult.maskedCount,
          restored_count: restoreStats.restoredCount,
          skipped_restoration_count: restoreStats.skippedCount,
          categories_detected: maskResult.categories,
          restored_categories: restoreStats.restoredCategories,
          processing_time_ms: duration,
          ...(charge.metered ? { credits_charged: charge.cost, credits_remaining: charge.remaining } : {}),
          ...(cfg.mockMode
            ? {
                mock_provider_received: mockReceivedPreview,
                mock_provider_response_raw: mockRawReplyPreview,
              }
            : {}),
        },
      });
    } catch (err) {
      const duration = elapsedMs(startNs);
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      gatewayStore.recordEvent({
        requestId,
        timestamp: new Date().toISOString(),
        maskedCount: maskResult.maskedCount,
        restoredCount: 0,
        categories: maskResult.categories,
        processingTimeMs: duration,
        status: 'error',
        mode: cfg.mockMode ? 'mock' : 'upstream',
        model: requestBody.model,
        httpStatus: isTimeout ? 504 : 502,
        note: isTimeout ? 'Upstream request timed out' : 'Upstream gateway error',
      });

      res.setHeader('X-Precloak-Request-Id', requestId);
      res.setHeader('X-Precloak-Masked-Count', String(maskResult.maskedCount));
      res.setHeader('X-Precloak-Processing-Time', `${duration}ms`);
      res.status(isTimeout ? 504 : 502).json({
        error: {
          message: isTimeout
            ? 'Upstream provider request timed out.'
            : 'Unable to complete upstream provider request.',
          type: 'gateway_error',
          code: isTimeout ? 'upstream_timeout' : 'upstream_error',
        },
      });
    }
  });

  // --- Rules & Policy Management (Dashboard) ---

  app.get('/api/rules', (_req, res) => {
    res.json({
      catalog: CATEGORY_CATALOG,
      policy: gatewayStore.getPolicy(),
    });
  });

  app.put('/api/rules/policy', (req, res) => {
    const parsed = updatePolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid policy update.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    const updated = gatewayStore.updatePolicy({
      enabledCategories: parsed.data.enabledCategories as Partial<Record<DetectionCategory, boolean>> | undefined,
      phoneRegion: parsed.data.phoneRegion,
      configuredNames: parsed.data.configuredNames,
      configuredIdentifiers: parsed.data.configuredIdentifiers,
    });
    res.json({ policy: updated });
  });

  app.post('/api/rules/custom', (req, res) => {
    const parsed = customRuleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid custom rule.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    const regexCheck = validateCustomRegex(parsed.data.pattern, parsed.data.flags ?? 'g');
    if (!regexCheck.ok) {
      res.status(400).json({
        error: {
          message: regexCheck.error,
          type: 'invalid_regex',
        },
      });
      return;
    }

    const now = new Date().toISOString();
    const created = gatewayStore.addCustomRule({
      id: `rule-${crypto.randomBytes(4).toString('hex')}`,
      name: parsed.data.name,
      category: parsed.data.category,
      pattern: parsed.data.pattern,
      flags: regexCheck.normalizedFlags,
      description: parsed.data.description?.trim() || '',
      enabled: parsed.data.enabled,
      createdAt: now,
      updatedAt: now,
    });

    res.status(201).json({ rule: created });
  });

  app.put('/api/rules/custom/:id', (req, res) => {
    const parsed = customRuleInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid rule update.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    const patch = { ...parsed.data };
    if (patch.pattern !== undefined || patch.flags !== undefined) {
      const existing = gatewayStore.getPolicy().customRules.find((r) => r.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: { message: 'Custom rule not found.' } });
        return;
      }
      const regexCheck = validateCustomRegex(
        patch.pattern ?? existing.pattern,
        patch.flags ?? existing.flags ?? 'g'
      );
      if (!regexCheck.ok) {
        res.status(400).json({ error: { message: regexCheck.error, type: 'invalid_regex' } });
        return;
      }
      patch.flags = regexCheck.normalizedFlags;
    }

    const updated = gatewayStore.updateCustomRule(req.params.id, patch);
    if (!updated) {
      res.status(404).json({ error: { message: 'Custom rule not found.' } });
      return;
    }
    res.json({ rule: updated });
  });

  app.delete('/api/rules/custom/:id', (req, res) => {
    const deleted = gatewayStore.deleteCustomRule(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: { message: 'Custom rule not found.' } });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/rules/test', (req, res) => {
    const parsed = testRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid rule test input.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    const regexCheck = validateCustomRegex(parsed.data.pattern, parsed.data.flags ?? 'g');
    if (!regexCheck.ok) {
      res.status(400).json({
        error: {
          message: regexCheck.error,
          type: 'invalid_regex',
        },
      });
      return;
    }

    const tempPolicy = gatewayStore.getPolicy();
    // Test strictly the provided rule against the sample text
    const isolatedPolicy = {
      enabledCategories: Object.fromEntries(
        Object.keys(tempPolicy.enabledCategories).map((k) => [k, k === parsed.data.category || k === 'custom'])
      ) as Record<DetectionCategory, boolean>,
      phoneRegion: tempPolicy.phoneRegion,
      configuredNames: [],
      configuredIdentifiers: [],
      customRules: [
        {
          id: 'temp-test',
          name: 'Rule Preview',
          category: parsed.data.category,
          pattern: parsed.data.pattern,
          flags: regexCheck.normalizedFlags,
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
      ],
    };

    const result = maskSensitiveData(parsed.data.sampleText, isolatedPolicy);
    // Filter detections to the rule preview only (no built-in leaks)
    const previewOnly = result.detections.filter((d) => d.ruleName === 'Rule Preview');
    res.json({
      sanitized_text: result.sanitizedText,
      masked_count: result.maskedCount,
      detections: previewOnly,
      matched: previewOnly.length > 0,
    });
  });

  // --- Safe Activity & Overview Metrics ---

  app.get('/api/activity', (_req, res) => {
    res.json({
      events: gatewayStore.getEvents(150),
    });
  });

  app.get('/api/stats', (_req, res) => {
    res.json(gatewayStore.getStats());
  });

  app.delete('/api/activity/demo', (_req, res) => {
    gatewayStore.clearDemoEvents();
    res.json({ cleared: true, stats: gatewayStore.getStats() });
  });

  // --- Developer API Keys (control plane) ---

  app.get('/api/keys', (_req, res) => {
    res.json({
      keys: apiKeyStore.list(),
      authRequired: authRequired(),
      maxKeys: 20,
      scopes: API_KEY_SCOPES,
      enforceHint:
        apiKeyStore.activeCount() > 0
          ? 'Auth is enforced while at least one key is active.'
          : 'No keys active. /api/v1/* is open until you issue a key or set PRECLOAK_API_KEY.',
    });
  });

  app.post('/api/keys', (req, res) => {
    const parsed = apiKeyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid API key request.',
          type: 'invalid_request_error',
          code: 'validation_error',
        },
      });
      return;
    }

    const issued = apiKeyStore.issue(parsed.data.name, parsed.data.scopes, {
      environment: parsed.data.environment,
      policy: parsed.data.policy as KeyPolicy | undefined,
    });
    if (!issued.ok) {
      res.status(409).json({
        error: { message: issued.error, type: 'invalid_request_error', code: 'key_limit_reached' },
      });
      return;
    }

    res.status(201).json({
      key: issued.value.key,
      // Returned exactly once. Precloak stores only a SHA-256 digest.
      secret: issued.value.secret,
      authRequired: authRequired(),
    });
  });

  app.put('/api/keys/:id/policy', (req, res) => {
    const parsed = apiKeyPolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid key policy.',
          type: 'invalid_request_error',
          code: 'validation_error',
        },
      });
      return;
    }

    const updated = apiKeyStore.setPolicy(req.params.id, parsed.data.policy as KeyPolicy);
    if (!updated) {
      res.status(404).json({
        error: { message: 'Key not found.', type: 'invalid_request_error', code: 'not_found' },
      });
      return;
    }

    // Secret categories are never restorable, whatever a key asks for. Compare
    // against the request, because the store already stripped them.
    const requestedRestore = parsed.data.policy.restoreCategories ?? [];
    const ignoredRestore = requestedRestore.filter((category) => isSecretCategory(category));

    res.json({
      key: updated,
      ...(ignoredRestore.length > 0
        ? {
            warning: `Ignored restore request for secret categories: ${ignoredRestore.join(', ')}. Secrets are never restored.`,
          }
        : {}),
    });
  });

  app.delete('/api/keys/:id', (req, res) => {
    const revoked = apiKeyStore.revoke(req.params.id);
    if (!revoked) {
      res.status(404).json({
        error: {
          message: 'Key not found or already revoked.',
          type: 'invalid_request_error',
          code: 'not_found',
        },
      });
      return;
    }
    res.json({ revoked: true, keys: apiKeyStore.list(), authRequired: authRequired() });
  });

  // --- High-Severity Webhook Alerting ---

  app.get('/api/webhooks', (_req, res) => {
    res.json({
      webhooks: webhookManager.listWebhooks(),
      deliveries: webhookManager.listDeliveries(100),
      highSeverityCategories: Array.from(SECRET_CATEGORIES),
    });
  });

  app.get('/api/webhooks/deliveries', (_req, res) => {
    res.json({
      deliveries: webhookManager.listDeliveries(150),
    });
  });

  app.post('/api/webhooks', (req, res) => {
    const parsed = webhookCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid webhook configuration.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    // Strict SSRF check before accepting any outbound webhook URL
    const urlCheck = validateUpstreamBaseUrl(parsed.data.url);
    if (!urlCheck.ok) {
      res.status(400).json({
        error: {
          message: `Webhook URL rejected: ${urlCheck.reason}`,
          type: 'invalid_webhook_url',
        },
      });
      return;
    }

    const created = webhookManager.createWebhook({
      name: parsed.data.name,
      url: urlCheck.url.toString(),
      signingSecret: parsed.data.signingSecret,
      enabled: parsed.data.enabled,
      minSeverity: parsed.data.minSeverity,
      categories: parsed.data.categories,
      triggerOnScan: parsed.data.triggerOnScan,
    });

    res.status(201).json({ webhook: created });
  });

  app.put('/api/webhooks/:id', (req, res) => {
    const parsed = webhookUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          message: parsed.error.issues[0]?.message ?? 'Invalid webhook update.',
          type: 'invalid_request_error',
        },
      });
      return;
    }

    const patch = { ...parsed.data };
    if (patch.url !== undefined) {
      const urlCheck = validateUpstreamBaseUrl(patch.url);
      if (!urlCheck.ok) {
        res.status(400).json({
          error: {
            message: `Webhook URL rejected: ${urlCheck.reason}`,
            type: 'invalid_webhook_url',
          },
        });
        return;
      }
      patch.url = urlCheck.url.toString();
    }

    const updated = webhookManager.updateWebhook(req.params.id, patch);
    if (!updated) {
      res.status(404).json({ error: { message: 'Webhook not found.' } });
      return;
    }
    res.json({ webhook: updated });
  });

  app.delete('/api/webhooks/:id', (req, res) => {
    const deleted = webhookManager.deleteWebhook(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: { message: 'Webhook not found.' } });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/webhooks/:id/test', async (req, res) => {
    const webhook = webhookManager.getWebhookInternal(req.params.id);
    if (!webhook) {
      res.status(404).json({ error: { message: 'Webhook not found.' } });
      return;
    }

    const dryRun = Boolean(req.body?.dryRun);
    const sampleCats: DetectionCategory[] = ['stripe_key', 'api_key'];
    const severity = classifySeverity(sampleCats) ?? 'critical';
    const payload = buildAlertPayload({
      event: 'precloak.test_alert',
      requestId: makeRequestId(),
      severity,
      mode: 'test',
      categories: sampleCats,
      highSeverityCategories: sampleCats,
      maskedCount: 2,
    });

    const delivery = await webhookManager.sendToWebhook(webhook, payload, { dryRun });
    res.json({ delivery, payload });
  });

  // Final catch-all error handler (never expose internal stack traces)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[precloak] unhandled server error:', err.name);
    if (!res.headersSent) {
      res.status(500).json({
        error: {
          message: 'An internal gateway error occurred.',
          type: 'internal_error',
        },
      });
    }
  });

  return app;
}
