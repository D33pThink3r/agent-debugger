#!/usr/bin/env python3
"""Upload the current Claude Code transcript to Mosaic and print the link to its run.

The /mosaic skill runs this script. It:
1. reads its settings from the environment (read_settings),
2. finds the current Claude Code transcript by its session id (find_transcript), reads it
   once and checks its size before anything is sent,
3. stops with exit code 3 before uploading to a Mosaic that isn't on this computer, because
   anyone can read a run there without logging in; the skill then asks the user, and only
   their "Upload" adds --public-ok,
4. logs in with the login key, uploads the transcript, logs out, and prints the run's link.

Standard library only, and Python 3.9, the python3 that macOS ships. The login key is read
from the environment and sent only in a request body, never on a command line or to disk.
Requests to a local Mosaic bypass any proxy, and no request follows a redirect, so the key
and the login session's cookie only ever go to the address that was configured.

Exit codes: 0 uploaded, 1 error (one sentence on stderr), 3 needs confirmation.
"""

import argparse
import glob
import http.client
import json
import math
import os
import re
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import List, Mapping, NamedTuple, Optional, Tuple
from urllib.parse import urlsplit

DEFAULT_FRONTEND = "http://localhost:3000"
# The values below copy Mosaic's own, so the plugin works without the repo. Keep them in step:
# the backend's address in dev mode (frontend/src/api.ts), its upload limit (backend/main.py,
# MAX_UPLOAD_FILE_BYTES) and its login session cookie (backend/main.py, LOGIN_SESSION_COOKIE).
DEFAULT_LOCAL_BACKEND = "http://localhost:8000"
MAX_BYTES = 5 * 1024 * 1024
LOGIN_SESSION_COOKIE = "__Host-session"
TIMEOUT_SECONDS = 5
UPLOAD_TIMEOUT_SECONDS = 60
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
SESSION_ID = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)

# The skill (SKILL.md) acts on these numbers.
EXIT_OK, EXIT_ERROR, EXIT_CONFIRM = 0, 1, 3

Env = Mapping[str, str]

# What a request can fail with before Mosaic answers: no connection, a timeout, or an answer
# that isn't HTTP (http.client.HTTPException, e.g. BadStatusLine). URLError is an OSError.
CONNECTION_ERRORS = (OSError, http.client.HTTPException)

NO_SETTINGS_MESSAGE = (
    "Set MOSAIC_LOGIN_KEY to Mosaic's login key before using /mosaic (setup: "
    "plugins/mosaic/README.md)."
)
NO_SESSION_ID_MESSAGE = (
    "Claude Code didn't pass the current session id, so nothing was uploaded; type /mosaic "
    "while working in Claude Code."
)
DATABASE_DOWN_MESSAGE = "Mosaic's database is not available; try again later."


class MosaicError(Exception):
    """A problem to tell the user in one sentence, without a stack trace."""


class Settings(NamedTuple):
    frontend: str  # Mosaic's frontend, where run links point
    api: str  # Mosaic's backend
    login_key: str


def is_local(url: str) -> bool:
    """Whether a URL points at this computer."""
    host = (urlsplit(url).hostname or "").lower()
    return host in LOCAL_HOSTS or host.endswith(".localhost")


def is_public(settings: Settings) -> bool:
    """Whether the run would land on a Mosaic other people can read: when either address
    isn't on this computer, since the link then points elsewhere too."""
    return not (is_local(settings.frontend) and is_local(settings.api))


