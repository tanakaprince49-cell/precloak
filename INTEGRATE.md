# Integrate Precloak — everything an agent needs

Hand this file to a coding agent. It is the whole contract: 3 endpoints, 1 header,
3 snippets.

```
BASE = https://your-precloak-host          # or http://localhost:3000
AUTH = Authorization: Bearer pc_live_...   # a key from the dashboard, server-side only
```

| Call | Does | Costs |
|---|---|---|
| `POST /api/v1/scan` | Masks text. No AI involved. Use before you store or log. | 1 credit / masked value |
| `POST /api/v1/chat/completions` | OpenAI-compatible. Provider sees placeholders, you get allowed values back. | 1 credit / masked value |
| `GET /api/health` | Liveness + `mode: mock\|upstream`. | free |

Minimum charge is 1 credit per request. Every response returns `credits_charged`
and `credits_remaining`, plus header `X-Precloak-Credits-Remaining`.

---

## 1. Mask text before it is stored or sent

```ts
const res = await fetch(`${BASE}/api/v1/scan`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
  body: JSON.stringify({ text }),
});
const { sanitized_text, masked_count, categories } = await res.json();
// "Mail kim@acme.test, card 4111 1111 1111 1111"
// → "Mail [PC_EMAIL_1_A885B5], card [PC_CARD_1_FBCC04]"
```

## 2. Chat, with masking on the way out and restore on the way back

```ts
const res = await fetch(`${BASE}/api/v1/chat/completions`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
  body: JSON.stringify({
    model: 'gpt-4o-mini',
    messages: [{ role: 'user', content: prompt }],
    precloak: { restore_categories: ['email', 'phone'] }, // secrets are never restorable
  }),
});
const data = await res.json();
const reply = data.choices[0].message.content;   // values restored where allowed
```

Already using the OpenAI SDK? Change two lines and keep everything else:

```ts
const openai = new OpenAI({ baseURL: `${BASE}/api/v1`, apiKey: KEY });
```

## 3. Streaming (SSE)

```ts
const res = await fetch(`${BASE}/api/v1/chat/completions`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
  body: JSON.stringify({ model: 'gpt-4o-mini', stream: true, messages }),
});

const reader = res.body!.getReader();
const decoder = new TextDecoder();
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  for (const line of decoder.decode(value).split('\n')) {
    if (!line.startsWith('data: ')) continue;
    const payload = line.slice(6);
    if (payload === '[DONE]') return;
    process.stdout.write(JSON.parse(payload).choices?.[0]?.delta?.content ?? '');
  }
}
```

## 4. (Optional) The badge

```html
<script src="https://your-precloak-host/badge.js" data-site="site_xxx" async></script>
```

Register the domain under **Dashboard → Badge** to get the `site_xxx` id. The pill links to a public
verification page backed by the account's real traffic.

## Errors: handle exactly two

| Status | Meaning | Do |
|---|---|---|
| `401` | Missing/revoked key | Check the `Authorization` header |
| `402` | Out of credits — nothing charged, no provider call | Show an upgrade prompt, read `precloak.credits_required` |

```ts
if (res.status === 402) {
  const { precloak } = await res.json();   // { credits_remaining, credits_required }
  return showUpgradePrompt(precloak);
}
```

Anything else is a normal HTTP error: 4xx = your request, 5xx / 502 = upstream
provider unreachable.

---

## Python (optional, same three calls)

```bash
pip install ./sdk/python
```

```python
from precloak import Precloak

pc = Precloak(base_url="https://your-precloak-host", api_key="pc_live_...")

safe  = pc.protect(text)                                     # .text, .categories
reply = pc.chat(messages, restore_categories=["email"])       # .content
for delta in pc.stream(messages): print(delta, end="")
```

---

## Rules an agent must not break

1. The key and the provider key stay **server-side**. Never in browser code.
2. Never try to unmask a secret. `api_key`, `github_token`, `aws_access_key`,
   `stripe_key`, `slack_token`, `private_key`, `password`, `bearer_token` are
   permanently masked — no setting or parameter restores them.
3. One key per tenant, so credits and logs stay isolated.

That's the whole integration. Setup and deployment live in
[`INSTALL.md`](./INSTALL.md); full API surface in [`openapi.yaml`](./openapi.yaml).
