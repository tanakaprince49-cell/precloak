/**
 * Vercel serverless entry point.
 *
 * The dashboard and the gateway are one Express app. On Vercel the SPA is served
 * statically from `dist/` and every `/api/*` request is rewritten to this
 * function (see vercel.json), so the same routes the local server exposes work in
 * production without a second deployment.
 *
 * Set these in Vercel → Settings → Environment Variables:
 *   PRECLOAK_API_KEY     required in production; without it /api/v1/* is open
 *   UPSTREAM_BASE_URL    your provider (leave unset for mock mode)
 *   UPSTREAM_API_KEY     server-side provider key, never exposed to the browser
 *   PRECLOAK_RESTORE_CATEGORIES  e.g. "email,phone"
 *
 * Caveat worth knowing: this runtime is stateless. Keys, rules and analytics live
 * in memory per instance, so they reset on cold starts and are not shared across
 * concurrent instances. For a long-lived gateway with durable state, deploy the
 * container instead (see Dockerfile / render.yaml).
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPrecloakApp } from '../serverApp.ts';

const app = createPrecloakApp();

type ParsedRequest = IncomingMessage & { body?: unknown; _body?: boolean };

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  const request = req as ParsedRequest;

  // Vercel may hand us an already-parsed JSON body. express.json() honours
  // `req._body` and skips reading, which would otherwise leave `req.body` empty.
  if (request.body !== undefined && request._body !== true) {
    request._body = true;
  }

  app(request as never, res as never);
}
