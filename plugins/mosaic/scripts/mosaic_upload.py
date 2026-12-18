#!/usr/bin/env python3
"""Upload the current Claude Code transcript to Mosaic and print the link to its run.

The /mosaic skill runs this script. It:
1. reads its settings from the environment (read_settings),
2. finds the session's Claude Code transcript (find_transcript),
3. checks its size before anything is sent,
4. asks for confirmation (exit code 3) before uploading to a Mosaic that isn't local,
   because anyone can read a run there without logging in,
5. logs in with the login key, uploads the transcript, logs out, and prints the run's link.

Standard library only, and Python 3.9, the python3 that macOS ships. The login key is read
from the environment and sent only in a request body, never on a command line or to disk.

Exit codes: 0 uploaded, 1 error (one sentence on stderr), 3 needs confirmation.
"""

import argparse
import glob
import json
import os
import re
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import List, NamedTuple, Optional, Tuple
from urllib.parse import urlsplit

DEFAULT_FRONTEND = "http://localhost:3000"
LOCAL_BACKEND = "http://localhost:8000"
# Mosaic's upload limit (backend/main.py, MAX_UPLOAD_FILE_BYTES).
MAX_BYTES = 5 * 1024 * 1024
LOGIN_COOKIE = "__Host-session"
TIMEOUT_SECONDS = 5
UPLOAD_TIMEOUT_SECONDS = 60
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
SESSION_ID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

EXIT_OK, EXIT_ERROR, EXIT_CONFIRM = 0, 1, 3

NO_SETTINGS_MESSAGE = (
    "Set MOSAIC_LOGIN_KEY to Mosaic's login key before using /mosaic. For a Mosaic that isn't "
    "running on this computer, also set MOSAIC_URL (and MOSAIC_API_URL if its backend isn't "
    "at be.<host>). See plugins/mosaic/README.md."
)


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


def check_url(name: str, url: str) -> str:
    """The URL without a trailing slash. Raises MosaicError unless it is http(s) with a host,
    and unless a non-local one uses https, so the login key never travels unencrypted."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise MosaicError(f"{name} must be an http:// or https:// address, not {url!r}.")
    if parts.scheme == "http" and not is_local(url):
        raise MosaicError(
            f"{name} uses http:// for a Mosaic that isn't on this computer, which would send "
            "the login key unencrypted. Use https://."
        )
    return url.rstrip("/")


def read_settings(env) -> Settings:
    """MOSAIC_URL (default: local Mosaic), MOSAIC_API_URL (default: localhost:8000 for a local
    Mosaic, otherwise be.<frontend host>, as frontend/src/api.ts does) and MOSAIC_LOGIN_KEY."""
    login_key = env.get("MOSAIC_LOGIN_KEY", "")
    if not login_key:
        raise MosaicError(NO_SETTINGS_MESSAGE)
    frontend = check_url("MOSAIC_URL", env.get("MOSAIC_URL") or DEFAULT_FRONTEND)
    api = env.get("MOSAIC_API_URL")
    if api:
        api = check_url("MOSAIC_API_URL", api)
    elif is_local(frontend):
        api = LOCAL_BACKEND
    else:
        api = f"https://be.{urlsplit(frontend).hostname}"
    return Settings(frontend, api, login_key)


def config_dir(env) -> Path:
    return Path(env.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")


def project_folder_name(cwd: str) -> str:
    """The folder Claude Code keeps a project's transcripts in: its path with "/" (and, it
    seems, other characters that aren't letters, digits or "-") replaced by "-"."""
    return re.sub(r"[^A-Za-z0-9-]", "-", cwd)


