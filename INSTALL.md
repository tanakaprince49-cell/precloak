# Install Precloak into your SaaS

Everything below is copy-paste. It takes about ten minutes end to end: run the
gateway, create your own account in the portal, mint an API key, then point your
product's AI calls at it.

Precloak is **one Node process** that serves two things:

| Surface | What it is | Where it lives |
|---|---|---|
| Gateway API | `POST /api/v1/scan` (mask text, no AI involved) and `POST /api/v1/chat/completions` (OpenAI-compatible proxy that masks on the way out and restores on the way back) | `/api/*` |
| Customer portal | Signup, credits, API keys, request logs, billing, settings | `/` (React SPA) |

Your product talks to the gateway. The gateway talks to your AI provider. Your
provider therefore only ever receives placeholders.

---

## 0. Prerequisites

- **Node 22+** (`node -v`) and npm — or Docker, if you prefer the container path.
- An OpenAI-compatible provider: base URL + API key (OpenAI, Azure OpenAI,
  OpenRouter, Groq, vLLM, Ollama with the OpenAI shim, …). Not needed to kick the
  tyres — mock mode works with nothing.
- Port 3000 free locally (or set `PORT`).

```bash
git clone https://github.com/tanakaprince49-cell/precloak.git
cd precloak
npm install --legacy-peer-deps
```

`--legacy-peer-deps` matters on npm 10; the repo ships an `.npmrc` with the same
setting, so a plain `npm install` usually works too.

---

## 1. Run it locally first

```bash
cp .env.example .env
```

Open `.env` and set, at minimum:

```ini
PRECLOAK_MOCK_MODE=true            # fake provider responses; flip to false in prod
PRECLOAK_API_KEY=                  # leave blank in dev — /api/v1/* is open locally
```

```bash
npm run dev                        # tsx server.ts, hot-reloads the portal
open http://localhost:3000
```

Click **Get API key** in the header. You will be asked to create an account
before you see anything — that is the gate, on purpose. Sign up with any email,
get **2,500 starter credits**, and land on the dashboard.

Then create a key on the **API keys** tab, and prove the whole loop:

```bash
export PRECLOAK_URL=http://localhost:3000
export PRECLOAK_KEY=pc_live_...        # the secret shown once when you created the key

curl -s $PRECLOAK_URL/api/v1/scan \
  -H "Authorization: Bearer $PRECLOAK_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"text":"Mail kim@acme.test, card 4111 1111 1111 1111"}'
```

```json
{
  "sanitized_text": "Mail [PC_EMAIL_1_A885B5], card [PC_CARD_1_FBCC04]",
  "masked_count": 2,
  "categories": ["email", "payment_card"],
  "credits_charged": 2,
  "credits_remaining": 2498
}
```

Two values replaced, two credits spent. The original values are **not** in that
response, and never will be — `scan` reports what it found, not what it found.

---

## 2. Point it at your real provider

Turn mock mode off and give the gateway your provider credentials. These stay
server-side; they are never exposed to a browser.

```ini
PRECLOAK_MOCK_MODE=false
UPSTREAM_BASE_URL=https://api.openai.com/v1
UPSTREAM_API_KEY=sk-proj-...
UPSTREAM_TIMEOUT_MS=15000
PRECLOAK_RESTORE_CATEGORIES=email,phone,person_name
```

`PRECLOAK_RESTORE_CATEGORIES` is the default allowlist for what may be put back
in the provider's reply. **Secret categories are never restorable** — not by
this setting, not by a per-key policy, not by a request parameter. `api_key`,
`github_token`, `aws_access_key`, `stripe_key`, `slack_token`, `private_key`,
`password`, `bearer_token` are stripped at write time so behaviour always matches
what the UI claims.

Restart, then:

```bash
curl -s $PRECLOAK_URL/api/v1/chat/completions \
  -H "Authorization: Bearer $PRECLOAK_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role":"user","content":"Draft a reply to kim@acme.test about the failed card 4111 1111 1111 1111"}],
    "precloak": {"restore_categories": ["email"]}
  }'
```

The provider saw `[PC_EMAIL_1_…]` and `[PC_CARD_1_…]`. Your app gets the email
restored (it was on the allowlist) and the card number still masked.

---

## 3. Deploy it

Pick one. The gateway keeps accounts, sessions and credit balances **in process
memory today**, so whichever you choose: run **one replica** behind TLS.

### 3a. Container (recommended for a real product)

