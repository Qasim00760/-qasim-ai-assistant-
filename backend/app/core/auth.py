"""Password login for the live site.

When APP_PASSWORD is set, every /api route except the login routes needs a signed session cookie.
On a laptop (no APP_PASSWORD) nothing changes.
"""

from __future__ import annotations

import hashlib
import hmac
import time

from app.core.config import get_settings

COOKIE = "qa_session"
PUBLIC_PATHS = {"/api/auth/login", "/api/auth/logout", "/api/auth/status"}


def required() -> bool:
    return bool(get_settings().app_password)


def _secret() -> bytes:
    s = get_settings()
    # Deriving from the password means changing the password logs every device out.
    base = s.secret_key or f"qasim-session:{s.app_password}"
    return hashlib.sha256(base.encode()).digest()


def make_token(now: float | None = None) -> str:
    expires = int((now or time.time()) + get_settings().session_days * 86400)
    sig = hmac.new(_secret(), str(expires).encode(), hashlib.sha256).hexdigest()
    return f"{expires}.{sig}"


def valid_token(token: str | None) -> bool:
    if not token or "." not in token:
        return False
    expires, sig = token.split(".", 1)
    if not expires.isdigit() or int(expires) < time.time():
        return False
    good = hmac.new(_secret(), expires.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(good, sig)


def check_password(given: str) -> bool:
    want = get_settings().app_password
    return bool(want) and hmac.compare_digest(hashlib.sha256(given.encode()).digest(), hashlib.sha256(want.encode()).digest())


# Simple brake on password guessing (per server instance)
_fails: dict[str, list[float]] = {}
WINDOW = 15 * 60
MAX_FAILS = 10


def too_many_attempts(client: str) -> bool:
    now = time.time()
    recent = [t for t in _fails.get(client, []) if now - t < WINDOW]
    _fails[client] = recent
    return len(recent) >= MAX_FAILS


def record_failure(client: str) -> None:
    _fails.setdefault(client, []).append(time.time())


def clear_failures(client: str) -> None:
    _fails.pop(client, None)
