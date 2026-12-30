# Precloak | AI Data Privacy Gateway

**Precloak** is a deterministic privacy layer that sits between your application and an AI model provider. It inspects outgoing requests using regular expressions and rule-based patterns (**no AI model calls required**), replaces detected sensitive values with request-scoped placeholders, forwards only the sanitized request to the provider, and optionally restores permitted non-secret placeholders on the way back.

> **Important limitation:** Precloak is a rule-based MVP gateway, not an enterprise DLP guarantee. Regex detection can miss novel formats or produce false positives, and only traffic routed through Precloak receives protection.

---

## How the request pipeline works

```text
Your App / SDK
   │  POST /api/v1/chat/completions
   ▼
Precloak Gateway
   1. Authenticates caller (when PRECLOAK_API_KEY is configured)
   2. Validates request payload and size limit (256 KB max)
   3. Rejects stream=true explicitly (non-streaming MVP)
   4. Detects secrets, personal data, and custom rules deterministically
   5. Replaces matches with CSPRNG-tagged placeholders (reused per request)
   6. Forwards ONLY the sanitized request to Mock Provider or validated Upstream URL
   7. Restores ONLY explicitly permitted non-secret categories (secrets blocked)
   8. Clears ephemeral placeholder mapping from memory
   9. Records safe metadata only (ID, counts, categories, timing, status)
   ▼
OpenAI-compatible JSON Response + X-Precloak-* headers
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

### `GET /api/health`
Reports gateway availability, active mode (`mock` or `upstream`), whether authentication is required, and streaming support status.

### `POST /api/v1/scan`
Dry-run scan that never contacts an AI provider and never returns original detected values.

```bash
curl -X POST http://localhost:3000/api/v1/scan \
  -H "Content-Type: application/json" \
  -d '{"text": "Contact john@example.com with sk_test_51ExampleFakeKey"}'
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
OpenAI-compatible non-streaming chat completion proxy. Inspects `messages` (string and multipart text arrays) and `tool_calls[].function.arguments`.

Response headers:
- `X-Precloak-Request-Id`
- `X-Precloak-Masked-Count`
- `X-Precloak-Processing-Time`
- `X-Precloak-Mode`

Sending `stream: true` returns HTTP `400` with `code: "streaming_not_supported"`.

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

**Personal information (restoration opt-in):**
- Email addresses (`email`)
- Phone numbers with configurable region profiles: `ALL`, `US`, `UK`, `INTL` (`phone`)
- Configured person names (`person_name`)
- Configured personal identifiers and labelled SSN/passport formats (`personal_id`)

**Custom rules:**
- Developer-defined regular expressions (`custom`) with safety validation against nested quantifiers and invalid syntax.

---

## Automated tests

Run the full Vitest test suite (unit + HTTP gateway + mock provider + auth + SSRF + SDK):

```bash
npm test
```

---

## Known limitations

- **Regex-based detection** can miss obfuscated secrets, unusual formats, or free-form personal information, and can occasionally match benign strings.
- **Phone matching** uses region heuristics and does not cover every international numbering format.
- **Non-streaming only:** `stream=true` is explicitly rejected in this MVP.
- **In-memory state:** Custom rules and safe activity logs reset on server restart (no database in MVP).
- **Gateway boundary:** Only requests routed through Precloak receive protection.
- Always test custom rules and integrations before using in production.

---

## Production build & deployment

```bash
npm run build
NODE_ENV=production npm start
```

Configure `PRECLOAK_API_KEY`, `UPSTREAM_BASE_URL`, `UPSTREAM_API_KEY`, and `PRECLOAK_RESTORE_CATEGORIES` as server-side environment variables or platform secrets.