```bash
docker build -f Dockerfile.gateway -t precloak-gateway .

docker run -d --name precloak --restart unless-stopped \
  -p 3000:3000 \
  -e PRECLOAK_API_KEY=$(openssl rand -hex 32) \
  -e PRECLOAK_MOCK_MODE=false \
  -e UPSTREAM_BASE_URL=https://api.openai.com/v1 \
  -e UPSTREAM_API_KEY=sk-proj-... \
  -e PRECLOAK_RESTORE_CATEGORIES=email,phone \
  precloak-gateway
```

Works unchanged on Fly.io, Railway, Hetzner, ECS, Kubernetes — anything that runs
a container with a health check on `GET /api/health`. Put it behind your
existing TLS terminator, give it a real hostname (e.g. `precloak.internal`, or
`ai-gateway.yourapp.com`), and scale to exactly **1** instance.

### 3b. Plain Node host (VPS, PM2, systemd)

```bash
npm ci --legacy-peer-deps
npm run build                      # builds the portal into dist/
NODE_ENV=production npm start      # tsx server.ts — serves dist/ + /api/*
```

`npm start` serves the built portal when `NODE_ENV=production`, so one process
covers both the API and the dashboard. (It runs TypeScript through `tsx`; plain
`node server.ts` only works on Node 22.18+ and is not the supported path.)

### 3c. Vercel

The repo already has `vercel.json` and `api/index.ts`, so `vercel --prod` works.
Set `PRECLOAK_API_KEY`, `UPSTREAM_BASE_URL`, `UPSTREAM_API_KEY` and
`PRECLOAK_RESTORE_CATEGORIES` in Project → Settings → Environment Variables.

**Read this before you bill anyone on Vercel:** the serverless runtime is
stateless. Keys, accounts and credit balances reset on cold start and are not
shared between concurrent instances, so the credits on a customer's dashboard
will not survive. Vercel is fine for a demo or the portal front end; run the
gateway on the container path if credits must be durable.

### 3d. Self-host beside your app over a private network

If your SaaS already runs in a VPC, do not expose Precloak to the internet at
all — bind it to the private network and let only your backend reach it:

```bash
docker run -d --network internal --name precloak \
  -e PRECLOAK_MOCK_MODE=false -e UPSTREAM_BASE_URL=... -e UPSTREAM_API_KEY=... \
  precloak-gateway
```

Then call `http://precloak:3000` from your API service. Browsers never see it,
so there is no CORS surface and no key in client code.

---

## 4. Wire it into your SaaS

Your backend calls Precloak with an API key. **Never** put that key in browser
code, and never put your provider key anywhere but the gateway's environment.

### 4a. Node / TypeScript — the SDK in this repo

`sdk/precloak.ts` is a zero-dependency client. It is not published to npm, so
either copy the file into your source tree, or import the path if you vendor the
repo as a workspace package.

```ts
import { Precloak } from './vendor/precloak.ts';

const pc = new Precloak({
  baseURL: process.env.PRECLOAK_URL!,      // https://precloak.internal
  apiKey: process.env.PRECLOAK_KEY!,       // pc_live_…
});

// Write path: mask before the text is stored, logged, or sent anywhere.
const safe = await pc.scan(userPastedText);
await db.tickets.insert({ body: safe.sanitized_text, masked: safe.masked_count });

// Read path: completion with placeholders already restored where allowed.
const reply = await pc.chat.completions.create({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: prompt }],
  precloak: { restore_categories: ['email', 'phone'] },
});

// Streaming: deltas arrive restored, and a placeholder split across two
// deltas is held back until it is complete.
for await (const event of pc.chat.completions.stream({ model: 'gpt-4o-mini', messages })) {
  res.write(event.delta);
}
```

### 4b. The one-line migration: keep your OpenAI client

The endpoint is OpenAI-shaped, so most teams change two lines and nothing else:

```ts
import OpenAI from 'openai';

const openai = new OpenAI({
  baseURL: `${process.env.PRECLOAK_URL}/api/v1`,   // was https://api.openai.com/v1
  apiKey: process.env.PRECLOAK_KEY!,               // was your provider key
});

// Nothing else changes. Masking, restoration and credit metering are now in
// the path, and your provider key is no longer in your app at all.
const completion = await openai.chat.completions.create({ model: 'gpt-4o-mini', messages });
```

The same trick works for the Python OpenAI SDK, LangChain's `OpenAI` /
`ChatOpenAI` (pass `base_url` + `api_key`), and LlamaIndex.

### 4c. Python — the SDK in this repo

```bash
pip install ./sdk/python          # zero runtime dependencies, Python 3.9+
```

