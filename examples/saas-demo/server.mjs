/**
 * A tiny SaaS, protected by Precloak.
 *
 * This is the shape your product takes: your server holds the Precloak key, your
 * customer's message goes to Precloak instead of straight to OpenAI, and the badge
 * sits in the corner so their customers can see the guarantee.
 *
 * Run:
 *   PRECLOAK_URL=http://localhost:3000 \
 *   PRECLOAK_KEY=pc_live_... \
 *   PRECLOAK_SITE=site_... \
 *   node examples/saas-demo/server.mjs
 *
 * No dependencies. Node 18+.
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 4321;
const PRECLOAK_URL = (process.env.PRECLOAK_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const PRECLOAK_KEY = process.env.PRECLOAK_KEY ?? '';
const PRECLOAK_SITE = process.env.PRECLOAK_SITE ?? '';

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    const html = await readFile(path.join(__dirname, 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      html
        // The only two things the page needs from the server: where the gateway is
        // and which registered site this badge belongs to. The API key never
        // leaves the server.
        .replaceAll('__PRECLOAK_URL__', PRECLOAK_URL)
        .replaceAll('__PRECLOAK_SITE__', PRECLOAK_SITE || 'site_unregistered')
    );
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/reply') {
    const body = await readBody(req);
    const message = typeof body?.message === 'string' ? body.message : '';
    if (!message.trim()) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Message is required.' }));
      return;
    }

    const started = Date.now();
    try {
      const upstream = await fetch(`${PRECLOAK_URL}/api/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${PRECLOAK_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content: 'You are a support agent. Reply in two sentences and never echo secrets.',
            },
            { role: 'user', content: message },
          ],
          // The email may come back so the reply reads naturally. Card numbers and
          // API keys are never restorable, whatever this list says.
          precloak: { restore_categories: ['email'], echo_sanitized: true },
        }),
      });

      const payload = await upstream.json();

      if (upstream.status === 402) {
        res.writeHead(402, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Out of Precloak credits.', details: payload.precloak }));
        return;
      }
      if (!upstream.ok) {
        res.writeHead(upstream.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: payload?.error?.message ?? 'Gateway error.' }));
        return;
      }

      const meta = payload.precloak ?? {};
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          reply: payload.choices?.[0]?.message?.content ?? '',
          // What the AI provider actually received, straight from the gateway.
          providerSaw: meta.mock_provider_received ?? meta.echoed_sanitized ?? '(hidden in upstream mode)',
          masked: meta.masked_count ?? 0,
          restored: meta.restored_count ?? 0,
          categories: meta.categories_detected ?? [],
          creditsRemaining: meta.credits_remaining ?? null,
          ms: Date.now() - started,
        })
      );
    } catch (error) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Could not reach Precloak: ${error.message}` }));
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Demo SaaS on http://localhost:${PORT} → gateway ${PRECLOAK_URL}`);
  if (!PRECLOAK_KEY) console.log('warning: PRECLOAK_KEY is empty, the gateway will reject the call');
  if (!PRECLOAK_SITE) console.log('warning: PRECLOAK_SITE is empty, the badge will link to an unverified page');
});
