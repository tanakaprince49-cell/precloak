import { useState } from 'react';
import { Check, Copy, Lock } from 'lucide-react';
import { ApiKeysPanel } from './ApiKeysPanel.tsx';
import type { PublicGatewayConfig } from '../lib/precloak/types.ts';

interface ApiDocsViewProps {
  config: PublicGatewayConfig | null;
  sessionApiKey: string;
  onKeyCreated: (secret: string) => void;
}

export function ApiDocsView({ config, sessionApiKey, onKeyCreated }: ApiDocsViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const shownKey = sessionApiKey || 'YOUR_PRECLOAK_API_KEY';

  const curlScan = `curl -X POST ${origin}/api/v1/scan \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${shownKey}" \\
  -d '{"text": "<your input text>"}'`;

  const curlChat = `curl -X POST ${origin}/api/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${shownKey}" \\
  -d '{
    "model": "precloak-mock-1",
    "messages": [{"role": "user", "content": "<your message>"}]
  }'`;

  const sdkSnippet = `import { Precloak } from "./sdk/precloak";

const cloak = new Precloak({
  baseURL: process.env.PRECLOAK_URL!,
  apiKey: process.env.PRECLOAK_API_KEY!,
});

const result = await cloak.chat.completions.create({
  model: "your-model",
  messages: [{ role: "user", content: userMessage }],
});

console.log(result.choices[0].message.content);
console.log(result._headers);`;

  const envBlock = `UPSTREAM_BASE_URL=
UPSTREAM_API_KEY=
PRECLOAK_API_KEY=
PRECLOAK_RESTORE_CATEGORIES=
PRECLOAK_ALERT_WEBHOOK_URL=
PRECLOAK_ALERT_WEBHOOK_SECRET=`;

  const nodeSnippet = `// Any OpenAI-compatible client works - just move the baseURL.
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${origin}/api/v1",
  apiKey: process.env.PRECLOAK_API_KEY,
});

const res = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: userMessage }],
  precloak: { restore_categories: ["email", "phone"] },
});

console.log(res.precloak?.masked_count, res.precloak?.categories_detected);`;

  const pythonSnippet = `# Same request, no SDK required.
import os, requests

res = requests.post(
    "${origin}/api/v1/chat/completions",
    headers={"Authorization": f"Bearer {os.environ['PRECLOAK_API_KEY']}"},
    json={
        "model": "gpt-4o-mini",
        "messages": [{"role": "user", "content": user_message}],
        "precloak": {"restore_categories": ["email"]},
    },
    timeout=30,
)

body = res.json()
print(body["precloak"]["masked_count"], body["choices"][0]["message"]["content"])`;

  const streamSnippet = `// Same base URL. Deltas arrive already restored, and a placeholder
// is never cut in half across two chunks.
const stream = await fetch("${origin}/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: \`Bearer \${process.env.PRECLOAK_API_KEY}\`,
  },
  body: JSON.stringify({
    model: "gpt-4o-mini",
    stream: true,
    messages: [{ role: "user", content: userMessage }],
    precloak: { restore_categories: ["email", "phone"] },
  }),
});

for await (const chunk of stream.body!) {
  process.stdout.write(new TextDecoder().decode(chunk));
}`;

  const keyPolicySnippet = `# Each key carries its own policy: one deployment, many tenants.
curl -X PUT ${origin}/api/keys/key_abc123/policy \\
  -H "Content-Type: application/json" \\
  -d '{
    "policy": {
      "enabledCategories": { "phone": false },
      "restoreCategories": ["email"]
    }
  }'

# Issue a staging key instead of a live one:
curl -X POST ${origin}/api/keys \\
  -H "Content-Type: application/json" \\
  -d '{"name":"staging","environment":"test"}'`;

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const renderCodeBlock = (id: string, title: string, code: string) => (
    <div className="lg-surface rounded-3xl overflow-hidden transition-transform duration-200 hover:-translate-y-0.5">
      <div className="flex items-center justify-between border-b lg-hairline px-5 py-3.5">
        <span className="text-xs font-semibold text-[#1E3A63]">{title}</span>
        <button
          type="button"
          onClick={() => handleCopy(code, id)}
          className="btn-secondary-saas inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold"
        >
          {copiedId === id ? (
            <>
              <Check className="h-3 w-3 text-blue-600" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto bg-white/35 p-5 font-mono text-xs leading-6 text-[#18294A]">
        {code}
      </pre>
    </div>
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1528] sm:text-4xl">
          API & SDK
        </h1>
        <p className="mt-1.5 text-sm text-[#526480]">
          Drop-in OpenAI-compatible endpoints, headers, and TypeScript client integration.
        </p>
      </div>

      <div className="lg-surface flex items-start gap-3 rounded-2xl px-5 py-3.5 text-xs text-[#3A5173]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          Upstream provider keys stay strictly server-side via environment variables. Auth is currently{' '}
          <strong className="font-semibold text-[#0B1528]">
            {config?.authRequired ? 'enforced via PRECLOAK_API_KEY' : 'open for local preview'}
          </strong>
          .
        </span>
      </div>

      <ApiKeysPanel currentKey={sessionApiKey} onKeyCreated={onKeyCreated} />

      <section className="lg-surface rounded-3xl overflow-hidden">
        <div className="border-b lg-hairline px-6 py-4">
          <h2 className="font-display text-base font-semibold text-[#0B1528]">Endpoints</h2>
        </div>
        <div className="divide-y divide-blue-200/35 text-xs">
          <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-3">
            <span className="font-mono font-semibold text-blue-700">POST /api/v1/chat/completions</span>
            <span className="text-[#526480] md:col-span-2">
              OpenAI-compatible proxy that masks messages and tool arguments before forwarding. Send{' '}
              <code className="font-mono text-[11px]">stream: true</code> for SSE deltas — restored, never split
              mid-placeholder.
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-3">
            <span className="font-mono font-semibold text-sky-700">POST /api/v1/scan</span>
            <span className="text-[#526480] md:col-span-2">
              Dry-run scan returning sanitized text and category/placeholder metadata without contacting any provider.
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-3">
            <span className="font-mono font-semibold text-[#0B1528]">GET /api/health</span>
            <span className="text-[#526480] md:col-span-2">
              Returns service status, active mode (mock vs upstream), and configured non-secret restoration categories.
            </span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {renderCodeBlock('curl-chat', 'cURL — Chat completions proxy', curlChat)}
        {renderCodeBlock('curl-scan', 'cURL — Dry-run scan', curlScan)}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {renderCodeBlock('sdk-ts', 'TypeScript SDK (sdk/precloak.ts)', sdkSnippet)}
        {renderCodeBlock('env-vars', 'Environment variables (.env)', envBlock)}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {renderCodeBlock('node-openai', 'Node - official OpenAI SDK', nodeSnippet)}
        {renderCodeBlock('python-requests', 'Python - requests', pythonSnippet)}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {renderCodeBlock('stream-sse', 'Streaming (SSE)', streamSnippet)}
        {renderCodeBlock('key-policy', 'Per-key policy & environments', keyPolicySnippet)}
      </div>
    </div>
  );
}