```python
from precloak import Precloak, PrecloakError

pc = Precloak(base_url="https://precloak.internal", api_key="pc_live_...")

safe = pc.protect("Customer kim@example.com, card 4111 1111 1111 1111")
print(safe.text, safe.categories)          # placeholders, ['email', 'payment_card']

result = pc.chat(
    [{"role": "user", "content": "Reply to kim@example.com about the failed card"}],
    restore_categories=["email"],
)
print(result.content)

for delta in pc.stream([{"role": "user", "content": "…"}], restore_categories=["email"]):
    print(delta, end="", flush=True)

try:
    pc.chat(messages)
except PrecloakError as exc:
    print(exc.status, exc.code, exc.message)   # 402 insufficient_credits …
```

### 4d. Raw HTTP, any language

```bash
curl -s $PRECLOAK_URL/api/v1/scan \
  -H "Authorization: Bearer $PRECLOAK_KEY" -H 'Content-Type: application/json' \
  -d '{"text":"…"}'

curl -N -s $PRECLOAK_URL/api/v1/chat/completions \
  -H "Authorization: Bearer $PRECLOAK_KEY" -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' \
  -d '{"model":"gpt-4o-mini","stream":true,"messages":[{"role":"user","content":"…"}]}'
```

Add `x-api-key: <key>` instead of `Authorization: Bearer` if that suits your
gateway; both are accepted. The OpenAPI spec is at [`openapi.yaml`](./openapi.yaml)
and a runnable end-to-end script at
[`examples/saas-quickstart.mjs`](./examples/saas-quickstart.mjs).

---

## 5. Multi-tenant setup (per customer, per key)

Each customer gets their own account and their own keys, so credits, logs and
policy cannot leak across tenants. Your backend can create them over HTTP, or you
can let customers self-serve on the portal.

```bash
# one account per customer (do this once, when the tenant signs up)
curl -s $PRECLOAK_URL/api/auth/signup -c tenant.jar \
  -H 'Content-Type: application/json' \
  -d '{"email":"ops@customer.com","name":"Customer","password":"a-long-password"}'

# one key per account — the secret is returned once, store it in your secret manager
curl -s $PRECLOAK_URL/api/account/keys -b tenant.jar \
  -H 'Content-Type: application/json' \
  -d '{"name":"production","environment":"live","scopes":["scan","chat"]}'
```

Then constrain what that key is allowed to do:

```bash
curl -s -X PUT $PRECLOAK_URL/api/keys/key_abc123/policy \
  -H 'Content-Type: application/json' \
  -d '{"policy":{"enabledCategories":{"email":true,"phone":true,"payment_card":false},
                "restoreCategories":["email"]}}'
```

Per-key policy is the lever you want for enterprise customers: one tenant may
insist that card numbers are never even detected, while another wants them masked
but restorable. Secrets stay non-restorable regardless.

**Handle the two failure modes your product will actually hit:**

```ts
const res = await fetch(`${process.env.PRECLOAK_URL}/api/v1/chat/completions`, { ... });

if (res.status === 402) {
  const body = await res.json();        // { error: { code: 'insufficient_credits' },
                                        //   precloak: { credits_remaining, credits_required } }
  return showUpgradePrompt(body.precloak);
}

// Warn before you get there — every success carries the live balance.
const left = Number(res.headers.get('X-Precloak-Credits-Remaining'));
if (left < 500) notifyBilling('Precloak credits running low');
```

**Credit model:** 1 credit per masked value, minimum 1 credit per request,
charged *before* the provider is called. A request that cannot be covered returns
`402` with nothing charged, nothing logged, and no upstream call. Every response
reports `credits_charged` and `credits_remaining`.

Top-ups are demo-mode in this build (credits granted instantly, no card). To make
them real, put Stripe Checkout in front of `POST /api/account/topup`.

---

## 6. Verify the install

```bash
curl -s $PRECLOAK_URL/api/health
# {"status":"ok","mode":"upstream","auth_required":true,"streaming_supported":true,...}
```

A five-item checklist:

1. `POST /api/v1/scan` **without** a key returns `401` — either an account key (`pc_live_…`) or the operator `PRECLOAK_API_KEY` is required. (`auth_required` in `/api/health` only describes the operator key.)
2. With a key, a scan of `Mail kim@acme.test card 4111 1111 1111 1111` returns two placeholders and `credits_charged: 2`.
3. A chat completion shows the provider receiving placeholders — check your provider dashboard, or set `"echo_sanitized": true` in `precloak`.
4. The portal shows the same balance the response reported (`credits_remaining`).
5. A secret in the prompt (`sk_live_…`, `AKIA…`, a private key) comes back still masked **even if you ask for it to be restored**.

---

