"""The demo login: POST /auth/login, GET /auth/me, POST /auth/logout, require_login on the
endpoints that change data, and the Origin check on them. The sessions table is a set here,
so the tests need no database, and they go through login_sessions.py's real hashing."""

import pytest

import db
import login_sessions
import main
from conftest import client

KEY = "the-demo-login-key"
COOKIE_PREFIX = main.LOGIN_SESSION_COOKIE + "="
OTHER_SITE = "https://other.ivia.isginf.ch"


@pytest.fixture
def stored(monkeypatch: pytest.MonkeyPatch) -> set[bytes]:
    """Stand in for the sessions table: the token hashes of the live login sessions. Also sets
    the demo login key to KEY."""
    hashes: set[bytes] = set()
    monkeypatch.setattr(main, "DEMO_LOGIN_KEY", KEY)
    monkeypatch.setattr(
        db, "create_login_session", lambda token_hash, lifetime: hashes.add(token_hash)
    )
    monkeypatch.setattr(
        db, "login_session_is_live", lambda token_hash, *args: token_hash in hashes
    )
    monkeypatch.setattr(
        db, "delete_login_session", lambda token_hash: hashes.discard(token_hash)
    )
    return hashes


@pytest.fixture
def logged_out():
    """Use the real require_login, which conftest's logged_in fixture replaces."""
    main.app.dependency_overrides.clear()


def cookie(token: str | None) -> dict:
    """The Cookie header that sends the login session's token, or none without a token. Set by hand:
    the test client is on http://, where it never sends a Secure cookie by itself."""
    return {"Cookie": COOKIE_PREFIX + token} if token else {}


def log_in(key: str = KEY, token: str | None = None):
    """POST /auth/login with the key, and the login session cookie of `token` if given."""
    return client.post("/auth/login", json={"key": key}, headers=cookie(token))


def token_of(response) -> str:
    """The login session's token in the response's Set-Cookie."""
    set_cookie = response.headers["set-cookie"]
    assert set_cookie.startswith(COOKIE_PREFIX)
    return set_cookie.split(";")[0].removeprefix(COOKIE_PREFIX)


def is_logged_in(token: str | None) -> bool:
    return client.get("/auth/me", headers=cookie(token)).json() == {"logged_in": True}


def test_logging_in_sets_a_host_only_secure_http_only_cookie(stored: set[bytes]):
    response = log_in()

    assert response.status_code == 204
    attributes = {a.strip().lower() for a in response.headers["set-cookie"].split(";")[1:]}
    assert {"httponly", "secure", "samesite=lax", "path=/"} <= attributes
    assert f"max-age={int(login_sessions.ABSOLUTE_TIMEOUT.total_seconds())}" in attributes
    assert not any(a.startswith("domain") for a in attributes)
    assert stored == {login_sessions.hash_token(token_of(response))}


@pytest.mark.parametrize("key", ["wrong", "", KEY + "x", KEY[:-1]])
def test_a_wrong_key_is_a_401_with_no_login_session(stored: set[bytes], key: str):
    response = log_in(key)

    assert response.status_code == 401
    assert response.json() == {"detail": main.LOGIN_FAILED_MESSAGE}
    assert "set-cookie" not in response.headers
    assert stored == set()


def test_without_a_demo_login_key_no_one_can_log_in(
    stored: set[bytes], monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(main, "DEMO_LOGIN_KEY", "")

    response = log_in("")

    assert response.status_code == 401
    assert response.json() == {"detail": main.LOGIN_FAILED_MESSAGE}
    assert stored == set()


def test_logging_in_again_ends_the_old_login_session(stored: set[bytes]):
    old = token_of(log_in())

    new = token_of(log_in(token=old))

    assert new != old
    assert not is_logged_in(old)
    assert is_logged_in(new)


def test_me_says_whether_the_browser_is_logged_in(stored: set[bytes]):
    token = token_of(log_in())

    assert is_logged_in(token)
    assert not is_logged_in(None)
    assert not is_logged_in("not-a-session")


def test_logging_out_ends_the_login_session_and_removes_the_cookie(stored: set[bytes]):
    token = token_of(log_in())

    response = client.post("/auth/logout", headers=cookie(token))

    assert response.status_code == 204
    assert response.headers["set-cookie"].startswith(COOKIE_PREFIX + '""')
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert stored == set()
    assert not is_logged_in(token)


@pytest.mark.parametrize(
    "path",
    ["/api/runs/import/nebius/0", "/api/runs/import/swe-chat/0", "/api/runs/import/files"],
)
def test_importing_while_logged_out_is_a_401_before_anything_is_imported(
    stored: set[bytes], logged_out, monkeypatch: pytest.MonkeyPatch, path: str
):
    monkeypatch.setattr(db, "save_run", lambda *args, **kwargs: pytest.fail("imported"))
    files = [("files", ("a.json", b"{}", "application/json"))]

    response = client.post(path, files=files if path.endswith("files") else None)

    assert response.status_code == 401
    assert response.json() == {"detail": main.NOT_LOGGED_IN_MESSAGE}


def test_runs_can_be_read_while_logged_out(logged_out, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(db, "list_runs", lambda: [])

    assert client.get("/api/runs").status_code == 200


def test_a_change_from_another_sites_page_is_a_403(stored: set[bytes]):
    # Another team's app: the same site as ours to the browser, but not our frontend.
    response = client.post("/auth/logout", headers={"Origin": OTHER_SITE})

    assert response.status_code == 403


@pytest.mark.parametrize("headers", [{"Origin": main.CORS_ORIGINS[0]}, {}])
def test_a_change_from_our_frontend_or_without_an_origin_gets_through(
    stored: set[bytes], headers: dict
):
    # Without an Origin it isn't a browser, so it can't carry a visitor's cookie.
    assert client.post("/auth/logout", headers=headers).status_code == 204


def test_a_read_from_another_sites_page_gets_through(stored: set[bytes]):
    response = client.get("/auth/me", headers={"Origin": OTHER_SITE})

    assert response.status_code == 200
