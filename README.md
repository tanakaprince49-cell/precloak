# Precloak | AI Data Privacy Gateway

**Precloak** is a deterministic privacy layer that sits between your application and an AI model provider. It inspects outgoing requests using regular expressions and rule-based patterns (**no AI model calls required**), replaces detected sensitive values with request-scoped placeholders, forwards only the sanitized request to the provider, and optionally restores permitted non-secret placeholders on the way back.

> **Important limitation:** Precloak is a rule-based MVP gateway, not an enterprise DLP guarantee. Regex detection can miss novel formats or produce false positives, and only traffic routed through Precloak receives protection.

---

## Integrating? Read one file

[`INTEGRATE.md`](./INTEGRATE.md) is the whole contract — 3 endpoints, 1 auth header,
3 snippets, 2 error cases. Hand it to a developer or a coding agent instead of the
full README. Setup and deployment: [`INSTALL.md`](./INSTALL.md).

![Integrate in three calls](docs/screenshots/site-landing-integrate.png)

---

## Two products, one engine

| | **Precloak Personal** | **Precloak for Developers** |
| --- | --- | --- |
| Who | Anyone pasting text into ChatGPT, Claude, or Gemini | Teams shipping LLM features |
| Shape | In-browser workspace (`Personal` tab) | OpenAI-compatible HTTP gateway + SDK |
| Runs where | Entirely in the browser tab — no network calls, no backend | Express server you deploy |
| Data path | Your text never leaves the device | Sanitized prompts only reach your provider |
| Highlights | Token / surrogate / blackout styles, private vault, emergency blocklist | Scoped API keys, request-scoped tokens, webhooks, redacted analytics |

Both products call the **same detection engine** (`src/lib/precloak/detector.ts` + `patterns.ts`), so a pattern added for one is automatically available to the other.

---


## Precloak Personal

> **Status: not released.** The Personal tab in the app shows a coming-soon screen — the
> workspace below is built and tested, but it is switched off until it ships. The developer
> edition is the live product.


Personal is a client-side workspace for the everyday case: you are about to paste something into a chat window and it contains an email, a phone number, a customer's name, or a live API key.

Open the **Personal** tab. Nothing it does is sent to a server — the tab performs detection, replacement, storage, and restoration in JavaScript, so there is no Personal endpoint to call and no Personal data to breach.

### The two-step loop

1. **Shield** — paste your text on the left and read the masked version on the right. Copy the masked text into ChatGPT or Claude.
2. **Restore** — paste the model's reply back in. Precloak swaps your real values into the reply, for the categories you allow.

Saving a session stores the placeholder → value map, which is what makes step 2 possible.

### Replacement styles

| Style | Example | Use when |
| --- | --- | --- |
| **Token** | `[PC_EMAIL_1_9F3A2B]` | You want to see exactly what was removed |
| **Surrogate** | `ava.chen@example.com` | The model needs natural text to be useful (stand-ins use only reserved example domains and 555 numbers) |
| **Redact** | `[██████████ EMAIL#1]` | Screenshots and screen shares |

Secrets (`api_key`, `stripe_key`, `github_token`, `aws_access_key`, `slack_token`, `private_key`, `password`, `bearer_token`) are **always** masked as tokens regardless of style — a realistic-looking fake credential is still a credential worth not modelling — and are **never** restorable.

### Your own terms and emergency blocking

- **Names / identifiers / phrases** — case-insensitive whole-word literal matching, compiled through the same `validateCustomRegex` guard the gateway uses.
- **Emergency blocklist** — a hard stop rather than a mask: if the text contains a blocked phrase, copying is refused and the phrase is named. Useful for NDA'd project names or anything under legal hold.

### Vault modes

| Mode | Stored | Trade-off |
| --- | --- | --- |
| Session only (default) | React memory | Restore stops working when the tab closes; protected values never touch disk |
| This device | `localStorage` | Survives reloads; readable by anyone with access to this browser profile |

Personal never writes to `localStorage` when the browser refuses it (sandboxed iframes, locked-down profiles) — it falls back to memory and says so in the Vault tab. Switching back to session mode deletes what was on disk.

---

## Precloak inside the AI apps you already use (connectors)

