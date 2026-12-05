"""login_sessions.py: the database gets only the token's hash, never the token."""

import pytest

import db
import login_sessions


@pytest.fixture
def stored(monkeypatch: pytest.MonkeyPatch) -> list[bytes]:
    """Stand in for db.create_login_session and collect the token hashes it is given."""
    hashes: list[bytes] = []
    monkeypatch.setattr(
        db, "create_login_session", lambda token_hash, lifetime: hashes.append(token_hash)
    )
    return hashes


def test_start_login_session_stores_only_the_tokens_hash(stored: list[bytes]):
    token = login_sessions.start_login_session()
    assert stored == [login_sessions.hash_token(token)]
    assert token.encode() not in stored[0]


def test_every_login_gets_a_new_token(stored: list[bytes]):
    assert login_sessions.start_login_session() != login_sessions.start_login_session()


@pytest.mark.parametrize("token", [None, ""])
def test_without_a_token_no_one_is_logged_in_and_no_database_is_asked(
    monkeypatch: pytest.MonkeyPatch, token: str | None
):
    monkeypatch.setattr(db, "login_session_is_live", lambda *args: pytest.fail("asked"))
    assert login_sessions.is_logged_in(token) is False
