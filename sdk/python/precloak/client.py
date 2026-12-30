"""HTTP client for the Precloak gateway. Standard library only."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, Iterator, List, Optional, Sequence

__all__ = [
    "Precloak",
    "PrecloakError",
    "ScanResult",
    "ChatResult",
    "StreamStats",
    "Detection",
]

DEFAULT_TIMEOUT = 15.0


class PrecloakError(Exception):
    """Raised for any gateway or transport failure."""

    def __init__(
        self,
        message: str,
        *,
        status: Optional[int] = None,
        code: Optional[str] = None,
        error_type: Optional[str] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.type = error_type

    def __repr__(self) -> str:  # pragma: no cover - cosmetic
        return f"PrecloakError(status={self.status!r}, code={self.code!r}, message={self.message!r})"


@dataclass(frozen=True)
class Detection:
    """One protected value. The original value is deliberately absent."""

    category: str
    placeholder: str
    rule_name: str
    occurrences: int = 1


@dataclass(frozen=True)
class ScanResult:
    request_id: str
    text: str
    """Sanitized text — safe to log or store."""
    masked_count: int
    unique_count: int
    categories: List[str] = field(default_factory=list)
    detections: List[Detection] = field(default_factory=list)
    processing_time_ms: float = 0.0

    @property
    def clean(self) -> bool:
        """True when nothing sensitive was found."""
        return self.masked_count == 0


@dataclass(frozen=True)
class StreamStats:
    restored_count: int = 0
    skipped_count: int = 0
    masked_count: int = 0
    request_id: Optional[str] = None


@dataclass(frozen=True)
class ChatResult:
    content: str
    model: str
    request_id: str
    masked_count: int
    restored_count: int
    categories_detected: List[str] = field(default_factory=list)
    restored_categories: List[str] = field(default_factory=list)
    raw: Dict[str, Any] = field(default_factory=dict)


class Precloak:
    """Client for a Precloak gateway.

    Parameters
    ----------
    base_url:
        Root of your gateway, e.g. ``https://precloak.internal``.
    api_key:
        Key issued from the dashboard (``pc_live_…`` / ``pc_test_…``).
    timeout:
        Per-request timeout in seconds.
    """

    def __init__(self, base_url: str, api_key: Optional[str] = None, timeout: float = DEFAULT_TIMEOUT) -> None:
        if not base_url or not isinstance(base_url, str):
            raise PrecloakError("Precloak requires a base_url.", code="invalid_configuration")
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout = timeout

    # ------------------------------------------------------------------ utils

    def _headers(self, accept: str = "application/json") -> Dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": accept}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _open(self, path: str, payload: Optional[Dict[str, Any]] = None, accept: str = "application/json"):
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        request = urllib.request.Request(
            f"{self.base_url}{path}",
            data=body,
            headers=self._headers(accept),
            method="POST" if body is not None else "GET",
        )
        try:
            return urllib.request.urlopen(request, timeout=self.timeout)
        except urllib.error.HTTPError as exc:  # gateway returned an error body
            raise self._to_error(exc) from None
        except urllib.error.URLError as exc:
            raise PrecloakError(f"Network error contacting Precloak: {exc.reason}", code="network_error") from None

    @staticmethod
    def _to_error(exc: urllib.error.HTTPError) -> PrecloakError:
        raw = exc.read()
        try:
            payload = json.loads(raw)
        except (ValueError, TypeError):
            payload = {}
        error = payload.get("error") if isinstance(payload, dict) else None
        message = (error or {}).get("message") or f"Precloak request failed with HTTP {exc.code}."
        return PrecloakError(
            message,
            status=exc.code,
            code=(error or {}).get("code"),
            error_type=(error or {}).get("type"),
        )

    @staticmethod
    def _decode(response) -> Dict[str, Any]:
        raw = response.read()
        if not raw:
            return {}
        try:
            return json.loads(raw)
        except ValueError:
            raise PrecloakError("Precloak returned a non-JSON response.", code="invalid_response") from None

    # ------------------------------------------------------------------ calls

    def scan(self, text: str) -> ScanResult:
        """Detect and mask without contacting any AI provider."""
        with self._open("/api/v1/scan", {"text": text}) as response:
            payload = self._decode(response)

        return ScanResult(
            request_id=payload.get("request_id", ""),
            text=payload.get("sanitized_text", ""),
            masked_count=int(payload.get("masked_count", 0)),
            unique_count=int(payload.get("unique_count", 0)),
            categories=list(payload.get("categories", [])),
            detections=[
                Detection(
                    category=item.get("category", ""),
                    placeholder=item.get("placeholder", ""),
                    rule_name=item.get("rule_name", ""),
                    occurrences=int(item.get("occurrences", 1)),
                )
                for item in payload.get("detections", [])
            ],
            processing_time_ms=float(payload.get("processing_time_ms", 0.0)),
        )

    #: Alias with intent-revealing name.
    protect = scan

    def chat(
        self,
        messages: Sequence[Dict[str, Any]],
        *,
        model: str = "gpt-4o-mini",
        restore_categories: Optional[Iterable[str]] = None,
        **params: Any,
    ) -> ChatResult:
        """Non-streaming completion with masking + restoration."""
        payload: Dict[str, Any] = {"model": model, "messages": list(messages), **params}
        if restore_categories is not None:
            payload["precloak"] = {"restore_categories": list(restore_categories)}

        with self._open("/api/v1/chat/completions", payload) as response:
            body = self._decode(response)

        choices = body.get("choices") or [{}]
        message = choices[0].get("message") or {}
        meta = body.get("precloak") or {}

        return ChatResult(
            content=message.get("content") or "",
            model=body.get("model", model),
            request_id=meta.get("request_id", ""),
            masked_count=int(meta.get("masked_count", 0)),
            restored_count=int(meta.get("restored_count", 0)),
            categories_detected=list(meta.get("categories_detected", [])),
            restored_categories=list(meta.get("restored_categories", [])),
            raw=body,
        )

    def stream(
        self,
        messages: Sequence[Dict[str, Any]],
        *,
        model: str = "gpt-4o-mini",
        restore_categories: Optional[Iterable[str]] = None,
        stats: Optional[List[StreamStats]] = None,
        **params: Any,
    ) -> Iterator[str]:
        """Yield restored text deltas as the provider produces them.

        Placeholders are never split across deltas: the gateway holds back a
        small tail until each token is complete. Pass a list as ``stats`` to
        receive end-of-stream telemetry (masked/restored/skipped counts).
        """
        payload: Dict[str, Any] = {"model": model, "messages": list(messages), "stream": True, **params}
        if restore_categories is not None:
            payload["precloak"] = {"restore_categories": list(restore_categories)}

        response = self._open("/api/v1/chat/completions", payload, accept="text/event-stream")
        telemetry: Dict[str, int] = {}
        request_id: Optional[str] = response.headers.get("X-Precloak-Request-Id")
        masked = int(response.headers.get("X-Precloak-Masked-Count") or 0)

        try:
            for raw_line in response:
                line = raw_line.decode("utf-8").rstrip("\r\n")

                if line.startswith(":"):
                    # End-of-stream telemetry comment.
                    for token in line.lstrip(": ").split():
                        if "=" in token:
                            key, value = token.split("=", 1)
                            if value.isdigit():
                                telemetry[key] = int(value)
                    continue

                if not line.startswith("data: "):
                    continue

                data = line[6:]
                if data == "[DONE]":
                    break

                try:
                    chunk = json.loads(data)
                except ValueError:
                    continue

                if isinstance(chunk, dict) and "error" in chunk:
                    error = chunk.get("error") or {}
                    raise PrecloakError(
                        error.get("message") or "Upstream provider stream failed.",
                        code=error.get("code"),
                        error_type="stream_error",
                    )

                choice = (chunk.get("choices") or [{}])[0]
                delta = (choice.get("delta") or {}).get("content")
                if delta:
                    yield delta
        finally:
            response.close()
            if stats is not None:
                stats.append(
                    StreamStats(
                        restored_count=telemetry.get("restored", 0),
                        skipped_count=telemetry.get("skipped", 0),
                        masked_count=telemetry.get("masked", masked),
                        request_id=request_id,
                    )
                )

    def health(self) -> Dict[str, Any]:
        with self._open("/api/health") as response:
            return self._decode(response)