Add Precloak to Claude or ChatGPT as a **remote MCP connector** — one HTTPS URL, no install, and it
appears in the Claude apps on iOS and Android after your next sign-in.

```bash
PRECLOAK_MCP_TOKEN=$(openssl rand -hex 32) npm run mcp   # → http://localhost:8787
```

Deploy it (Render blueprint + Dockerfile included), then add `https://your-host/mcp` as a custom
connector with the token in an `Authorization: Bearer …` header. Step-by-step, per-app behaviour,
and the security model: [`mcp/README.md`](./mcp/README.md).

Precloak appears to the model as four read-only tools:

| Tool | What the model gets |
|---|---|
| `precloak_scan_text` | What is sensitive in a piece of text — categories, counts, placeholders. Never the values. |
| `precloak_redact_text` | A sanitised copy to work with: `[PC_EMAIL_1_574D4E]`, realistic surrogates, or `[REDACTED]`. |
| `precloak_safe_to_send` | A yes/no gate before anything goes outward, plus which forbidden phrases were hit. |
| `precloak_policy` | The active policy: style, covered categories, count of your custom terms. |

**What a connector cannot do:** it is a tool the model calls, not a keyboard filter. It never sees
the draft you typed into the vendor's app before you send it, so it cannot retroactively scrub a
prompt you already wrote. Precloak-the-connector protects what the AI *writes and sends*, and gives
you a redaction workspace inside the chat. ChatGPT also cannot add custom MCP servers on mobile at
all (web only); Claude's connectors do reach the phone apps.

For masking *before send* there are two paths that do intercept: the **Personal workspace** (paste
once, mask, work in placeholders, restore locally) and the **gateway** (route API traffic through
`/v1/chat/completions` so the provider only ever receives placeholders).

An optional Manifest V3 extension for in-composer masking on the web also lives in
[`extension/`](./extension/README.md) — same engine, zero network access — for people who want the
browser flow as well.

---

## Customer accounts, credits and the dashboard

The developer pack is not a "here's a key, good luck" flow. Clicking **Get API key**, the developer
pack CTA, or the **Dashboard** tab while signed out lands on the account gate; creating an account
issues 2,500 starter credits and opens the portal.

![Account gate](docs/screenshots/portal-gate.png)

**One credit per replaced value, minimum one credit per request.** A clean request still costs a
credit, so a prompt stuffed with secrets can never be underwritten. Credits are metered before the
provider is called: if the balance cannot cover the request the gateway returns `402
insufficient_credits` and nothing is charged, nothing is logged, and no provider request is made.

![Dashboard](docs/screenshots/portal-dashboard.png)

| Tab | What you get |
|---|---|
| **Dashboard** | Credits left with a low-balance warning, requests and masked values in range, 7/14/30-day usage chart, recent requests |
| **API keys** | Create live/test keys (secret shown once, stored as a SHA-256 digest), revoke, per-key call counts |
| **Logs** | Endpoint, masked count, credits, categories, status and key prefix — metadata only, never prompts or values |
| **Billing** | Balance and the Starter / Growth / Scale credit packs |
| **Settings** | Workspace name and the low-credit alert threshold |
| **Support** | API docs, connector guide, support contact |

Every response also reports what it cost: `credits_charged`, `credits_remaining`, and an
`X-Precloak-Credits-Remaining` header, so a client can warn its own users before they hit `402`.

```bash
curl -s localhost:3000/api/auth/signup -H 'content-type: application/json' \
  -d '{"email":"you@company.com","name":"You","password":"correct-horse-battery"}' -c cookies.txt

curl -s localhost:3000/api/account/keys -b cookies.txt \
  -H 'content-type: application/json' -d '{"name":"production","environment":"live"}'
```

Sessions live in an httpOnly, SameSite=Lax cookie (30 days); passwords are scrypt-hashed with a
per-account salt and compared in constant time; sign-in is throttled after repeated failures and
sign-up is capped per IP.

Account state is in-memory in the gateway — no database to run — paired with a **browser mirror**:
the portal keeps your profile, balance and keys in `localStorage` plus a signed restore token, and
replays it to `POST /api/auth/restore` when a restart or a serverless cold start has forgotten you.
So your account and keys survive redeploys on the same browser; *Forget this browser* deletes them.
Set a stable `PRECLOAK_SESSION_SECRET` in production (the tokens are signed with it) and run one
replica — details in [`INSTALL.md`](./INSTALL.md) §9.