## 7. Environment reference

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `PRECLOAK_API_KEY` | — | Operator key for `/api/v1/*`. Set it in production |
| `PRECLOAK_MOCK_MODE` | `false` | `true` = fake provider, no AI spend |
| `UPSTREAM_BASE_URL` | — | OpenAI-compatible base, e.g. `https://api.openai.com/v1` |
| `UPSTREAM_API_KEY` | — | Provider key, server-side only |
| `UPSTREAM_TIMEOUT_MS` | `15000` | Upstream request timeout |
| `PRECLOAK_RESTORE_CATEGORIES` | empty | Default restore allowlist, e.g. `email,phone` |
| `PRECLOAK_SESSION_SECRET` | derived | Signs restore tokens. Set it in production — see §9 |
| `PRECLOAK_ALERT_WEBHOOK_URL` / `_SECRET` | — | High-severity alert webhook, HMAC-SHA256 signed |
| `NODE_ENV` | `development` | `production` serves `dist/` from `server.ts` |

MCP connector variables (`PRECLOAK_MCP_*`) belong to the separate connector
process — see [`mcp/README.md`](./mcp/README.md).

---

## 8. Tests, if you want to be sure

```bash
npm run lint                       # tsc --noEmit
npm test                           # vitest — 86 tests
PRECLOAK_MOCK_MODE=true PRECLOAK_API_KEY=demo_key_1234567890 npm run dev &
PRECLOAK_KEY=demo_key_1234567890 node examples/saas-quickstart.mjs
```

---

## 8b. Browser callers need CORS

Node, Python and serverless callers need nothing. A **browser** — a front-end app, an AI Studio
preview, a static demo — is refused until you name its origin:

```bash
PRECLOAK_ALLOWED_ORIGINS=https://aistudio.google.com,https://*.vercel.app
```

Exact origins, or a `*` subdomain wildcard. Unset means closed (no `Access-Control-Allow-Origin`).

## 9. State and scaling — the one thing that will bite you

Accounts, sessions, API keys, credit balances and logs live in the gateway
process. Nobody wants a database to run a gateway, so this build pairs that with
a **browser mirror**: the portal keeps a copy of the account (profile, balance,
keys, and a signed restore token) in `localStorage`, and hands it back through
`POST /api/auth/restore` whenever the server no longer recognises the session.

What that means in practice:

- **Accounts and keys survive a restart or a serverless cold start**, as long as
  the browser is the same one that created them. Signing out keeps the mirror;
  *Forget this browser* deletes it, keys included.
- **You must set a stable `PRECLOAK_SESSION_SECRET`** (any long random string) in
  production. Restore tokens are HMAC-signed with it, or with `PRECLOAK_API_KEY`
  if that is set. With neither, a random per-process secret is used and every
  restart silently invalidates tokens — the same disappearing act, back again.
  ```bash
  openssl rand -hex 32   # → PRECLOAK_SESSION_SECRET
  ```
- **A different browser or device starts empty.** The mirror is per browser; the
  server only knows the account once that browser restores it.
- **Run one replica.** Two instances behind a load balancer mean a session
  created on A is unknown to B, and two independent credit balances, even though
  either can verify a restore token.
- The mirror is a convenience, not a security boundary: anything running on the
  origin can read `localStorage`. Server-side keys are still SHA-256 digests, and
  secrets remain non-restorable in responses.

The next step for production is a Postgres-backed store behind the same
`AccountStore` interface (`src/lib/account/store.ts`) — that is the file that
makes balances durable for real, across devices, without the mirror.

---

## 10. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `EADDRINUSE :3000` | Something else owns the port — `PORT=3001 npm run dev`, or kill the old process |
| `ERR_UNKNOWN_FILE_EXTENSION` on start | You ran `node server.ts`. Use `npm start` (which uses `tsx`), or Node 22.18+ |
| `401 unauthorized` on every call | `PRECLOAK_API_KEY` is set but you are not sending it, or the key was revoked |
| `402 insufficient_credits` | Balance cannot cover the request. Top up on **Billing**, or raise `MIN_CREDITS` headroom by granting credits |
| Upstream `502` | The gateway could not reach `UPSTREAM_BASE_URL` — check the base URL, key and egress |
| Values come back still masked | That category is not on the restore allowlist, or it is a secret category (never restorable) |
| Portal loads but API calls fail behind a proxy | The SPA and `/api` must share an origin; forward `/api` to the container |
| Dashboard balances disagree between refreshes | You are running more than one replica — scale to one |

---

See [`README.md`](./README.md) for the product overview, [`openapi.yaml`](./openapi.yaml)
for the full API, and [`sdk/`](./sdk) for the TypeScript and Python clients.
