# Precloak for Developers — Python client

Mask secrets and personal data before they reach an AI provider, and restore
placeholders on the way back. Zero runtime dependencies, Python 3.9+.

```bash
pip install ./sdk/python
```

## Use it

```python
from precloak import Precloak

pc = Precloak(base_url="https://precloak.internal", api_key="pc_live_...")

# 1. Mask before the text is logged, stored, or sent anywhere.
safe = pc.protect("Customer kim@example.com, card 4111 1111 1111 1111, key AKIA…")
safe.text          # "Customer [PC_EMAIL_1_…], card [PC_CARD_1_…], key [PC_AWS_KEY_1_…]"
safe.categories    # ['email', 'payment_card', 'aws_access_key']
safe.clean         # False

# 2. Normal completion — provider sees placeholders, you get allowed values back.
result = pc.chat(
    [{"role": "user", "content": "Draft a reply to kim@example.com about the failed card"}],
    restore_categories=["email"],   # secrets are never restorable
)
print(result.content)
print(result.masked_count, result.restored_categories)

# 3. Streaming — deltas arrive already restored, never split mid-placeholder.
stats = []
for delta in pc.stream([{"role": "user", "content": "…"}], restore_categories=["email"], stats=stats):
    print(delta, end="", flush=True)
print(stats[0])   # StreamStats(masked_count=…, restored_count=…, request_id='pc_…')
```

## What it guarantees

| | |
|---|---|
| Original values | Never returned by `protect()` / `scan()`, and never restored for secret categories. |
| Restore allowlist | Decided by your per-key policy on the gateway; secrets are stripped even if requested. |
| Streaming | A placeholder split across two deltas is held back until complete. |
| Local state | None. No caching, no prompt storage, no key persistence. |
| Errors | `PrecloakError` with `.status`, `.code`, `.type`. |

## Errors

```python
from precloak import Precloak, PrecloakError

try:
    pc.chat(messages)
except PrecloakError as exc:
    print(exc.status, exc.code, exc.message)   # 401 unauthorized …
```

## Tests

Integration tests run against a live gateway:

```bash
PRECLOAK_MOCK_MODE=true PRECLOAK_API_KEY=demo_key_1234567890 npm run dev
PRECLOAK_KEY=demo_key_1234567890 pytest sdk/python/tests -v
```
