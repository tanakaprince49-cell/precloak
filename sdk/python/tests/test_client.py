"""Integration tests — these run against a live gateway.

    PRECLOAK_MOCK_MODE=true PRECLOAK_API_KEY=demo npm run dev
    PRECLOAK_KEY=demo pytest sdk/python/tests -v
"""

import os
import socket
import urllib.error
import urllib.request

import pytest

from precloak import Precloak, PrecloakError

BASE_URL = os.environ.get("PRECLOAK_URL", "http://127.0.0.1:3000")
API_KEY = os.environ.get("PRECLOAK_KEY", "demo")


def gateway_is_up() -> bool:
    try:
        urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=1.0)
        return True
    except (urllib.error.URLError, socket.timeout, OSError):
        return False


pytestmark = pytest.mark.skipif(not gateway_is_up(), reason="gateway not running")


@pytest.fixture()
def client() -> Precloak:
    return Precloak(base_url=BASE_URL, api_key=API_KEY)


SAMPLE = "Mail kim@example.com about card 4111 1111 1111 1111 or key AKIAIOSFODNN7EXAMPLE."


def test_scan_never_returns_original_values(client: Precloak) -> None:
    result = client.protect(SAMPLE)

    assert "[PC_EMAIL_" in result.text
    assert "kim@example.com" not in result.text
    assert "4111 1111 1111 1111" not in result.text
    assert result.masked_count == 3
    assert set(result.categories) == {"email", "payment_card", "aws_access_key"}
    # Detection metadata carries placeholders, never values.
    assert all(d.rule_name for d in result.detections)
    assert "kim@example.com" not in str(result.detections)


def test_chat_restores_allowed_categories_only(client: Precloak) -> None:
    result = client.chat(
        [{"role": "user", "content": SAMPLE}],
        restore_categories=["email"],
    )

    assert "kim@example.com" in result.content
    assert "AKIAIOSFODNN7EXAMPLE" not in result.content
    assert "4111 1111 1111 1111" not in result.content
    assert result.masked_count == 3
    assert result.restored_categories == ["email"]


def test_stream_yields_restored_deltas_and_telemetry(client: Precloak) -> None:
    stats = []
    text = "".join(
        client.stream([{"role": "user", "content": SAMPLE}], restore_categories=["email"], stats=stats)
    )

    assert "kim@example.com" in text
    assert "AKIAIOSFODNN7EXAMPLE" not in text
    # No half-emitted placeholder ever reaches the caller.
    opens = text.count("[PC_")
    complete = text.count("]") - text.count("[not")
    assert opens <= complete
    assert stats and stats[0].masked_count == 3
    assert stats[0].request_id


def test_errors_carry_status_and_code() -> None:
    bad = Precloak(base_url=BASE_URL, api_key="definitely-not-a-valid-key")
    with pytest.raises(PrecloakError) as excinfo:
        bad.scan(SAMPLE)
    assert excinfo.value.status == 401
    assert excinfo.value.code == "unauthorized"


def test_health_reports_streaming(client: Precloak) -> None:
    health = client.health()
    assert health["status"] == "ok"
    assert health["streaming_supported"] is True
