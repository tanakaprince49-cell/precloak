"""Precloak for Developers — Python client.

Drop-in protection for applications that send data to an AI provider: mask
before it leaves your infrastructure, restore placeholders on the way back.

    from precloak import Precloak

    pc = Precloak(base_url="https://precloak.internal", api_key="pc_live_...")

    safe = pc.protect("Mail kim@example.com about card 4111 1111 1111 1111")
    print(safe.text)          # Mail [PC_EMAIL_1_...] about card [PC_CARD_1_...]

    for delta in pc.stream([{"role": "user", "content": "Draft a reply to kim@example.com"}]):
        print(delta, end="", flush=True)

Security model
--------------
* This client never restores anything itself. Restoration happens inside the
  gateway, under a per-key allowlist, and secrets are never restorable.
* Nothing is cached locally: no prompt text, no mappings, no keys beyond the
  one you pass in.
"""

from .client import (
    ChatResult,
    Precloak,
    PrecloakError,
    ScanResult,
    StreamStats,
)

__all__ = ["Precloak", "PrecloakError", "ScanResult", "ChatResult", "StreamStats"]
__version__ = "1.0.0"
