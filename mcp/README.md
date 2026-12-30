# Precloak connector (MCP)

Add Precloak to the AI apps you already use — Claude, ChatGPT — as a **remote MCP connector**.
No browser extension, no per-device install: the connector lives on a URL you own, and the
Claude apps on iOS and Android pick it up automatically.

---

## Read this first: what a connector can and cannot do

A connector is a **server the model calls**. It is not a keyboard filter.

| | In-composer masking (browser extension) | Precloak connector (this folder) |
|---|---|---|
| Sees the prompt **before** you send it | ✅ | ❌ — the vendor's app never shows the model's tool a draft you haven't sent |
| Works in the phone app | ❌ | ✅ (Claude) |
| Model can ask Precloak to scan/redact text it is about to write or send | ❌ | ✅ |
| Gate before the model sends something on your behalf | ❌ | ✅ `precloak_safe_to_send` |
| Original values returned to the model | – | ❌ never, by design |

So the honest pitch: **Precloak-the-connector protects what the AI writes and sends outward, and
gives you a redaction workspace inside the chat.** It cannot retroactively scrub the message
you typed. If you want masking *before send*, that remains the in-browser flow (Personal app) or
routing the model through the Precloak gateway (`/v1/chat/completions`) — see the root README.

### Per-app reality (checked against vendor docs, Dec 2026)

| App | Add custom connector? | Mobile? | Auth Precloak uses |
|---|---|---|---|
| **Claude** (claude.ai, iOS, Android) | Yes — Custom → Web | ✅ Connectors added on web/desktop appear on phones after next sign-in | Bearer token in a request header |
| **ChatGPT** | Yes — Settings → Connectors → Advanced → Developer mode → Add custom connector | ❌ Custom MCP servers are **web only** | Capability URL (`/t/<token>/mcp`) — ChatGPT cannot send a typed bearer header |
| **Gemini** | No consumer MCP connector support | – | – |
| **Any other client** (Cursor, Zed, Claude Desktop, custom base-URL apps) | Yes | – | Bearer token |

If your daily driver is ChatGPT on the phone: the connector cannot be added there at all. Use
Claude for the phone flow, or route ChatGPT-style API traffic through the Precloak gateway.

---

## Deploy it (5 minutes)

You need one public HTTPS URL. Render is the shortest path; any container host works.

### Render (recommended)

1. Push the repo to GitHub.
2. Render → **New → Blueprint** → pick the repo. It reads `render.yaml` and builds `Dockerfile`.
3. After the first deploy, open the service → **Environment** → copy `PRECLOAK_MCP_TOKEN`
   (Render generated it — it is never in git).
4. Your connector URL is `https://<service-name>.onrender.com/mcp`.
5. Add your rules as env vars and let it redeploy:

   ```
   PRECLOAK_MCP_TERMS=Jane Moyo,Acme Holdings
   PRECLOAK_MCP_IDENTIFIERS=LSE-2026-8842,INV-88421
   PRECLOAK_MCP_BLOCKLIST=Project Blackbird
   PRECLOAK_MCP_STYLE=token        # token | surrogate | redact
   ```

### Docker anywhere (Fly, Railway, VPS)

```bash
docker build -t precloak-mcp .
docker run -d -p 8787:8787 \
  -e PRECLOAK_MCP_TOKEN=$(openssl rand -hex 32) \
  -e PRECLOAK_MCP_TERMS="Jane Moyo,Acme Holdings" \
  -e PRECLOAK_MCP_BLOCKLIST="Project Blackbird" \
  --name precloak-mcp precloak-mcp
```

Put it behind Caddy/nginx/Traefik for TLS. The container listens on `0.0.0.0:8787`.

### Local

```bash
PRECLOAK_MCP_TOKEN=$(openssl rand -hex 32) npm run mcp
curl -s localhost:8787/health | jq
```

Then expose it with `ngrok http 8787` (or Cloudflare Tunnel) while testing.

`GET /health` returns the server version, transport, tool names and policy *counts* — never your
terms or any sensitive value. Useful as a Render health check and for verifying a deploy.

---

## Add it to Claude (works on your phone)

1. On a computer, open **claude.ai → Settings → Connectors → Add → Custom → Web**.
2. Name: `Precloak`.
3. Remote MCP server URL: `https://<your-host>/mcp`
4. Click **Continue**, then under authentication choose **Request headers** and add:

   | Header | Value |
   |---|---|
   | `Authorization` | `Bearer <PRECLOAK_MCP_TOKEN>` |

   (Pick "No sign in" only if you intentionally ran with `PRECLOAK_MCP_ALLOW_ANON=true`.)
