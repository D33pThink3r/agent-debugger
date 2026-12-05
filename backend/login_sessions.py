"""Login sessions. The browser keeps a random token in the login session cookie, and the
database keeps only the token's SHA-256 hash, so a leaked database holds no usable cookie.
Named "login session" throughout, never "session" alone, which SWE-chat also uses
(GLOSSARY.md)."""

import hashlib
import secrets
from datetime import timedelta

import db

# A login session ends after this long without a request (the idle timeout)...
IDLE_TIMEOUT = timedelta(days=1)
# ...and this long after login, however active it is (the absolute timeout).
ABSOLUTE_TIMEOUT = timedelta(days=3)
# last_seen is written at most this often, not on every request.
LAST_SEEN_PRECISION = timedelta(minutes=1)


def hash_token(token: str) -> bytes:
    """The SHA-256 of a login session's token, as the sessions table stores it."""
    return hashlib.sha256(token.encode()).digest()


def start_login_session() -> str:
    """Store a new login session and return its token, for the cookie."""
    token = secrets.token_urlsafe(32)
    db.create_login_session(hash_token(token), ABSOLUTE_TIMEOUT)
    return token


def is_logged_in(token: str | None) -> bool:
    """Whether the token belongs to a login session that hasn't timed out. False without a
    token."""
    if not token:
        return False
    return db.login_session_is_live(hash_token(token), IDLE_TIMEOUT, LAST_SEEN_PRECISION)


def end_login_session(token: str | None) -> None:
    """Delete the token's login session, if there is one."""
    if token:
        db.delete_login_session(hash_token(token))


def delete_timed_out_login_sessions() -> None:
    """Delete the login sessions that have timed out."""
    db.delete_timed_out_login_sessions(IDLE_TIMEOUT)
