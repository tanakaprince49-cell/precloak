import { Lock } from 'lucide-react';
import { ApiKeysPanel } from './ApiKeysPanel.tsx';
import { CodeCard } from './CodeCard.tsx';
import type { PublicGatewayConfig } from '../lib/precloak/types.ts';

interface ApiDocsViewProps {
  config: PublicGatewayConfig | null;
  sessionApiKey: string;
  onKeyCreated: (secret: string) => void;
}

export function ApiDocsView({ config, sessionApiKey, onKeyCreated }: ApiDocsViewProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const shownKey = sessionApiKey || 'pc_live_YOUR_KEY';

  /* Every snippet below is verified against the running gateway. Keep them short:
     one call each, no boilerplate, nothing a reader has to scroll past. */

  const maskSnippet = `// 1. Mask text before it is stored, logged or sent anywhere.
const res = await fetch(\`${origin}/api/v1/scan\`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: \`Bearer ${shownKey}\`,
  },
  body: JSON.stringify({ text }),
});

const { sanitized_text, masked_count, credits_remaining } = await res.json();
// "mail kim@acme.test, card 4111 1111 1111 1111"
// → "mail [PC_EMAIL_1_A885B5], card [PC_CARD_1_FBCC04]"`;

  const chatSnippet = `// 2. Chat. The provider sees placeholders; you get allowed values back.
const res = await fetch(\`${origin}/api/v1/chat/completions\`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: \`Bearer ${shownKey}\`,
  },
  body: JSON.stringify({
    model: 'gpt-4o-mini',
    messages,
    precloak: { restore_categories: ['email', 'phone'] }, // secrets stay masked
  }),
});

const { choices, precloak } = await res.json();
console.log(choices[0].message.content, precloak.masked_count);`;

  const streamSnippet = `// 3. Same endpoint with stream: true. Deltas arrive already restored,
// and a placeholder is never cut in half across two chunks.
const res = await fetch(\`${origin}/api/v1/chat/completions\`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    Authorization: \`Bearer ${shownKey}\`,
  },
  body: JSON.stringify({ model: 'gpt-4o-mini', messages, stream: true }),
});

const decoder = new TextDecoder();
for await (const chunk of res.body) {
  for (const line of decoder.decode(chunk, { stream: true }).split('\\n')) {
    if (!line.startsWith('data: ')) continue;
    const data = line.slice(6);
    if (data === '[DONE]') return;
    process.stdout.write(JSON.parse(data).choices?.[0]?.delta?.content ?? '');
  }
}`;

  const openaiSnippet = `// Already using the OpenAI SDK? Move two values and change nothing else.
import OpenAI from 'openai';

const openai = new OpenAI({
  baseURL: '${origin}/api/v1',   // was https://api.openai.com/v1
  apiKey: process.env.PRECLOAK_KEY,      // was your provider key
});

const res = await openai.chat.completions.create({
  model: 'gpt-4o-mini',
  messages,
  precloak: { restore_categories: ['email'] },
});`;

  const pythonSnippet = `# Python, same two calls (pip install ./sdk/python)
from precloak import Precloak

pc = Precloak(base_url="${origin}", api_key=os.environ["PRECLOAK_KEY"])

pc.protect(text).text                                  # masked copy
pc.chat(messages, restore_categories=["email"]).content
for delta in pc.stream(messages):
    print(delta, end="", flush=True)`;

  const badgeSnippet = `<script src="${origin}/badge.js"
        data-site="site_YOUR_ID"
        data-theme="auto" async></script>

<!-- That is the whole install. Register the site on Dashboard -> Badge and
     paste the id above. The pill links to ${origin}/verify, which only says
     "protected" while this account actually has traffic behind it. -->`;

  const errorsSnippet = `// Out of credits: nothing was charged and no provider was called.
if (res.status === 402) {
  const { precloak } = await res.json();  // credits_remaining, credits_required
  return showUpgradePrompt(precloak);
}

// Warn your own users before they hit the wall.
const left = Number(res.headers.get('X-Precloak-Credits-Remaining'));`;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#0B1528] sm:text-4xl">
          API & SDK
        </h1>
        <p className="mt-1.5 text-sm text-[#526480]">
          Three calls. One auth header. That is the whole integration.
        </p>
      </div>

      <div className="lg-surface flex items-start gap-3 rounded-2xl px-5 py-3.5 text-xs text-[#3A5173]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          Provider keys stay server-side in environment variables. Gateway auth is{' '}
          <strong className="font-semibold text-[#0B1528]">
            {config?.authRequired ? 'enforced with PRECLOAK_API_KEY' : 'enforced with account keys'}
          </strong>
          . Send your key as <code className="font-mono text-[11px]">Authorization: Bearer …</code> — never
          from a browser.
        </span>
      </div>

      <ApiKeysPanel currentKey={sessionApiKey} onKeyCreated={onKeyCreated} />

      <section className="lg-surface rounded-3xl overflow-hidden">
        <div className="border-b lg-hairline px-6 py-4">
          <h2 className="font-display text-base font-semibold text-[#0B1528]">Endpoints</h2>
        </div>
        <div className="divide-y divide-blue-200/35 text-xs">
          <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-12 md:items-baseline">
            <span className="font-mono font-semibold text-sky-700 md:col-span-4">POST /api/v1/scan</span>
            <span className="text-[#526480] md:col-span-6">
              Masks text and returns the safe copy plus category metadata. No provider involved.
            </span>
            <span className="text-[#7B8AA3] md:col-span-2 md:text-right">1 credit / value</span>
          </div>
          <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-12 md:items-baseline">
            <span className="font-mono font-semibold text-blue-700 md:col-span-4">
              POST /api/v1/chat/completions
            </span>
            <span className="text-[#526480] md:col-span-6">
              OpenAI-compatible proxy that masks outbound messages and restores allowed values in the reply.
              Add <code className="font-mono text-[11px]">stream: true</code> for SSE.
            </span>
            <span className="text-[#7B8AA3] md:col-span-2 md:text-right">1 credit / value</span>
          </div>
          <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-12 md:items-baseline">
            <span className="font-mono font-semibold text-[#0B1528] md:col-span-4">GET /api/health</span>
            <span className="text-[#526480] md:col-span-6">
              Status, mode (mock or upstream) and the configured restore categories.
            </span>
            <span className="text-[#7B8AA3] md:col-span-2 md:text-right">free</span>
          </div>
        </div>
        <div className="border-t lg-hairline px-6 py-3 text-[11px] text-[#7B8AA3]">
          Minimum one credit per request. Every response returns{' '}
          <code className="font-mono">credits_charged</code> and <code className="font-mono">credits_remaining</code>.
        </div>
      </section>

      <div className="space-y-4">
        <h2 className="font-display text-base font-semibold text-[#0B1528]">Integrate in three calls</h2>
        <CodeCard title="1 — Mask text" hint="Use this on your write path, before storage or logging." code={maskSnippet} />
        <CodeCard title="2 — Chat completion" hint="Placeholders out, allowed values back." code={chatSnippet} />
        <CodeCard title="3 — Streaming" hint="Same endpoint, SSE deltas, restored." code={streamSnippet} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <CodeCard title="Already on the OpenAI SDK" code={openaiSnippet} />
        <CodeCard title="Python" code={pythonSnippet} />
      </div>

      <CodeCard
        title="Credits & errors"
        hint="The only two statuses your product must handle: 401 and 402."
        code={errorsSnippet}
      />

      <CodeCard
        title="Protected by Precloak — badge"
        hint="A small pill in the corner of your site, linked to a verification page backed by your real traffic."
        code={badgeSnippet}
      />
    </div>
  );
}