![API keys](docs/screenshots/portal-keys.png)

---

## The "Protected by Precloak" badge

Customers put one tag on their site and their visitors get a small pill in the corner:

```html
<script src="https://your-gateway/badge.js" data-site="site_xxx" data-theme="auto" async></script>
```

![Badge on a customer site](docs/screenshots/saas-demo-protected.png)

The pill links to `/verify?site=…`, a public, no-login page that reports *this account's* totals —
requests screened, values masked — so the seal is backed by real traffic rather than a copied
image. An unknown id says "not connected to anything", which is the point.

Widget rules, borrowed from badges that survive real websites: closed shadow root, `all: initial`,
the brand mark inlined as a data URI (no image host, no CSP exception), no fonts, no tracking,
dismissible with the choice remembered, and it follows the visitor's light/dark preference. Served from the API (`GET /badge.js`), so it works on
any host including serverless.

Register a domain under **Dashboard → Badge**; up to five per account. Site ids are mirrored in the
browser alongside the account, so an installed snippet keeps resolving to the same seal after a
restart — but until this build has a database, a *stranger* visiting `/verify` can only see a site
whose owner's browser has restored the account since the last cold start. Runnable demo, including the
side-by-side "what the provider received" view: [`examples/saas-demo`](./examples/saas-demo/README.md).

---

## How the request pipeline works

```text
Your App / SDK
   │  POST /api/v1/chat/completions
   ▼
Precloak Gateway
   1. Authenticates caller (when PRECLOAK_API_KEY is configured)
   2. Validates request payload and size limit (256 KB max)
   3. Applies the caller key's policy on top of the operator policy
   4. Detects secrets, personal data, and custom rules deterministically
   5. Replaces matches with CSPRNG-tagged placeholders (reused per request)
   6. Forwards ONLY the sanitized request to Mock Provider or validated Upstream URL
   7. Restores ONLY explicitly permitted non-secret categories (secrets blocked)
      — streaming: holds back a small tail so placeholders are never split
   8. Clears ephemeral placeholder mapping from memory
   9. Records safe metadata only (ID, counts, categories, timing, status)
   ▼
OpenAI-compatible JSON (or SSE when stream=true) + X-Precloak-* headers
```

---

## Local development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` if you want to customize settings (optional for mock mode):
   ```bash
   cp .env.example .env
   ```