def find_transcript(session_id: Optional[str], env, cwd: str) -> Tuple[Path, Optional[str]]:
    """The current session's Claude Code transcript, and a warning if it had to be guessed.

    The session id comes from the skill (--session-id) or from CLAUDE_CODE_SESSION_ID, which
    Claude Code sets for Bash commands. Session ids are UUIDs, so projects/*/<id>.jsonl finds
    exactly one file, and a sub-agent's transcript (<id>/subagents/...) never matches. Without
    an id, the newest transcript of this project's folder is used, with a warning."""
    projects = config_dir(env) / "projects"
    session_id = (session_id or env.get("CLAUDE_CODE_SESSION_ID") or "").strip()
    if session_id:
        if not SESSION_ID.match(session_id):
            raise MosaicError(f"{session_id!r} is not a Claude Code session id.")
        matches = glob.glob(str(projects / "*" / f"{session_id}.jsonl"))
        if not matches:
            raise MosaicError(
                f"Couldn't find the Claude Code transcript of session {session_id} in {projects}."
            )
        return Path(matches[0]), None

    folder = projects / project_folder_name(cwd)
    transcripts = sorted(folder.glob("*.jsonl"), key=lambda path: path.stat().st_mtime)
    if not transcripts:
        raise MosaicError(f"Couldn't find a Claude Code transcript for this project in {folder}.")
    return transcripts[-1], (
        "Claude Code didn't say which session this is, so the newest transcript of this "
        f"project was chosen: {transcripts[-1].name}."
    )


def check_size(path: Path) -> int:
    size = path.stat().st_size
    if size > MAX_BYTES:
        raise MosaicError(
            f"This Claude Code transcript is {size / (1024 * 1024):.1f} MB; Mosaic accepts at "
            f"most {MAX_BYTES // (1024 * 1024)} MB per file."
        )
    return size


def public_warning(settings: Settings) -> str:
    return (
        f"This uploads the transcript to {settings.frontend}, where anyone can read the run "
        "without logging in. The transcript holds every prompt of this session, the files "
        "Claude read and the output of its commands, which can include secrets."
    )


def build_multipart(field: str, filename: str, data: bytes) -> Tuple[bytes, str]:
    """A multipart/form-data body with one file, and its Content-Type."""
    boundary = uuid.uuid4().hex
    body = b"".join(
        [
            f"--{boundary}\r\n".encode(),
            f'Content-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'.encode(),
            b"Content-Type: application/octet-stream\r\n\r\n",
            data,
            f"\r\n--{boundary}--\r\n".encode(),
        ]
    )
    return body, f"multipart/form-data; boundary={boundary}"


def session_token(set_cookie_headers: List[str]) -> Optional[str]:
    """The login session's token from the login answer's Set-Cookie headers. Read by hand and
    sent back by hand: Python's cookie jar won't send a Secure cookie over http://localhost."""
    for header in set_cookie_headers:
        name, _, rest = header.partition("=")
        if name.strip() == LOGIN_COOKIE:
            return rest.split(";", 1)[0].strip() or None
    return None


def read_detail(body: bytes) -> Optional[str]:
    """The "detail" of a FastAPI error answer, if it has one."""
    try:
        detail = json.loads(body).get("detail")
    except (ValueError, AttributeError):
        return None
    return detail if isinstance(detail, str) else None


class Answer(NamedTuple):
    status: int
    body: bytes
    set_cookie: List[str]


def send(url: str, method: str = "GET", body: Optional[bytes] = None, headers=None,
         timeout: float = TIMEOUT_SECONDS) -> Answer:
    """One HTTP request. Any HTTP status is an Answer; only a failed connection raises."""
    request = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return Answer(response.status, response.read(), response.headers.get_all("Set-Cookie") or [])
    except urllib.error.HTTPError as error:
        return Answer(error.code, error.read(), error.headers.get_all("Set-Cookie") or [])


def unreachable(settings: Settings) -> MosaicError:
    hint = " Is it running? (docker compose up)" if is_local(settings.api) else ""
    return MosaicError(f"Mosaic can't be reached at {settings.api}.{hint}")


