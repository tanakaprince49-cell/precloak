/**
 * Streamable-HTTP MCP endpoint for Precloak.
 *
 * POST /mcp   JSON-RPC 2.0 (initialize, tools/list, tools/call, ping)
 * GET  /health  liveness + what the connector exposes (no secrets)
 *
 * Auth is a single bearer token, because this is a personal connector: it fits
 * Claude's custom-connector "API key in a request header" mode and needs no
 * OAuth server. Responses are JSON, which is a valid mode of Streamable HTTP for
 * request/response traffic.
 */

import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { readConfig, type CustomerConfig } from './config.ts';
import {
  PROTOCOL_VERSION,
  RPC_ERRORS,
  SERVER_NAME,
  SERVER_VERSION,
  failure,
  initializeResult,
  success,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from './protocol.ts';
import { TOOLS, callTool } from './tools.ts';

const MAX_BODY_BYTES = 512 * 1024;

function timingSafeTokenEquals(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function extractToken(req: Request): string {
  const header = req.header('authorization') ?? '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  const apiKey = req.header('x-api-key');
  if (typeof apiKey === 'string') return apiKey.trim();
  return '';
}

export function createMcpApp(config: CustomerConfig = readConfig()) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: MAX_BODY_BYTES }));

  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json(failure(null, RPC_ERRORS.invalidRequest, 'Request body too large.'));
      return;
    }
    if (err instanceof SyntaxError && err.status === 400) {
      res.status(400).json(failure(null, RPC_ERRORS.parseError, 'Malformed JSON body.'));
      return;
    }
    next(err);
  });

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      server: SERVER_NAME,
      version: SERVER_VERSION,
      protocol: PROTOCOL_VERSION,
      transport: 'streamable-http',
      auth_required: Boolean(config.token),
      tools: TOOLS.map((tool) => tool.name),
      policy: {
        style: config.style,
        custom_terms: config.terms.length + config.identifiers.length,
        blocked_phrases: config.blocklist.length,
      },
      note: 'Precloak never returns original sensitive values and has no restore tool.',
    });
  });

  // GET on the MCP endpoint is reserved for server-initiated streams, which this
  // connector does not use.
  app.get('/mcp', (_req, res) => {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Use POST for MCP messages.' });
  });

  app.use('/mcp', (req: Request, res: Response, next: NextFunction) => {
    if (!config.token) {
      next();
      return;
    }
    const provided = extractToken(req);
    if (!provided || !timingSafeTokenEquals(provided, config.token)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="precloak"');
      res.status(401).json(failure(null, RPC_ERRORS.invalidRequest, 'Invalid or missing bearer token.'));
      return;
    }
    next();
  });

  const handlePost = async (req: Request, res: Response) => {
    const body = req.body as unknown;
    const batch = Array.isArray(body) ? body : [body];

    if (batch.length === 0) {
      res.status(400).json(failure(null, RPC_ERRORS.invalidRequest, 'Empty JSON-RPC payload.'));
      return;
    }
    if (batch.length > 20) {
      res.status(400).json(failure(null, RPC_ERRORS.invalidRequest, 'Batch too large.'));
      return;
    }

    const responses: JsonRpcResponse[] = [];
    let sessionId: string | null = null;

    for (const message of batch) {
      const response = await handleMessage(message, config);
      if (response && 'sessionId' in response) {
        sessionId = response.sessionId ?? null;
        responses.push(response.rpc);
      } else if (response) {
        responses.push(response.rpc);
      }
    }

    if (sessionId) res.setHeader('Mcp-Session-Id', sessionId);

    // Notifications produce no response body.
    if (responses.length === 0) {
      res.status(202).end();
      return;
    }

    res.status(200).json(Array.isArray(body) ? responses : responses[0]);
  };

  app.post('/mcp', handlePost);

  // Capability URL: some clients (notably ChatGPT) can only send "no auth" or
  // OAuth, never a typed bearer header. A long random path segment acts as the
  // credential instead. Same secret as the bearer token, so rotating the env var
  // revokes both. Documented as a tradeoff in mcp/README.md.
  if (config.token) {
    app.post(
      '/t/:token/mcp',
      (req: Request, res: Response, next: NextFunction) => {
        const provided = typeof req.params.token === 'string' ? req.params.token : '';
        if (!provided || !timingSafeTokenEquals(provided, config.token)) {
          // 404 rather than 401: an invalid capability URL should not confirm
          // that a Precloak connector lives here.
          res.status(404).json({ error: 'Not found.' });
          return;
        }
        next();
      },
      handlePost
    );
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  return app;
}

type Handled = { rpc: JsonRpcResponse; sessionId?: string } | null;

async function handleMessage(message: unknown, config: CustomerConfig): Promise<Handled> {
  if (!message || typeof message !== 'object') {
    return { rpc: failure(null, RPC_ERRORS.invalidRequest, 'Not a JSON-RPC message.') };
  }

  const request = message as JsonRpcRequest;
  const isNotification = request.id === undefined || request.id === null;

  if (request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    return { rpc: failure(request.id ?? null, RPC_ERRORS.invalidRequest, 'Invalid JSON-RPC 2.0 request.') };
  }

  switch (request.method) {
    case 'initialize':
      return {
        rpc: success(request.id, initializeResult()),
        sessionId: crypto.randomUUID(),
      };

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;

    case 'ping':
      return isNotification ? null : { rpc: success(request.id, {}) };

    case 'tools/list':
      return isNotification ? null : { rpc: success(request.id, { tools: TOOLS }) };

    case 'tools/call': {
      if (isNotification) return null;
      const params = (request.params ?? {}) as { name?: unknown; arguments?: unknown };
      if (typeof params.name !== 'string') {
        return { rpc: failure(request.id, RPC_ERRORS.invalidParams, 'tools/call requires a "name".') };
      }
      const known = TOOLS.some((tool) => tool.name === params.name);
      if (!known) {
        return { rpc: failure(request.id, RPC_ERRORS.invalidParams, `Unknown tool: ${params.name}`) };
      }
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<
        string,
        unknown
      >;
      try {
        return { rpc: success(request.id, callTool(params.name, args, config)) };
      } catch (error) {
        return {
          rpc: failure(
            request.id,
            RPC_ERRORS.internal,
            error instanceof Error ? `Tool failed: ${error.message}` : 'Tool failed.'
          ),
        };
      }
    }

    default:
      if (isNotification) return null;
      return {
        rpc: failure(request.id, RPC_ERRORS.methodNotFound, `Method not found: ${request.method}`),
      };
  }
}