3. Start the full-stack gateway + developer dashboard on port 3000:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`.

### Mock mode (zero AI credits)

When `UPSTREAM_BASE_URL` is empty or `PRECLOAK_MOCK_MODE=true`, Precloak automatically routes `/api/v1/chat/completions` to the built-in local Mock Provider. The Mock Provider echoes the sanitized text it actually received so you can verify that no raw secrets or personal data leave Precloak, and test placeholder restoration end-to-end without spending any API credits.

---

## Environment variables

See `.env.example` for the complete list:

| Variable | Required | Description |
| --- | --- | --- |
| `PRECLOAK_API_KEY` | Optional | When set, all `/api/v1/*` routes require `Authorization: Bearer <key>` or `x-api-key: <key>`. |
| `UPSTREAM_BASE_URL` | Optional | Operator-configured OpenAI-compatible base URL (e.g. `https://api.openai.com/v1`). Validated to block loopback, private, and metadata addresses. |
| `UPSTREAM_API_KEY` | Optional | Server-side bearer token sent to the upstream provider. Never exposed to the browser. |
| `PRECLOAK_MOCK_MODE` | Optional | Set `true` to force the built-in local Mock Provider. |
| `PRECLOAK_RESTORE_CATEGORIES` | Optional | Comma-separated allowlist of non-secret categories to restore automatically (e.g. `email,phone,person_name,personal_id`). Secret categories are always dropped. |
| `UPSTREAM_TIMEOUT_MS` | Optional | Upstream request timeout in milliseconds (default `15000`). |
| `PORT` | Optional | Listening port (default `3000`). |

---

## API documentation

A machine-readable OpenAPI 3.1 description lives in [`openapi.yaml`](./openapi.yaml) — import it into Postman, Insomnia, or any generator to get typed clients. A runnable, dependency-free integration example is in [`examples/saas-quickstart.mjs`](./examples/saas-quickstart.mjs):

```bash
PRECLOAK_MOCK_MODE=true PRECLOAK_API_KEY=demo_key_1234567890 npm run dev
PRECLOAK_KEY=demo_key_1234567890 node examples/saas-quickstart.mjs
```

### `GET /api/health`
Reports gateway availability, active mode (`mock` or `upstream`), whether authentication is required, and streaming support status.

### Authentication & API keys

`/api/v1/*` enforces authentication as soon as **either** a key has been issued through the dashboard **or** `PRECLOAK_API_KEY` is set. Credentials are accepted as `Authorization: Bearer <key>` or `x-api-key: <key>`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/keys` | List issued keys (prefix, scopes, usage). Never returns secrets or digests. |
| `POST /api/keys` | Issue a key. Body: `{ "name": "ci", "scopes": ["scan","chat"] }`. The secret is returned **once**. |
| `PUT /api/keys/:id/policy` | Replace the key's policy: category overrides + default restore allowlist. |
| `DELETE /api/keys/:id` | Revoke immediately. |

Key material (`pc_live_…`) is generated from 16 CSPRNG bytes, stored only as a SHA-256 digest, and compared in constant time. Each key carries a scope allowlist (`scan`, `chat`) and per-key usage counters, both surfaced in the dashboard.

With no active keys and no `PRECLOAK_API_KEY`, the gateway runs open for local development and reports `auth_required: false` from `/api/health`.

### `POST /api/v1/scan`
Dry-run scan that never contacts an AI provider and never returns original detected values.

```bash
curl -X POST http://localhost:3000/api/v1/scan \
  -H "Content-Type: application/json" \
  -d '{"text": "Contact john@example.com, card 4111 1111 1111 1111"}'
```

Response:
```json
{
  "request_id": "pc_a1b2c3d4e5f6",
  "sanitized_text": "Contact [PC_EMAIL_1_9F3A2B] with [PC_STRIPE_KEY_1_4C8D1E]",
  "masked_count": 2,
  "unique_count": 2,
  "categories": ["email", "stripe_key"],
  "detections": [
    { "category": "email", "placeholder": "[PC_EMAIL_1_9F3A2B]", "rule_name": "Email Address", "occurrences": 1 },
    { "category": "stripe_key", "placeholder": "[PC_STRIPE_KEY_1_4C8D1E]", "rule_name": "Stripe Secret Key", "occurrences": 1 }
  ],
  "processing_time_ms": 1.4
}
```

### `POST /api/v1/chat/completions`
OpenAI-compatible chat completion proxy. Inspects `messages` (string and multipart text arrays) and `tool_calls[].function.arguments`.

Response headers: `X-Precloak-Request-Id`, `X-Precloak-Masked-Count`, `X-Precloak-Processing-Time`, `X-Precloak-Mode`.

**Streaming.** Send `stream: true` and the response is `text/event-stream` (`X-Precloak-Streaming: true`). Each `data:` frame is a normal OpenAI `chat.completion.chunk`, already restored for the categories your policy allows. A provider can split a placeholder across two deltas; the gateway holds back a short tail until each token is complete, so a client never renders `[PC_EMA`. The stream ends with `data: [DONE]`, preceded by an SSE comment carrying `request=… masked=… restored=…` (comments are ignored by every SSE client). Secrets stay masked on both paths.

---

## TypeScript SDK

```typescript
import { Precloak } from './sdk/precloak';

const cloak = new Precloak({
  baseURL: process.env.PRECLOAK_URL!,
  apiKey: process.env.PRECLOAK_API_KEY,
});

const result = await cloak.chat.completions.create({
  model: 'precloak-mock-1',
  messages: [
    {
      role: 'user',
      content: 'My email is john@example.com',
    },
  ],
});

console.log(result.choices[0].message.content);
console.log(result._headers);
```

Dry-run scan:
```typescript
const scan = await cloak.scan('My email is john@example.com');
```

Streaming — deltas arrive already restored, and no placeholder is ever cut in half:
```typescript
for await (const event of cloak.chat.completions.stream({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Reply to jane@example.com' }],
  precloak: { restore_categories: ['email'] },
})) {
  process.stdout.write(event.delta);
}
```

### Python SDK

```bash
pip install ./sdk/python      # zero runtime dependencies
```

```python
from precloak import Precloak

pc = Precloak(base_url="https://precloak.internal", api_key="pc_live_...")

safe = pc.protect("Mail kim@example.com about card 4111 1111 1111 1111")
print(safe.text)   # Mail [PC_EMAIL_1_...] about card [PC_CARD_1_...]

for delta in pc.stream([{"role": "user", "content": "Draft a reply to kim@example.com"}]):
    print(delta, end="", flush=True)
```

Same guarantees as the TypeScript client: `protect()` / `scan()`, `chat()`, `stream()`, `health()`,
typed errors with `status` and `code`. Tests: `PRECLOAK_KEY=… pytest sdk/python/tests`.

> Never put upstream provider API keys (`UPSTREAM_API_KEY`) in browser code.

---

## Supported detection categories

**Secrets (blocked from automatic restoration):**
- Private keys and PEM blocks (`private_key`)
- AWS access key IDs (`aws_access_key`)
- GitHub personal access and OAuth tokens (`github_token`)
- Stripe secret/restricted keys (`stripe_key`)
- Slack bot/user/app tokens (`slack_token`)
- Authorization Bearer & JWT tokens (`bearer_token`)
- Provider API keys and labelled API key expressions (`api_key`)
- Labelled password expressions (`password`)
- Payment card numbers, confirmed with a Luhn checksum (`payment_card`)

**Personal information (restoration opt-in):**
- Email addresses (`email`)
- Phone numbers with configurable region profiles: `ALL`, `US`, `UK`, `INTL` (`phone`)
- Configured person names (`person_name`)
- Configured personal identifiers and labelled SSN/passport formats (`personal_id`)

**Custom rules:**
- Developer-defined regular expressions (`custom`) with safety validation against nested quantifiers and invalid syntax.

---

## Automated tests

Run the full Vitest suite — engine, HTTP gateway, mock provider, auth, SSRF, SDK, Personal masking/restore, and API-key lifecycle:

```bash
npm test
```

---

## Known limitations

- **Regex-based detection** can miss obfuscated secrets, unusual formats, or free-form personal information, and can occasionally match benign strings.
- **Phone matching** uses region heuristics and does not cover every international numbering format.
- **Streaming restore is bounded:** the gateway holds back up to 64 characters while waiting for a placeholder to close, and restoration applies to text deltas only (tool-call payloads in a streamed response stay masked).
- **In-memory state:** Custom rules and safe activity logs reset on server restart (no database in MVP).
- **Gateway boundary:** Only requests routed through Precloak receive protection.
- **Connectors are model-invoked:** Precloak-as-connector protects what the AI writes and sends, gate-keeps outbound actions, and redacts on request — it cannot intercept the message you type before you send it. ChatGPT additionally cannot add custom MCP servers on mobile at all (web only).
- **Card detection is checksum-based:** a card number mangled by OCR or with a transcription error will not match, and a rare non-card digit string can pass Luhn.
- **Surrogates are stand-ins, not anonymisation:** a model may still infer facts from surrounding context, and restoration is only as trustworthy as the place you paste the result.
- Always test custom rules and integrations before using in production.

---

## Production build & deployment

**Full instructions — local, container, Node host, Vercel, and how to wire it into your SaaS — are in [`INSTALL.md`](./INSTALL.md).**

```bash
npm run build                          # portal → dist/
NODE_ENV=production npm start          # one process: /api/* + the portal
```

Or the container, which is the recommended path for a real product:

```bash
docker build -f Dockerfile.gateway -t precloak-gateway .
docker run -d -p 3000:3000 \
  -e UPSTREAM_BASE_URL=https://api.openai.com/v1 \
  -e UPSTREAM_API_KEY=sk-... \
  -e PRECLOAK_RESTORE_CATEGORIES=email,phone \
  precloak-gateway
```

Configure `PRECLOAK_API_KEY`, `UPSTREAM_BASE_URL`, `UPSTREAM_API_KEY`, and `PRECLOAK_RESTORE_CATEGORIES` as server-side environment variables or platform secrets. Accounts, credits and keys are held in process memory, so run **one replica** and put TLS in front of it (`Dockerfile` is the separate MCP connector image).