def check_url(name: str, url: str) -> str:
    """The URL without a trailing slash. Raises MosaicError unless it is http(s) with a host,
    and unless a non-local one uses https, so the login key never travels unencrypted."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise MosaicError(f"{name} must be an http:// or https:// address, not {url!r}.")
    if parts.scheme == "http" and not is_local(url):
        raise MosaicError(
            f"{name} must use https:// for a Mosaic that isn't on this computer, so the login "
            "key isn't sent unencrypted."
        )
    return url.rstrip("/")


def read_settings(env: Env) -> Settings:
    """MOSAIC_LOGIN_KEY; MOSAIC_URL (default: local Mosaic); MOSAIC_API_URL (default, as
    frontend/src/api.ts: localhost:8000 for a local Mosaic, otherwise https://be.<frontend
    host>)."""
    login_key = env.get("MOSAIC_LOGIN_KEY", "")
    if not login_key:
        raise MosaicError(NO_SETTINGS_MESSAGE)
    frontend = check_url("MOSAIC_URL", env.get("MOSAIC_URL") or DEFAULT_FRONTEND)
    api = env.get("MOSAIC_API_URL")
    if api:
        api = check_url("MOSAIC_API_URL", api)
    elif is_local(frontend):
        api = DEFAULT_LOCAL_BACKEND
    else:
        api = f"https://be.{urlsplit(frontend).hostname}"
    return Settings(frontend, api, login_key)


def config_dir(env: Env) -> Path:
    return Path(env.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")


def find_transcript(session_id: Optional[str], env: Env) -> Path:
    """The Claude Code transcript of a session: <config dir>/projects/*/<session id>.jsonl.

    The session id comes from the skill (--session-id) or from CLAUDE_CODE_SESSION_ID, which
    Claude Code sets for Bash commands. Session ids are UUIDs, so the pattern finds exactly one
    file, and a sub-agent's transcript (<id>/subagents/...) never matches. Without an id,
    nothing is guessed."""
    session_id = (session_id or env.get("CLAUDE_CODE_SESSION_ID") or "").strip()
    if not session_id:
        raise MosaicError(NO_SESSION_ID_MESSAGE)
    if not SESSION_ID.match(session_id):
        raise MosaicError(f"{session_id!r} is not a Claude Code session id.")
    projects = config_dir(env) / "projects"
    matches = glob.glob(str(projects / "*" / f"{session_id}.jsonl"))
    if not matches:
        raise MosaicError(
            f"There is no Claude Code transcript for session id {session_id} in {projects}."
        )
    return Path(matches[0])


def check_transcript_path(path: Path) -> Path:
    """A path given with --transcript: an existing file, and not a sub-agent's transcript,
    which Mosaic can't import (its lines are all sub-agent work)."""
    if not path.is_file():
        raise MosaicError(f"There is no file at {path}.")
    if "subagents" in path.parts:
        raise MosaicError(
            f"{path.name} is a sub-agent's transcript; upload the main Claude Code transcript "
            "instead."
        )
    return path


def read_transcript(path: Path) -> bytes:
    """The transcript's bytes, read once: the size check and the upload use the same bytes,
    although Claude Code keeps appending to the file."""
    try:
        return path.read_bytes()
    except OSError as error:
        raise MosaicError(f"Couldn't read {path}: {error.strerror or error}.") from error


def check_size(size: int) -> None:
    if size > MAX_BYTES:
        # Rounded up, so a file just over the limit never reads as exactly 5.0 MB.
        megabytes = math.ceil(size / (1024 * 1024) * 10) / 10
        raise MosaicError(
            f"This Claude Code transcript is {megabytes:.1f} MB; Mosaic accepts at most "
            f"{MAX_BYTES // (1024 * 1024)} MB per file."
        )


def public_warning(settings: Settings, path: Path) -> str:
    return (
        f"Uploading {path.name} to {settings.frontend} makes the run readable by anyone "
        "without a login, and a Claude Code transcript holds every prompt you wrote, the files "
        "Claude read and its commands' output, which can include secrets."
    )


def build_multipart(field: str, filename: str, data: bytes) -> Tuple[bytes, str]:
    """A multipart/form-data body with one file, and its Content-Type."""
    boundary = uuid.uuid4().hex
    disposition = f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
    body = b"".join(
        [
            f"--{boundary}\r\n".encode(),
            disposition.encode(),
            b"Content-Type: application/octet-stream\r\n\r\n",
            data,
            f"\r\n--{boundary}--\r\n".encode(),
        ]
    )
    return body, f"multipart/form-data; boundary={boundary}"


def login_session_token(set_cookie_headers: List[str]) -> Optional[str]:
    """The login session's token from the login answer's Set-Cookie headers. Read by hand and
    sent back by hand: Python's cookie jar won't send a Secure cookie over http://localhost."""
    for header in set_cookie_headers:
        name, _, rest = header.partition("=")
        if name.strip() == LOGIN_SESSION_COOKIE:
            return rest.split(";", 1)[0].strip() or None
    return None


def read_detail(body: bytes) -> Optional[str]:
    """The "detail" of a FastAPI error answer: its text, or for a validation error (422) the
    messages of its list, joined."""
    try:
        detail = json.loads(body).get("detail")
    except (ValueError, AttributeError):
        return None
    if isinstance(detail, str):
        return detail
    if isinstance(detail, list):
        messages = [item.get("msg") for item in detail if isinstance(item, dict)]
        return "; ".join(message for message in messages if isinstance(message, str)) or None
    return None


class Answer(NamedTuple):
    status: int
    body: bytes
    set_cookie: List[str]


class NoRedirects(urllib.request.HTTPRedirectHandler):
    """Follow no redirect: urllib would resend the Cookie header to the new address, even to
    http:// or another host. The 3xx answer is returned as it is."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def opener_for(url: str) -> urllib.request.OpenerDirector:
    """An opener that follows no redirect, and for a local Mosaic ignores any proxy set in the
    environment, so the key and the transcript go straight to this computer."""
    handlers: List[urllib.request.BaseHandler] = [NoRedirects()]
    if is_local(url):
        handlers.append(urllib.request.ProxyHandler({}))
    return urllib.request.build_opener(*handlers)


def send(url: str, method: str = "GET", body: Optional[bytes] = None,
         headers: Optional[Mapping[str, str]] = None,
         timeout: float = TIMEOUT_SECONDS) -> Answer:
    """One HTTP request. Any HTTP status is an Answer; a failed connection raises one of
    CONNECTION_ERRORS."""
    request = urllib.request.Request(url, data=body, method=method, headers=dict(headers or {}))
    try:
        response = opener_for(url).open(request, timeout=timeout)
        status = response.status
    except urllib.error.HTTPError as error:
        response, status = error, error.code  # an HTTPError is also the answer
    with response:
        cookies = response.headers.get_all("Set-Cookie") or []
        return Answer(status, response.read(), cookies)


# Messages for an answer's status, per request; any other status shows its detail.
LOGIN_MESSAGES = {
    401: "Mosaic refused the login key; check MOSAIC_LOGIN_KEY.",
    503: DATABASE_DOWN_MESSAGE,
}
UPLOAD_MESSAGES = {
    401: "Mosaic didn't accept the login for the upload; please report this.",
    503: DATABASE_DOWN_MESSAGE,
}


def check_status(answer: Answer, expected: int, messages: Mapping[int, str], what: str) -> None:
    if answer.status == expected:
        return
    if answer.status in messages:
        raise MosaicError(messages[answer.status])
    if 300 <= answer.status < 400:
        raise MosaicError(
            f"{what} was redirected (HTTP {answer.status}), which /mosaic doesn't follow; check "
            "MOSAIC_API_URL."
        )
    detail = (read_detail(answer.body) or "no reason given").rstrip(".")
    raise MosaicError(f"{what} failed (HTTP {answer.status}): {detail}.")


def is_refused(error: Exception) -> bool:
    """Whether a connection was refused, so the request never reached Mosaic."""
    reason = getattr(error, "reason", error)
    return isinstance(reason, ConnectionRefusedError)


def upload(settings: Settings, data: bytes, filename: str) -> int:
    """Check Mosaic is there, log in, upload the transcript and log out. Returns the new run's
    id. A failed connection before the upload becomes one "can't be reached" message."""
    try:
        return send_requests(settings, data, filename)
    except CONNECTION_ERRORS as error:
        hint = " (is it running? docker compose up)" if is_local(settings.api) else ""
        raise MosaicError(f"Mosaic can't be reached at {settings.api}{hint}.") from error


def send_requests(settings: Settings, data: bytes, filename: str) -> int:
    """The requests of upload(). Raises CONNECTION_ERRORS when Mosaic can't be reached."""
    health = send(f"{settings.api}/healthz")
    if health.status != 200:
        raise MosaicError(
            f"{settings.api} doesn't look like a Mosaic backend (HTTP {health.status}); check "
            "MOSAIC_API_URL."
        )

    login = send(
        f"{settings.api}/auth/login",
        "POST",
        json.dumps({"key": settings.login_key}).encode(),
        {"Content-Type": "application/json"},
    )
    check_status(login, 204, LOGIN_MESSAGES, "Logging in to Mosaic")
    token = login_session_token(login.set_cookie)
    if token is None:
        raise MosaicError("Mosaic logged in but sent no login session; please report this.")

    cookie = {"Cookie": f"{LOGIN_SESSION_COOKIE}={token}"}
    try:
        answer = send_upload(settings, data, filename, cookie)
    finally:
        try:  # Best effort: an unused login session would otherwise last for days.
            send(f"{settings.api}/auth/logout", "POST", b"", cookie)
        except CONNECTION_ERRORS:
            pass
    return read_upload_answer(answer)


def send_upload(settings: Settings, data: bytes, filename: str,
                cookie: Mapping[str, str]) -> Answer:
    """The upload request. Once it is sent, a timeout or a cut connection doesn't mean it
    failed: Mosaic may have stored the run, so the message says to check before retrying."""
    # The name must end in .jsonl: Mosaic reads such a file as a Claude Code transcript.
    body, content_type = build_multipart("files", f"{Path(filename).stem}.jsonl", data)
    try:
        return send(
            f"{settings.api}/api/runs/import/files",
            "POST",
            body,
            {"Content-Type": content_type, **cookie},
            timeout=UPLOAD_TIMEOUT_SECONDS,
        )
    except CONNECTION_ERRORS as error:
        if is_refused(error):
            raise
        raise MosaicError(
            "The upload didn't finish (timed out or cut off), so Mosaic may have stored the "
            f"run anyway; check {settings.frontend}/runs before trying again."
        ) from error


def read_upload_answer(answer: Answer) -> int:
    """The new run's id from the upload's answer, or a MosaicError that says why not."""
    check_status(answer, 200, UPLOAD_MESSAGES, "The upload")
    try:
        [result] = json.loads(answer.body)
    except (ValueError, TypeError):
        result = None
    if not isinstance(result, dict):
        raise MosaicError("Mosaic answered the upload in an unexpected way; please report this.")
    if isinstance(result.get("id"), int):
        return result["id"]
    error = result.get("error")
    reason = (error if isinstance(error, str) and error else "no reason given").rstrip(".")
    retry = "; try again in a moment" if result.get("retry") is True else ""
    raise MosaicError(f"Mosaic couldn't import the transcript: {reason}{retry}.")


def main(argv: Optional[List[str]] = None, env: Optional[Env] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--session-id", help="the session id whose Claude Code transcript to upload"
    )
    parser.add_argument(
        "--transcript", help="upload this Claude Code transcript (.jsonl) instead, by hand"
    )
    parser.add_argument(
        "--public-ok",
        action="store_true",
        help="the user agreed to upload to a Mosaic that isn't on this computer",
    )
    args = parser.parse_args(argv)
    env = os.environ if env is None else env

    try:
        settings = read_settings(env)
        if args.transcript:
            path = check_transcript_path(Path(args.transcript).expanduser())
        else:
            path = find_transcript(args.session_id, env)
        data = read_transcript(path)
        check_size(len(data))
        if is_public(settings) and not args.public_ok:
            print(public_warning(settings, path), file=sys.stderr)
            return EXIT_CONFIRM
        run_id = upload(settings, data, path.name)
    except MosaicError as error:
        print(error, file=sys.stderr)
        return EXIT_ERROR

    print(f"Uploaded {path.name} to Mosaic.")
    print(f"Run: {settings.frontend}/runs/{run_id}")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