5. **Add**, then open the Claude app on your phone and sign in again. Precloak appears under
   your connectors and its tools are available in any chat.

Auth settings cannot be edited later — to rotate the token, remove the connector and re-add it.

## Add it to ChatGPT (web only)

ChatGPT's custom connectors accept "no authentication" or OAuth, not a typed bearer header. So
Precloak also exposes a **capability URL**: the same token, in the path.

1. `chatgpt.com` → **Settings → Connectors → Advanced → Developer mode → On**.
2. **Connectors → Create / Add custom connector**.
3. URL: `https://<your-host>/t/<PRECLOAK_MCP_TOKEN>/mcp`
4. Leave authentication as **None**. Save, then **Refresh** the tool list in the chat.

Tradeoff, stated plainly: a capability URL is a secret that lives in ChatGPT's connector config
and in any logs that capture request paths. Treat it as a credential; rotate by changing
`PRECLOAK_MCP_TOKEN` and re-adding the connector. `/mcp` with a bearer header is the stronger
option whenever the client supports it.

---

## The four tools

All four are read-only (`readOnlyHint: true`), so Claude runs them without a confirmation prompt.
None of them can return an original value.

### `precloak_scan_text`
`{ text }` → counts by category, plus a handle per finding:
`{ placeholder, category, rule, occurrences, value: "[redacted by Precloak]" }`.
Use it when the model needs to know *what* is sensitive without seeing it.

### `precloak_redact_text`
`{ text, style?: "token" | "surrogate" | "redact" }` → `{ sanitized_text, replacements, distinct_values, handles }`.
`token` yields `[PC_EMAIL_1_574D4E]`; `surrogate` yields a realistic fake (`kim@example.com` →
`dana.roberts@example.com`) when the text has to *read* naturally; `redact` yields `[REDACTED]`.

### `precloak_safe_to_send`
`{ text }` → `{ safe, blocked_terms_matched, would_redact, reason, advisory }`.
`false` means the text contains a phrase you forbade (or a secret). The tool result instructs the
model not to send, post, or quote it. This is the gate to use before any outbound action — an
email draft, an issue, a paste into a public place.

### `precloak_policy`
`{}` → the active style, which categories are covered, and how many custom terms / blocked phrases
are configured (counts only).

### Example: a real round trip

```
you   → "Draft a reply to the Acme thread and make sure it's safe to send."
model → precloak_redact_text({ text: "Hi Jane Moyo, card 4111 1111 1111 1111, mail prince@example.com" })
      ← { "sanitized_text": "Hi [PC_PERSON_1_E453B5], card [PC_CARD_1_A19C02], mail [PC_EMAIL_1_574D4E]", ... }
model → precloak_safe_to_send({ text: "<the draft>" })
      ← { "safe": false, "blocked_terms_matched": ["Project Blackbird"], "reason": "…do not send…" }
model → rewrites the draft without the blocked phrase, then reports back
```

---

## Security model

- **No restore path.** There is no tool, route or flag that returns an original value. The
  gateway and the Personal app can restore because they hold request-scoped key material; a
  connector is model-facing, so it is write-only by design.
- **Token in, nothing out.** Bearer tokens are compared in constant time against a SHA-256 digest.
- **One connector, one policy.** Rules come from the environment, not from the conversation, so a
  prompt cannot talk the server into unmasking something.
- **No storage.** Requests are handled in memory and dropped; no database, no prompt logging, no
  analytics backend. The only logs are the container's stdout access lines from your host.
- **Bounded work.** 512 KB request cap, 100 000 characters per call, 200 matches per rule, JSON-RPC
  batches capped at 20.
- **Nothing drains your tokens.** Detection is deterministic regex + checksum, no model calls.

## Protocol details

Streamable HTTP, protocol `2025-06-18`, JSON responses (no SSE stream needed for this workload).

| Method | Path | Notes |
|---|---|---|
| `POST` | `/mcp` | JSON-RPC 2.0: `initialize`, `tools/list`, `tools/call`, `ping`. Notifications → `202` empty. |
| `POST` | `/t/<token>/mcp` | Same, capability-authenticated. Wrong token → `404`. |
| `GET` | `/health` | Status JSON. |
| `GET` | `/mcp` | `405` (reserved for server→client streams, unused). |

`initialize` returns `Mcp-Session-Id`; clients may send it back, and it is exposed through CORS for
browser-based MCP clients.

## Tests

```bash
npx vitest run tests/mcp.test.ts
```

Covers the handshake, auth (bearer, capability, wrong token, anonymous), the `202` notification
path, `405`/`404`/`-32601`/`-32602`, every tool, and the invariant that **no test response ever
contains the input value**.