def upload(settings: Settings, path: Path) -> int:
    """Log in, upload the transcript, log out. Returns the new run's id."""
    try:
        health = send(f"{settings.api}/healthz")
    except (urllib.error.URLError, OSError) as error:
        raise unreachable(settings) from error
    if health.status != 200:
        raise MosaicError(
            f"{settings.api} doesn't look like a Mosaic backend (HTTP {health.status}). "
            "Check MOSAIC_API_URL."
        )

    try:
        login = send(
            f"{settings.api}/auth/login",
            "POST",
            json.dumps({"key": settings.login_key}).encode(),
            {"Content-Type": "application/json"},
        )
        if login.status == 401:
            raise MosaicError("Mosaic refused the login key. Check MOSAIC_LOGIN_KEY.")
        if login.status == 503:
            raise MosaicError("Mosaic's database is not available. Try again later.")
        token = session_token(login.set_cookie)
        if login.status != 204 or token is None:
            detail = read_detail(login.body) or "no login session was started"
            raise MosaicError(f"Logging in to Mosaic failed (HTTP {login.status}): {detail}.")

        cookie = {"Cookie": f"{LOGIN_COOKIE}={token}"}
        try:
            # The name must end in .jsonl: Mosaic reads such a file as a Claude Code transcript.
            body, content_type = build_multipart("files", f"{path.stem}.jsonl", path.read_bytes())
            answer = send(
                f"{settings.api}/api/runs/import/files",
                "POST",
                body,
                {"Content-Type": content_type, **cookie},
                timeout=UPLOAD_TIMEOUT_SECONDS,
            )
        finally:
            try:  # Best effort: an unused login session would otherwise last for days.
                send(f"{settings.api}/auth/logout", "POST", b"", cookie)
            except (urllib.error.URLError, OSError):
                pass
    except (urllib.error.URLError, OSError) as error:
        raise unreachable(settings) from error

    return read_upload_answer(answer)


def read_upload_answer(answer: Answer) -> int:
    """The new run's id from the upload's answer, or a MosaicError that says why not."""
    if answer.status == 401:
        raise MosaicError("Mosaic didn't accept the login for the upload. Please report this.")
    if answer.status != 200:
        detail = read_detail(answer.body) or "no reason given"
        raise MosaicError(f"Mosaic couldn't take the upload (HTTP {answer.status}): {detail}.")
    try:
        [result] = json.loads(answer.body)
    except (ValueError, TypeError):
        raise MosaicError("Mosaic answered the upload in an unexpected way. Please report this.")
    if result.get("id") is not None:
        return result["id"]
    message = f"Mosaic couldn't import the transcript: {result.get('error') or 'no reason given'}"
    if result.get("retry"):
        message += " Try again in a moment."
    raise MosaicError(message)


def main(argv: Optional[List[str]] = None, env=None, cwd: Optional[str] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--session-id", help="the Claude Code session to upload")
    parser.add_argument("--transcript", help="upload this .jsonl file instead")
    parser.add_argument(
        "--public-ok", action="store_true", help="upload to a Mosaic that isn't local"
    )
    args = parser.parse_args(argv)
    env = os.environ if env is None else env

    try:
        settings = read_settings(env)
        warning = None
        if args.transcript:
            path = Path(args.transcript).expanduser()
            if not path.is_file():
                raise MosaicError(f"There is no file at {path}.")
        else:
            path, warning = find_transcript(args.session_id, env, cwd or os.getcwd())
        check_size(path)
        if not is_local(settings.api) and not args.public_ok:
            print(public_warning(settings), file=sys.stderr)
            return EXIT_CONFIRM
        if warning:
            print(warning)
        run_id = upload(settings, path)
    except MosaicError as error:
        print(error, file=sys.stderr)
        return EXIT_ERROR

    print(f"Uploaded {path.name} to Mosaic.")
    print(f"Run: {settings.frontend}/runs/{run_id}")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
