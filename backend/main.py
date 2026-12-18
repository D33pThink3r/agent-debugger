import asyncio
import json
import logging
import os
import secrets
from collections.abc import Callable, Iterator
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import PurePath
from typing import Annotated, NamedTuple, TypeVar

import httpx
import psycopg
from fastapi import (
    BackgroundTasks,
    Cookie,
    Depends,
    FastAPI,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import analysis
import db
import flags
import hints
import llm_answers
import login_sessions
import outcome
import phases
import reference
from align import compare_phases, compare_steps
import swe_chat
import swiss_ai
from hugging_face import FileTooLargeError, HuggingFaceAccessError, UnexpectedAnswerError
from nebius import (
    NebiusError,
    check_run,
    drop_bad_artifacts,
    fetch_rows,
    fetch_run,
    get_artifacts,
    read_run_file,
)
from parse import get_task, get_task_title, parse_steps
from result import get_result
from swe_chat import NotImportableError, TranscriptNotFoundError


# How often the backend deletes the login sessions that have timed out.
LOGIN_SESSION_CLEANUP_INTERVAL_SECONDS = 3600


async def clean_up_login_sessions_regularly() -> None:
    """Delete the timed-out login sessions now and then every
    LOGIN_SESSION_CLEANUP_INTERVAL_SECONDS, until the backend stops. A failed run is logged,
    and the next one tries again."""
    while True:
        try:
            # In a thread: the database call would otherwise block every other request.
            await asyncio.to_thread(login_sessions.delete_timed_out_login_sessions)
        except Exception:
            logger.exception("Deleting the timed-out login sessions failed")
        await asyncio.sleep(LOGIN_SESSION_CLEANUP_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.create_tables()
    cleanup = asyncio.create_task(clean_up_login_sessions_regularly())
    try:
        yield
    finally:
        cleanup.cancel()


logger = logging.getLogger(__name__)

app = FastAPI(title="Mosaic API", lifespan=lifespan)

# The frontends allowed to call the API with the login session cookie. Never "*": browsers refuse
# credentials with a wildcard, and it would let any site act as the logged-in user.
CORS_ORIGINS = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# The methods that change data.
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


@app.middleware("http")
async def check_origin(request: Request, call_next):
    """Refuse a request that changes data when a browser sent it from a page that isn't one
    of our frontends (cross-site request forgery)."""
    origin = request.headers.get("origin")
    if request.method in UNSAFE_METHODS and origin is not None and origin not in CORS_ORIGINS:
        return JSONResponse(status_code=403, content={"detail": "Unknown origin"})
    return await call_next(request)


# The cookie that holds the login session's token. "__Host-" makes the browser refuse it
# unless it is Secure, has Path=/ and no Domain, so no other ivia.isginf.ch app can set it.
LOGIN_SESSION_COOKIE = "__Host-session"
LoginSessionCookie = Annotated[str | None, Cookie(alias=LOGIN_SESSION_COOKIE)]
# The cookie's attributes, for setting it and for deleting it: a browser deletes a cookie
# only when they match, so both read them from here.
LOGIN_SESSION_COOKIE_ATTRIBUTES = {
    "path": "/",
    "secure": True,
    "httponly": True,
    "samesite": "lax",
}
# The shared demo login key. Empty (not set): no one can log in.
DEMO_LOGIN_KEY = os.getenv("DEMO_LOGIN_KEY", "")
# One answer for every failed login, so it never tells why it failed.
LOGIN_FAILED_MESSAGE = "Wrong login key"


class Login(BaseModel):
    key: str


def is_demo_login_key(key: str) -> bool:
    """Whether the key is the demo login key. In constant time, so the time an answer takes
    doesn't tell how much of a guess was right. False if no demo login key is set."""
    return bool(DEMO_LOGIN_KEY) and secrets.compare_digest(
        key.encode(), DEMO_LOGIN_KEY.encode()
    )


# The 401's message for a request that changes data from a browser that isn't logged in.
NOT_LOGGED_IN_MESSAGE = "Log in to change data"


def require_login(login_token: LoginSessionCookie = None) -> None:
    """Answer 401 unless this browser is logged in. Every endpoint that changes data
    depends on it, so the backend checks the login, not only the frontend."""
    with database_errors():
        logged_in = login_sessions.is_logged_in(login_token)
    if not logged_in:
        raise HTTPException(status_code=401, detail=NOT_LOGGED_IN_MESSAGE)


# For an endpoint's dependencies: dependencies=[LOGIN_REQUIRED].
LOGIN_REQUIRED = Depends(require_login)


@app.post("/auth/login", status_code=204)
def login(login: Login, response: Response, login_token: LoginSessionCookie = None):
    """Log in with the demo login key: start a login session and set its cookie."""
    if not is_demo_login_key(login.key):
        raise HTTPException(status_code=401, detail=LOGIN_FAILED_MESSAGE)
    with database_errors():
        # A new login session on every login; the one this browser had before ends.
        login_sessions.end_login_session(login_token)
        token = login_sessions.start_login_session()
    response.set_cookie(
        LOGIN_SESSION_COOKIE,
        token,
        max_age=int(login_sessions.ABSOLUTE_TIMEOUT.total_seconds()),
        **LOGIN_SESSION_COOKIE_ATTRIBUTES,
    )


@app.get("/auth/me")
def me(login_token: LoginSessionCookie = None):
    """Whether this browser is logged in. Being logged out is not an error, so always 200."""
    with database_errors():
        return {"logged_in": login_sessions.is_logged_in(login_token)}


@app.post("/auth/logout", status_code=204)
def logout(response: Response, login_token: LoginSessionCookie = None):
    """End this browser's login session and remove its cookie."""
    with database_errors():
        login_sessions.end_login_session(login_token)
    response.delete_cookie(LOGIN_SESSION_COOKIE, **LOGIN_SESSION_COOKIE_ATTRIBUTES)


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


# The errors that mean "the database can't be reached" (RuntimeError: DATABASE_URL isn't set).
DATABASE_DOWN_ERRORS = (psycopg.OperationalError, RuntimeError)
DATABASE_DOWN_MESSAGE = "Database is not available"
# The 404 for a run that isn't stored, or a row that the nebius or SWE-chat dataset
# doesn't have.
RUN_NOT_FOUND_MESSAGE = "Run not found"


@contextmanager
def database_errors() -> Iterator[None]:
    """Turn 'the database can't be reached' into a 503 for the caller."""
    try:
        yield
    except DATABASE_DOWN_ERRORS as e:
        raise HTTPException(status_code=503, detail=DATABASE_DOWN_MESSAGE) from e


# The 502's message when Hugging Face can't be reached. The frontend shows a 502's detail as
# it is, so the message says what to do too: waiting can fix this one, unlike a missing token.
HUGGING_FACE_DOWN_MESSAGE = "Hugging Face could not be reached. Try again in a moment"
# The 502's message when Hugging Face answers with an error, such as a 503 while it is busy.
# Its status and words go to the log, not to the person.
HUGGING_FACE_ERROR_MESSAGE = "Hugging Face could not answer right now. Try again in a moment"
# The most characters of an error answer (Hugging Face's, Swiss AI's) the log keeps.
MAX_LOGGED_ERROR_CHARS = 500


def get_error_text(response: httpx.Response) -> str:
    """The start of an error answer's body, for the log. Empty for a streamed answer (a
    transcript download), whose body isn't read."""
    try:
        return response.text[:MAX_LOGGED_ERROR_CHARS]
    except httpx.ResponseNotRead:
        return ""


@contextmanager
def http_errors(service: str, error_message: str, down_message: str) -> Iterator[None]:
    """Turn 'the service answers with an error' into a 502 with error_message, and 'it can't
    be reached' into one with down_message. The status and the answer's words go to the
    log, not to the person."""
    try:
        yield
    except httpx.HTTPStatusError as e:
        logger.warning(
            "%s answered %s to %s: %s",
            service,
            e.response.status_code,
            e.request.url,  # no secret: tokens and keys are in a header
            get_error_text(e.response),
        )
        raise HTTPException(status_code=502, detail=error_message) from e
    except httpx.HTTPError as e:
        logger.warning("%s could not be reached: %r", service, e)
        raise HTTPException(status_code=502, detail=down_message) from e


@contextmanager
def hugging_face_errors() -> Iterator[None]:
    """Turn 'Hugging Face can't be reached, answers with an error, sent something we can't
    read, or doesn't have a session's transcript' into a 502."""
    try:
        with http_errors("Hugging Face", HUGGING_FACE_ERROR_MESSAGE, HUGGING_FACE_DOWN_MESSAGE):
            yield
    except (
        HuggingFaceAccessError,
        UnexpectedAnswerError,
        NebiusError,
        TranscriptNotFoundError,
    ) as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


# The 502's message when Swiss AI can't be reached.
SWISS_AI_DOWN_MESSAGE = "Swiss AI could not be reached. Try again in a moment"
# The 502's message when Swiss AI answers with an error. Its status and words go to the log.
SWISS_AI_ERROR_MESSAGE = "Swiss AI could not answer right now. Try again in a moment"


@contextmanager
def swiss_ai_errors() -> Iterator[None]:
    """Turn the Swiss AI client's errors into answers: no key is a 503, no key free this
    minute a 429, and every key refused, an error answer or one we can't read a 502."""
    try:
        with http_errors("Swiss AI", SWISS_AI_ERROR_MESSAGE, SWISS_AI_DOWN_MESSAGE):
            yield
    except swiss_ai.SwissAiNotConfiguredError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    except swiss_ai.SwissAiRateLimitedError as e:
        raise HTTPException(status_code=429, detail=str(e)) from e
    except (swiss_ai.SwissAiAccessError, swiss_ai.SwissAiUnexpectedAnswerError) as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


def import_run(
    run: dict, nebius_row: int | None = None, truncated: frozenset[str] = frozenset()
) -> int:
    """Check a run in nebius's shape, turn it into steps and store it with its artifacts
    (its final patch and evaluation log). Returns its new id.

    nebius_row is the dataset row it came from, or None for an uploaded file. truncated is
    the columns Hugging Face cut short; a run file is whole, so it is all there is. Raises
    NebiusError if the run can't be read, and the database's errors (see database_errors).
    """
    check_run(run)
    steps = parse_steps(run["trajectory"])
    return db.save_run(
        nebius_row,
        run,
        get_task(run["trajectory"]),
        steps,
        artifacts=get_artifacts(run, truncated),
    )


def already_imported(response: Response, run_id: int) -> dict:
    """The answer for a nebius row or SWE-chat session that is already stored as a run: 200
    and that run's id."""
    response.status_code = 200
    return {"id": run_id}


@app.post(
    "/api/runs/import/nebius/{row}", status_code=201, dependencies=[LOGIN_REQUIRED]
)
def import_nebius_run(
    response: Response, background_tasks: BackgroundTasks, row: int = Path(ge=0)
):
    # Each nebius row is one run, so importing it again returns the stored run.
    with database_errors():
        existing_id = db.find_nebius_runs([row]).get(row)
    if existing_id is not None:
        refresh_artifacts_if_not_fetched(existing_id)
        return already_imported(response, existing_id)

    with hugging_face_errors():
        fetched = fetch_run(row)
        if fetched is None:
            raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
        with database_errors():
            try:
                run_id = import_run(
                    drop_bad_artifacts(fetched["run"], row),
                    nebius_row=row,
                    truncated=fetched["truncated"],
                )
            # Another request imported the same row since we looked (two tabs, say).
            except psycopg.errors.UniqueViolation:
                return already_imported(response, db.find_nebius_runs([row])[row])
    # Fetch the task's reference fix after the answer is sent, so the import never waits on
    # it, and opening the run's outcome reads it from the database. Not in import_run, so
    # uploading many run files doesn't fetch it.
    background_tasks.add_task(store_reference, fetched["run"]["instance_id"])
    return {"id": run_id}


def store_reference(instance_id: str) -> None:
    """Fetch and store a task's reference fix (reference.get_reference), after an import has
    answered. Any error, Hugging Face's or the database's, only goes to the log: the run is
    imported anyway, and opening its outcome tries again."""
    try:
        reference.get_reference(instance_id)
    except Exception:
        logger.exception("Storing the reference fix of %s failed", instance_id)


# Limits for one upload. The largest run in the dataset's first 100 rows is about 140 KB.
MAX_UPLOAD_FILES = 20
MAX_UPLOAD_FILE_MB = 5
MAX_UPLOAD_FILE_BYTES = MAX_UPLOAD_FILE_MB * 1024 * 1024


IMPORT_FAILED_MESSAGE = "The run could not be imported"
# An uploaded transcript without a prompt: what is wrong, and which file to choose instead.
# A SWE-chat session keeps swe_chat's own message.
TRANSCRIPT_NO_PROMPT_MESSAGE = (
    "This transcript has no message from you. "
    "Choose a Claude Code transcript where you asked Claude Code something."
)


def import_uploaded_file(data: bytes, filename: str | None) -> int:
    """Store an uploaded file as a run and return its id: a Claude Code transcript (.jsonl,
    swe_chat.is_transcript), or else a run file in nebius's shape (import_run). Raises
    NebiusError with the reason the file can't be read."""
    # A run file is one JSON object with a trajectory, whatever its name: read once, as
    # read_run_file would. Anything else that isn't a transcript gets read_run_file's error.
    try:
        parsed = json.loads(data)
    except (ValueError, RecursionError):
        parsed = None
    if isinstance(parsed, dict) and "trajectory" in parsed:
        return import_run(parsed)
    if not swe_chat.is_transcript(data, filename):
        return import_run(read_run_file(data))
    try:
        transcript = swe_chat.parse_transcript(data)
    except NotImportableError as e:  # parse_transcript's only reason: no prompt
        raise NebiusError(TRANSCRIPT_NO_PROMPT_MESSAGE) from e
    # Stored in nebius's shape, as a SWE-chat session: instance_id is the transcript's session
    # id (or the file's name if no line names one), the task is the first prompt. A
    # transcript has no score, so it isn't counted as solved, as an unscored SWE-chat
    # session isn't.
    run = {
        "instance_id": transcript.session_id or PurePath(filename or "session").stem,
        "model_name": transcript.model_name or swe_chat.CLAUDE_CODE,
        "target": False,
        "exit_status": None,
    }
    return db.save_run(
        None,
        run,
        transcript.task,
        transcript.steps,
        claude_code_transcript=True,
    )


@app.post("/api/runs/import/files", dependencies=[LOGIN_REQUIRED])
def import_run_files(files: list[UploadFile]):
    # Each file is imported on its own, and the results are in the order of the files.
    # Uploading a file again stores its run again. Once the file count is checked, every
    # error while importing a file becomes that file's result, never an error for the
    # request, so the files stored before it keep their ids and aren't sent (and stored)
    # again:
    # - too large, or a run we can't read: why, with "retry": false (it would fail again)
    # - the database can't be reached: DATABASE_DOWN_MESSAGE, with "retry": true
    # - anything else: IMPORT_FAILED_MESSAGE, with "retry": false; the error goes to the log
    if len(files) > MAX_UPLOAD_FILES:
        raise HTTPException(
            status_code=413, detail=f"Upload at most {MAX_UPLOAD_FILES} files at once"
        )
    results = []
    for file in files:
        run_id, error, retry = None, None, False
        try:
            data = file.file.read(MAX_UPLOAD_FILE_BYTES + 1)
            if len(data) > MAX_UPLOAD_FILE_BYTES:
                error = f"The file is larger than {MAX_UPLOAD_FILE_MB} MB"
            else:
                run_id = import_uploaded_file(data, file.filename)
        except NebiusError as e:
            error = str(e)
        except DATABASE_DOWN_ERRORS:
            error, retry = DATABASE_DOWN_MESSAGE, True
        except Exception:
            logger.exception("Importing the uploaded file %r failed", file.filename)
            error = IMPORT_FAILED_MESSAGE
        results.append(
            {"filename": file.filename, "id": run_id, "error": error, "retry": retry}
        )
    return results


# The most runs one page of the nebius list may hold. Hugging Face sends a nebius page with
# the runs' full trajectories, about 70 KB each, and the backend reads all of it to send only
# a summary.
MAX_DATASET_PAGE = 50
# The most pages each of get_dataset_page (nebius) and get_swe_chat_page keeps. A page holds
# at most MAX_DATASET_PAGE runs or SWE_CHAT_ROWS_PER_PAGE sessions (DatasetRun or
# swe_chat.Session), usually a few hundred bytes each, so up to about 30 KB, and each cache
# up to about 8 MB. An estimate, not a bound: a task title is one line of the task, and a
# session's repo a name, but no length is enforced.
DATASET_PAGE_CACHE_SIZE = 256


class DatasetRun(NamedTuple):
    """A dataset run as the import popup lists it, without its run id. Immutable, so no
    caller can change the copy that get_dataset_page keeps. The field names are the keys
    of GET /api/datasets/nebius/runs, so renaming one changes the API."""

    row: int
    instance_id: str
    task_title: str | None
    solved: bool


class DatasetPage(NamedTuple):
    """One page of dataset runs, and the dataset's number of runs (as fetch_rows)."""

    runs: tuple[DatasetRun, ...]
    total: int


# The cache is per backend process and has no expiry, because the dataset's rows don't
# change. If the dataset ever changes, restart the backend to drop the old pages.
# lru_cache doesn't keep errors, so a page is fetched again if Hugging Face failed or if
# one of its runs can't be read (NebiusError), every time it is asked for.
@lru_cache(maxsize=DATASET_PAGE_CACHE_SIZE)
def get_dataset_page(offset: int, limit: int) -> DatasetPage:
    """Return the page of up to `limit` dataset runs from row `offset` on, fetched from
    Hugging Face the first time and then kept in memory.

    Raises like fetch_rows, and NebiusError if a run can't be read (check_run). The page
    doesn't use the runs' artifacts, so they aren't checked: a bad one never hides a page.
    """
    rows, total = fetch_rows(offset, limit)
    for row in rows:
        check_run(row["run"], check_artifacts=False)
    runs = tuple(
        DatasetRun(
            row=row["row"],
            instance_id=row["run"]["instance_id"],
            task_title=get_task_title(get_task(row["run"]["trajectory"])),
            solved=row["run"]["target"],  # nebius calls a solved run's flag "target"
        )
        for row in rows
    )
    return DatasetPage(runs, total)


@app.get("/api/datasets/nebius/runs")
def list_dataset_runs(
    offset: int = Query(0, ge=0),
    limit: int = Query(ge=1, le=MAX_DATASET_PAGE),
):
    with hugging_face_errors():
        page = get_dataset_page(offset, limit)
    # Not cached: read on every request, so a row imported a moment ago shows its run id.
    with database_errors():
        run_ids = db.find_nebius_runs([run.row for run in page.runs])
    # The browser gets only what the import popup lists.
    return {
        "total": page.total,
        "runs": [
            # run_id is null until this row is imported.
            {**run._asdict(), "run_id": run_ids.get(run.row)}
            for run in page.runs
        ],
    }


# One page of SWE-chat sessions (swe_chat.Session), and the dataset's number of sessions.
class SweChatPage(NamedTuple):
    sessions: tuple[swe_chat.Session, ...]
    total: int


# Cached like get_dataset_page, for the same reasons: the rows don't change, and errors
# aren't kept. A session is a few hundred bytes without its transcript, which is never cached.
@lru_cache(maxsize=DATASET_PAGE_CACHE_SIZE)
def get_swe_chat_page(offset: int, limit: int) -> SweChatPage:
    """Return the page of up to `limit` SWE-chat sessions from dataset row `offset` on,
    fetched from Hugging Face the first time and then kept in memory. The list and the
    import look rows up with it. Raises like swe_chat.fetch_sessions."""
    sessions, total = swe_chat.fetch_sessions(offset, limit)
    return SweChatPage(tuple(sessions), total)


# The dataset rows one page of the SWE-chat list reads: the most Hugging Face's /rows sends
# at once. About 68 in 100 can be imported.
SWE_CHAT_ROWS_PER_PAGE = 100


@app.get("/api/datasets/swe-chat/sessions")
def list_swe_chat_sessions(cursor: int = Query(0, ge=0)):
    # Reads SWE_CHAT_ROWS_PER_PAGE dataset rows from row `cursor` on, and lists only the
    # sessions that can be imported (Session.why_not_importable): the others are spread
    # through the dataset, and a list of them would be mostly rows without an Import. So a
    # page can hold fewer sessions than it read, even none. next_cursor is the row the next
    # page starts at, or null after the dataset's last row. Not Hugging Face's /filter,
    # which often answers 503 after 20 s while it builds its index (#50).
    with hugging_face_errors():
        page = get_swe_chat_page(cursor, SWE_CHAT_ROWS_PER_PAGE)
    importable = [s for s in page.sessions if s.importable]
    next_cursor = cursor + len(page.sessions)
    # No rows read: past the end, or Hugging Face sent none, which would never move on.
    if not page.sessions or next_cursor >= page.total:
        next_cursor = None
    # Not cached: read on every request, so a session imported a moment ago shows its run id.
    with database_errors():
        run_ids = db.find_swe_chat_runs([s.session_id for s in importable])
    return {
        "next_cursor": next_cursor,
        "sessions": [
            {
                "row": s.row,
                "session_id": s.session_id,
                "repo": s.repo,
                "created_at": s.created_at,
                "agent": s.agent,
                "tool_call_count": s.tool_call_count,
                "score": s.score,
                "solved": s.solved,
                "importable": s.importable,
                # Why it can't be imported, for the person; null if it can.
                "why_not_importable": s.why_not_importable,
                # null until this session is imported.
                "run_id": run_ids.get(s.session_id),
            }
            for s in importable
        ],
    }


@app.post(
    "/api/runs/import/swe-chat/{row}", status_code=201, dependencies=[LOGIN_REQUIRED]
)
def import_swe_chat_session(response: Response, row: int = Path(ge=0)):
    """Import the SWE-chat session in this row: 201 with the new run's id, 200 with the
    stored run's id if the session is already imported, 404 for a row the dataset doesn't
    have, 422 for a session that can't be imported (not Claude Code, no transcript, a
    transcript larger than swe_chat.MAX_TRANSCRIPT_MB, or no prompt), 502 if Hugging Face
    fails us or doesn't have the row's transcript file."""
    with hugging_face_errors():
        page = get_swe_chat_page(row, 1)
    if not page.sessions:
        raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
    session = page.sessions[0]
    if session.why_not_importable is not None:
        raise HTTPException(status_code=422, detail=session.why_not_importable)

    # Each session is one run, so importing it again returns the stored run.
    with database_errors():
        existing_id = db.find_swe_chat_runs([session.session_id]).get(session.session_id)
    if existing_id is not None:
        return already_imported(response, existing_id)

    with hugging_face_errors():
        try:
            transcript = swe_chat.parse_transcript(swe_chat.fetch_transcript(session))
        except FileTooLargeError as e:
            raise HTTPException(
                status_code=422,
                detail=f"The transcript is too large: larger than "
                f"{swe_chat.MAX_TRANSCRIPT_MB} MB",
            ) from e
        except NotImportableError as e:
            raise HTTPException(status_code=422, detail=str(e)) from e
    # Stored in nebius's shape: instance_id is the session, the task is the first prompt.
    run = {
        "instance_id": session.session_id,
        # model_name is NOT NULL, and some transcripts name no model.
        "model_name": transcript.model_name or swe_chat.CLAUDE_CODE,
        "target": session.solved,
        "exit_status": None,
    }
    with database_errors():
        try:
            run_id = db.save_run(
                None,
                run,
                transcript.task,
                transcript.steps,
                swe_chat_session=session.session_id,
                score=session.score,
            )
        # Another request imported the same session since we looked (two tabs, say).
        except psycopg.errors.UniqueViolation:
            return already_imported(
                response, db.find_swe_chat_runs([session.session_id])[session.session_id]
            )
    return {"id": run_id}


def get_source(run: dict) -> str:
    """Where a stored run came from: "nebius", "swe-chat", "claude-code" (an uploaded Claude
    Code transcript) or "file" (an uploaded run file). Not stored, but read from the columns
    that say: a run has at most one of them."""
    if run["nebius_row"] is not None:
        return "nebius"
    if run["swe_chat_session"] is not None:
        return "swe-chat"
    if run["claude_code_transcript"]:
        return "claude-code"
    return "file"


def add_source(run: dict) -> None:
    """Replace the run's source columns with its source. The answer keeps its score."""
    run["source"] = get_source(run)
    del run["nebius_row"], run["swe_chat_session"], run["claude_code_transcript"]


@app.get("/api/runs")
def list_runs():
    # Only what the run library lists: GET /api/runs/{id} returns a run's full task and steps.
    with database_errors():
        runs = db.list_runs()
    # The title isn't stored, so its rule can change without importing runs again.
    for run in runs:
        run["task_title"] = get_task_title(run.pop("task"))
        add_source(run)
    return runs


# The largest value of a PostgreSQL INTEGER, such as runs.id and flags.id. A larger id would
# be a database error.
MAX_INTEGER_ID = 2147483647
MAX_RUN_ID = MAX_INTEGER_ID
# A run id in the query (?a=1) and in the path (/api/runs/1): from 1 to MAX_RUN_ID.
RunIdQuery = Annotated[int, Query(ge=1, le=MAX_RUN_ID)]
RunIdPath = Annotated[int, Path(ge=1, le=MAX_RUN_ID)]
# The 422 of GET /api/runs/compare for two runs of different tasks.
DIFFERENT_TASKS_MESSAGE = "Only runs of the same task can be compared"


def find_run(run_id: int) -> dict:
    """Return a stored run with its steps (db.get_run), or answer 404 if there is none."""
    with database_errors():
        run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
    return run


# Declared before GET /api/runs/{run_id}, which would otherwise take "compare" as a run id.
@app.get("/api/runs/compare")
def compare_runs(a: RunIdQuery, b: RunIdQuery):
    """Align the steps of runs a and b, two runs of the same task, by their step labels.

    Answers {"pairs": [...], "first_divergence": index or null}. Each pair is one row of
    the comparison, in order, and every step of both runs is in exactly one pair:

    - "a", "b": the step's position in run a and in run b (steps.position, from 0), or
      null on the side that has no step in this row.
    - "label_a", "label_b": those steps' step labels, such as "edit" or
      "open src/widget.py" (see get_step_label in align.py), null where "a" or "b" is.
    - "match": "same" (both steps have the same step label), "different" (both runs have a
      step here, with different step labels), "only_a" or "only_b" (a step only one run
      has).

    "first_divergence" is the index in "pairs" of the first pair that isn't "same", or null
    if the runs' step labels are all the same.

    404 if either run doesn't exist, 422 if they are runs of different tasks (instance_id).
    Any two runs of one task can be compared, solved or failed, even a run with itself.
    """
    run_a, run_b = find_runs_of_one_task(a, b)
    # Step labels aren't stored, so their rule can change without importing runs again.
    return compare_steps(run_a["steps"], run_b["steps"])


def find_runs_of_one_task(a: int, b: int) -> tuple[dict, dict]:
    """Runs a and b (find_run), or 422 if they are runs of different tasks (instance_id): only
    runs of one task are compared."""
    run_a, run_b = find_run(a), find_run(b)
    if run_a["instance_id"] != run_b["instance_id"]:
        raise HTTPException(status_code=422, detail=DIFFERENT_TASKS_MESSAGE)
    return run_a, run_b


# Declared before GET /api/runs/{run_id}/phases, which would otherwise take "compare" as a run id.
@app.get("/api/runs/compare/phases")
def compare_run_phases(a: RunIdQuery, b: RunIdQuery):
    """Align the phases (#58) of runs a and b, two runs of the same task (#63), as
    compare_phases in align.py does: phases of the same kind that share a file, or of the same
    kind when either names no files, pair up. No AI model is asked.

    Answers {"phases_a", "phases_b", "pairs", "first_divergence"}:

    - "phases_a", "phases_b": each run's last phases found, as GET /api/runs/{id}/phases
      answers them, or null for a run whose phases were never found. They come with the pairs,
      so the pairs always point into the phases they were made from.
    - "pairs": one row per pair, in order, and every phase of both runs is in exactly one:
      "a" and "b" are the phase's index in phases_a and phases_b (from 0) or null, and "match"
      is "same", "different", "only_a" or "only_b", as in GET /api/runs/compare. null when
      either run has no phases.
    - "first_divergence": the index in "pairs" of the first pair that isn't "same", or null
      if every phase pairs up or there are no pairs.

    404 if either run doesn't exist, 422 if they are runs of different tasks.
    """
    with database_errors():
        # Only the runs' tasks, not their steps: the phases are all this compares.
        tasks = [db.get_instance_id(run_id) for run_id in (a, b)]
    if None in tasks:
        raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
    if tasks[0] != tasks[1]:
        raise HTTPException(status_code=422, detail=DIFFERENT_TASKS_MESSAGE)
    with database_errors():
        found = [db.get_phases(run_id, PHASES_STALE_AFTER) for run_id in (a, b)]
    phases_a, phases_b = (None if stored is None else stored["phases"] for stored in found)
    if phases_a is None or phases_b is None:
        compared = {"pairs": None, "first_divergence": None}
    else:
        compared = compare_phases(phases_a, phases_b)
    return {"phases_a": phases_a, "phases_b": phases_b, **compared}


def add_results(steps: list[dict]) -> None:
    """Add each step's result. The result isn't stored, so its rules can change without
    importing runs again. is_error is only an input to it, so the steps keep their fields."""
    for step in steps:
        step["result"] = get_result(step["kind"], step["output"], step.pop("is_error"))


@app.get("/api/runs/{run_id}")
def get_run(run_id: RunIdPath):
    run = find_run(run_id)
    add_source(run)
    add_results(run["steps"])
    return run


def find_artifact_columns(run_id: int) -> dict:
    """Return what a stored run's outcome is made of (db.get_artifact_columns), or answer
    404 if there is no such run."""
    with database_errors():
        run = db.get_artifact_columns(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
    return run


@app.get("/api/runs/{run_id}/outcome")
def get_run_outcome(run_id: RunIdPath):
    """A run's outcome: {"run_id", "source", "judgement", "exit_status", "artifacts",
    "evaluation", "patch", "reference", "reference_comparison", "summary"}.

    judgement is {"solved", "score", "basis"}: basis "hidden_tests" for nebius and run files
    (score null), "ai_score" for SWE-chat (its score, or null if unscored), "none" for a
    Claude Code transcript (score null). artifacts has "final_patch" and "eval_log", each
    {"status", "chars"}: status as outcome.get_availability, chars the stored text's length,
    or null without one. evaluation is the hidden tests' results
    (evaluation.parse_evaluation), null without a log to read. patch is {"files":
    patches.parse_patch}, or {"files": null, "unparsed": true} if the final patch can't be
    read as a diff, null without one. reference is the task's reference fix and how the
    run's hidden tests did on its target and kept tests (reference.describe_reference): for
    nebius runs and run files, fetched from Hugging Face the first time and stored; null for
    SWE-chat runs and Claude Code transcripts, and while Hugging Face fails, which doesn't
    fail this answer. A new final-patch file the reference fix creates too is never a
    scratch file.

    Each hunk of a non-scratch file has "matching_edits", the applied edits of the run's
    steps (as GET /api/runs/{id} answers them) whose new lines match it, and
    "rejected_attempts", the edits on its file not known to be applied, each {"position",
    "result"} with result "rejected" or "outcome_unknown" (matching.py); null on a scratch
    file's hunks. reference_comparison is where each non-scratch file is against
    the reference fix (matching.compare_with_reference), null without a reference fix to
    compare with. summary is the outcome summary (summary.summarize): a category, headline
    and start step where a rule is certain (all null otherwise), and the evidence, which
    cites the run's failure flags as GET /api/runs/{id}/flags lists them, rejected ones
    left out, or says they couldn't be read; null if it can't be made.
    404 if the run doesn't exist. Separate from GET /api/runs/{id}, which stays small.
    """
    run = find_artifact_columns(run_id)
    source = get_source(run)
    reference_task = find_reference(run, source)
    with database_errors():
        steps = db.get_steps(run_id)
    add_results(steps)
    return outcome.describe_outcome(
        run, source, reference_task, steps, outcome_flags(run_id, steps, run.get("task") or "")
    )


def outcome_flags(run_id: int, steps: list[dict], task: str) -> list[dict] | None:
    """The run's current failure flags for its outcome summary (current_flags). A database
    that is down still answers 503, as elsewhere; any other error, such as a failing
    detector, is logged and gives None, so the outcome is still shown and its summary says
    the flags couldn't be read."""
    try:
        return current_flags(run_id, steps, task)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Finding the failure flags of run %s for its outcome failed", run_id)
        return None


def find_reference(run: dict, source: str) -> dict | None:
    """The reference fix of a stored run's task (reference.get_reference), or None: for a
    SWE-chat run or a Claude Code transcript, or while Hugging Face fails. Answers 503 if the
    database is down."""
    if source not in reference.REFERENCE_SOURCES:
        return None
    with database_errors():
        return reference.get_reference(run["instance_id"])


# The most characters of an artifact one request returns.
MAX_ARTIFACT_CHARS = 200_000
ARTIFACT_NOT_FOUND_MESSAGE = "Artifact not found"


@app.get("/api/runs/{run_id}/artifacts/{name}")
def read_run_artifact(
    run_id: RunIdPath,
    name: str,
    offset: int = Query(0, ge=0),
    limit: int = Query(MAX_ARTIFACT_CHARS, ge=1, le=MAX_ARTIFACT_CHARS),
):
    """Up to `limit` characters of a run's artifact ("final_patch" or "eval_log"), or of its
    task's reference fix ("reference_patch"), from character `offset` on: {"name",
    "total_chars", "offset", "text", "partial", "truncated_at_source"}. partial is true when
    text isn't the whole artifact, so the caller asks for the next slice;
    truncated_at_source when Hugging Face cut the artifact short, so even the whole stored
    text is only its start (never for a reference fix, stored only whole). The text is
    plain text, never HTML. 404 if the run doesn't exist, or the artifact isn't present or
    truncated: for a reference fix, if the task has none or Hugging Face can't be reached."""
    run = find_artifact_columns(run_id)
    source = get_source(run)
    if name == outcome.REFERENCE_PATCH:
        artifact = outcome.read_reference_patch(find_reference(run, source), offset, limit)
    else:
        artifact = outcome.read_artifact(run, source, name, offset, limit)
    if artifact is None:
        raise HTTPException(status_code=404, detail=ARTIFACT_NOT_FOUND_MESSAGE)
    return artifact


# The 409 when a stored dataset run's row on Hugging Face holds another run.
OUTCOME_MISMATCH_MESSAGE = "The dataset row no longer holds this run"
# The 422 when refreshing the outcome of a run that isn't a dataset run.
NOT_A_DATASET_RUN_MESSAGE = "Only dataset runs can fetch their outcome again"


def fetch_artifacts(stored: dict) -> dict:
    """Fetch a stored dataset run's artifacts (nebius.get_artifacts) from its row on Hugging
    Face. Answers 409 if the row is gone or holds another run: another instance_id or
    model_name. Raises like fetch_run and check_run otherwise (see hugging_face_errors)."""
    fetched = fetch_run(stored["nebius_row"])
    if fetched is not None:
        fetched["run"] = drop_bad_artifacts(fetched["run"], stored["nebius_row"])
        check_run(fetched["run"])
    # The stored names went through strip_nul, so the fetched ones do too.
    if fetched is None or (
        db.strip_nul(fetched["run"]["instance_id"]) != stored["instance_id"]
        or db.strip_nul(fetched["run"]["model_name"]) != stored["model_name"]
    ):
        raise HTTPException(status_code=409, detail=OUTCOME_MISMATCH_MESSAGE)
    return get_artifacts(fetched["run"], fetched["truncated"])


@app.post("/api/runs/{run_id}/refresh-outcome", dependencies=[LOGIN_REQUIRED])
def refresh_run_outcome(run_id: RunIdPath):
    """Fetch a dataset run's final patch and evaluation log again from its row, for runs
    imported before they were stored. Answers the new outcome, as GET
    /api/runs/{id}/outcome. Only the five artifact columns change, in one UPDATE: the run's
    id, steps, flags and verdicts stay. Calling it again only fetches them again.

    404 if the run doesn't exist, 422 if it isn't a dataset run, 409 if its row now holds
    another run, 502 (and nothing changed) if Hugging Face fails, 401 if not logged in.
    """
    stored = find_artifact_columns(run_id)
    if stored["nebius_row"] is None:
        raise HTTPException(status_code=422, detail=NOT_A_DATASET_RUN_MESSAGE)
    refetch_artifacts(run_id, stored)
    return get_run_outcome(run_id)


def refetch_artifacts(run_id: int, stored: dict) -> None:
    """Fetch a stored dataset run's artifacts again (fetch_artifacts) and replace the stored
    ones (db.save_artifacts). Answers like fetch_artifacts, hugging_face_errors and
    database_errors; if the fetch fails, nothing is written."""
    with hugging_face_errors():
        artifacts = fetch_artifacts(stored)
    with database_errors():
        db.save_artifacts(run_id, artifacts)


def refresh_artifacts_if_not_fetched(run_id: int) -> None:
    """For the nebius import of a row already stored: fetch the run's artifacts if it was
    imported before they were stored. Best effort: the import answers the stored run's id
    even if this fails, as it did before, and the failure goes to the log."""
    try:
        stored = find_artifact_columns(run_id)
        if stored["outcome_fetched_at"] is not None:
            return
        refetch_artifacts(run_id, stored)
    except HTTPException as e:
        logger.warning(
            "Fetching the artifacts of run %s failed: %s %s", run_id, e.status_code, e.detail
        )


# A flag id in the path: flags.id is a PostgreSQL INTEGER too.
FlagIdPath = Annotated[int, Path(ge=1, le=MAX_INTEGER_ID)]
FLAG_NOT_FOUND_MESSAGE = "Flag not found"


@app.get("/api/runs/{run_id}/flags")
def list_run_flags(run_id: RunIdPath):
    """A run's failure flags (#22), in the order of their first evidence step. Each is
    {"id", "detector", "step_positions", "summary", "verdict"}: step_positions are the
    evidence steps' positions (from 0), and verdict is "confirmed", "rejected" or null.

    The detectors run on every request, and a finding not stored yet is saved, so runs
    imported before a detector existed get its flags too. A finding already stored keeps
    its verdict. A stored flag the detectors no longer find (a rule changed) isn't listed.
    The run's AI phase concerns (#60) are flags too, from its stored phases (current_flags).
    Reading needs no login, like the run itself. 404 if the run doesn't exist.
    """
    run = find_run(run_id)
    add_results(run["steps"])
    return current_flags(run_id, run["steps"], run.get("task") or "")


def current_flags(run_id: int, steps: list[dict], task: str) -> list[dict]:
    """A stored run's current failure flags, as GET /api/runs/{id}/flags lists them: the
    detectors run on its steps (with their results, add_results), and the concerns of its
    stored phases (flags.concern_findings) are added to them. New findings are saved, and
    the stored flags they still find are returned with their verdicts. Answers 503 if the
    database is down."""
    findings = flags.find_flags(steps, task)
    with database_errors():
        phase_search = db.get_phases(run_id, PHASES_STALE_AFTER)
        findings += flags.concern_findings(phase_search["phases"] if phase_search else None)
        db.save_flags(run_id, findings)
        stored = db.list_flags(run_id)
    return flags.keep_current(stored, findings)


class Verdict(BaseModel):
    # null clears the verdict, so a mistaken click can be undone.
    verdict: flags.Verdict | None


@app.put("/api/flags/{flag_id}/verdict", dependencies=[LOGIN_REQUIRED])
def set_flag_verdict(flag_id: FlagIdPath, body: Verdict):
    """Confirm or reject a flag, or clear its verdict with null. Answers the flag, as GET
    /api/runs/{id}/flags lists it. 404 if there is no such flag, 401 if not logged in."""
    with database_errors():
        flag = db.set_flag_verdict(flag_id, body.verdict)
    if flag is None:
        raise HTTPException(status_code=404, detail=FLAG_NOT_FOUND_MESSAGE)
    return flag


# The prompt of POST /api/llm/ping: short, so the check costs little and answers fast.
PING_PROMPT = "Answer with one word: ready"


@app.post("/api/llm/ping", dependencies=[LOGIN_REQUIRED])
def ping_llm():
    """Ask Swiss AI one short question, to check that the keys and the model work. Answers
    the model and its reply. Logged in only, because every call uses up the rate limit."""
    model = swiss_ai.configured_model()
    with swiss_ai_errors():
        reply = swiss_ai.chat([{"role": "user", "content": PING_PROMPT}], model=model)
    return {"model": model, "reply": reply}


# How long a phase search may take before its row counts as cut off: two attempts of at most
# llm_answers.MAX_ANSWER_SECONDS each, plus a margin. A running row older than this was stopped,
# e.g. by a restart.
PHASES_STALE_AFTER = timedelta(minutes=12)
# The stored failure of a phase search that was cut off before it finished (see phases_body),
# and its HTTP status: a gateway timeout, as the search ran past its time limit.
STOPPED_MESSAGE = "Finding phases stopped before it finished. Start it again"
STOPPED_STATUS = 504
# The stored failure of a phase search that failed in a way nobody expected. Its traceback
# goes to the log.
PHASES_FAILED_MESSAGE = "Finding phases failed unexpectedly"


def phases_body(step_count: int, stored: db.PhaseSearch | None) -> dict:
    """The answer of GET and POST /api/runs/{id}/phases, from the run's phase search row
    (db.get_phases), or None if no phase search was ever started. status is None, "running",
    "done" or "failed", and says how the latest phase search went. answer_state is "reading"
    while the model reads the run (the frontend shows "AI is reading the run") and "writing"
    once its answer text arrives (the frontend shows "step {progress} of {step_count}", where
    progress is the highest step the answer has reached); it is None unless the status is
    running. A running row that is stale is reported as failed with STOPPED_MESSAGE and
    STOPPED_STATUS. phases are the last ones found, whatever the status, so a rerun or a failed
    rerun still shows them. When there are phases, clusters, returns and loops are computed
    from them (phases.find_clusters, find_returns); a loop is a return whose loop is true.
    Nothing is stored for them: they are computed on each request."""
    answer = {
        "status": None,
        "answer_state": None,
        "progress": 0,
        "step_count": step_count,
        "model": None,
        "error": None,
        "error_status": None,
        "started_at": None,
        "finished_at": None,
        "phases": None,
        "clusters": None,
        "returns": None,
        "loops": None,
    }
    if stored is None:
        return answer

    status, error, error_status = stored["status"], stored["error"], stored["error_status"]
    if stored["stale"]:
        status, error, error_status = "failed", STOPPED_MESSAGE, STOPPED_STATUS
    found = stored["phases"]
    returns = clusters = loops = None
    if found is not None:
        clusters = phases.find_clusters(found)
        returns = phases.find_returns(found)
        loops = [r for r in returns if r["loop"]]
    answer.update(
        status=status,
        answer_state=stored["answer_state"] if status == "running" else None,
        progress=stored["progress"],
        model=stored["model"],
        error=error,
        error_status=error_status,
        started_at=stored["started_at"],
        finished_at=stored["finished_at"],
        phases=found,
        clusters=clusters,
        returns=returns,
        loops=loops,
    )
    return answer


@app.get("/api/runs/{run_id}/phases")
def get_run_phases(run_id: RunIdPath):
    """A run's phases (#58) and their state, as phases_body answers them: status (null if
    never found, else "running", "done" or "failed"), answer_state (null unless running:
    "reading" or "writing"), progress and step_count (the frontend shows "step {progress} of
    {step_count}" while writing), model, error and error_status for a failure, started_at and
    finished_at, then phases, clusters, returns and loops: the phases are the last ones found,
    so while a rerun runs or after a failed one they are still shown. Reading needs no login,
    like the run itself. 404 if the run doesn't exist."""
    run = find_run(run_id)
    with database_errors():
        stored = db.get_phases(run_id, PHASES_STALE_AFTER)
    return phases_body(len(run["steps"]), stored)


@app.post("/api/runs/{run_id}/phases", dependencies=[LOGIN_REQUIRED])
def start_run_phases(
    run_id: RunIdPath, response: Response, background_tasks: BackgroundTasks
):
    """Start a phase search for a run's phases with the Swiss AI model (phases.find_phases).
    Answers 202 and the phase search's state as GET answers it, while the search runs in the
    background: it keeps running when the browser leaves. A search already running for the
    run is answered with 200 and its state; no second search starts. A rerun of a finished run
    replaces its phases when it succeeds. 404 if the run doesn't exist, 422 if it has no
    steps, 503 if Swiss AI isn't configured (nothing is stored then)."""
    run = find_run(run_id)
    if not run["steps"]:
        raise HTTPException(status_code=422, detail=phases.NO_STEPS_MESSAGE)
    if not swiss_ai.api_keys():
        raise HTTPException(status_code=503, detail=swiss_ai.NOT_CONFIGURED_MESSAGE)

    model = phases.configured_model()
    with database_errors():
        started_at = db.start_phases(run_id, model, PHASES_STALE_AFTER)
        stored = db.get_phases(run_id, PHASES_STALE_AFTER)
    if started_at is not None:
        background_tasks.add_task(
            find_and_store_phases, run_id, started_at, run["task"], run["steps"], model
        )
        response.status_code = 202
    else:
        response.status_code = 200
    return phases_body(len(run["steps"]), stored)


@contextmanager
def logged_database_errors(run_id: int, what: str = "phases") -> Iterator[None]:
    """Log, instead of raising, a database error while a background task stores a run's
    phases, or its analysis when what is "analysis": nobody is waiting for the answer, and the
    row stays running until it is stale."""
    try:
        yield
    except DATABASE_DOWN_ERRORS:
        logger.exception("Storing the %s of run %s failed: no database", what, run_id)


# The result that an AI job's work makes, and that its finish stores.
T = TypeVar("T")


def run_ai_job(
    job_name: str,
    run_id: int,
    work: Callable[[], T],
    finish: Callable[[T], None],
    fail: Callable[[str, int], None],
    failed_message: str,
    log_message: str,
) -> None:
    """Run one AI job of a run in the background and store its outcome, the same way for the
    phases, the analysis and a hint. work asks the model and returns the checked result, and
    finish stores it. A Swiss AI error is stored through fail with its reason and HTTP status,
    as the errors of other endpoints are (swiss_ai_errors); a bad answer is stored as a 502 and
    a slow one as a 504. Any other error is logged with log_message, the finished sentence for
    the log ("Analysing run 7 failed"), and stored as failed_message with status 500. job_name
    ("phases", "analysis", "hint") names the job in the log when the database can't be reached
    (logged_database_errors)."""
    try:
        with swiss_ai_errors():
            try:
                found = work()
            except llm_answers.BadAnswerError as e:
                raise HTTPException(status_code=502, detail=str(e)) from e
            except llm_answers.AnswerTooSlowError as e:
                raise HTTPException(status_code=504, detail=str(e)) from e
    except HTTPException as e:
        with logged_database_errors(run_id, job_name):
            fail(e.detail, e.status_code)
        return
    except Exception:
        logger.exception(log_message)
        with logged_database_errors(run_id, job_name):
            fail(failed_message, 500)
        return
    with logged_database_errors(run_id, job_name):
        finish(found)


def find_and_store_phases(
    run_id: int, started_at: datetime, task: str, steps: list[dict], model: str
) -> None:
    """Find a run's phases (phases.find_phases) and store them, after POST has answered. The
    search is the one that started at started_at: it changes the row only while it is still
    the run's current search, so a search overtaken by a newer one stores nothing. The model's
    answer state and progress are stored as its answer reaches each step. A failure is stored
    with its reason and HTTP status (the same as the Swiss AI errors of other endpoints), so
    GET shows it; an unexpected error is logged and stored as PHASES_FAILED_MESSAGE."""

    def on_progress(answer_state: str, progress: int) -> None:
        with logged_database_errors(run_id):
            db.set_phases_progress(run_id, started_at, answer_state, progress)

    run_ai_job(
        "phases",
        run_id,
        work=lambda: phases.find_phases(task, steps, model, on_progress),
        finish=lambda found: db.finish_phases(run_id, started_at, found),
        fail=lambda error, status: db.fail_phases(run_id, started_at, error, status),
        failed_message=PHASES_FAILED_MESSAGE,
        log_message=f"Finding the phases of run {run_id} failed",
    )


# How long an analysis may take before its row counts as cut off: as for phases, two attempts
# of at most llm_answers.MAX_ANSWER_SECONDS each, plus a margin. A running row older than this
# was stopped, e.g. by a restart.
ANALYSIS_STALE_AFTER = PHASES_STALE_AFTER
# The stored failure of an analysis that was cut off before it finished (see analysis_body),
# and the stored failure of one that failed in a way nobody expected. Its traceback goes to the
# log.
ANALYSIS_STOPPED_MESSAGE = "The analysis stopped before it finished. Start it again"
ANALYSIS_FAILED_MESSAGE = "The analysis failed unexpectedly"
# The 502 of POST when the run's reference fix can't be fetched from Hugging Face right now.
REFERENCE_UNAVAILABLE_MESSAGE = "The reference fix couldn't be fetched from Hugging Face. Try again"


def find_analysis_reference(run_id: int) -> dict | None:
    """The reference fix of a stored run's task (find_reference), for its analysis. Answers
    404 if the run doesn't exist, or it has no reference fix to compare with: a SWE-chat
    run or a Claude Code transcript, or a task the dataset has no row for. None while
    Hugging Face fails, which the caller answers."""
    run = find_artifact_columns(run_id)
    source = get_source(run)
    if source not in reference.REFERENCE_SOURCES:
        raise HTTPException(status_code=404, detail=analysis.NO_REFERENCE_MESSAGE)
    task = find_reference(run, source)
    if task is not None and not task["found"]:
        raise HTTPException(status_code=404, detail=analysis.NO_REFERENCE_MESSAGE)
    return task


def analysis_body(stored: db.StoredAnalysis | None) -> dict:
    """The answer of GET and POST /api/runs/{id}/analysis, from the run's analysis row
    (db.get_analysis), or None if no analysis was ever started. status is None, "running",
    "done" or "failed", and says how the latest analysis went. answer_state is "reading" while
    the model reads the run (the frontend shows "AI is reading the run") and "writing" once its
    answer text arrives (progress counts the claims written so far); it is None unless the
    status is running. A running row that is stale is reported as failed with
    ANALYSIS_STOPPED_MESSAGE and STOPPED_STATUS. analysis is the last one found, whatever the
    status, so a rerun or a failed rerun still shows it."""
    answer = {
        "status": None,
        "answer_state": None,
        "progress": 0,
        "model": None,
        "error": None,
        "error_status": None,
        "started_at": None,
        "finished_at": None,
        "analysis": None,
    }
    if stored is None:
        return answer

    status, error, error_status = stored["status"], stored["error"], stored["error_status"]
    if stored["stale"]:
        status, error, error_status = "failed", ANALYSIS_STOPPED_MESSAGE, STOPPED_STATUS
    answer.update(
        status=status,
        answer_state=stored["answer_state"] if status == "running" else None,
        progress=stored["progress"],
        model=stored["model"],
        error=error,
        error_status=error_status,
        started_at=stored["started_at"],
        finished_at=stored["finished_at"],
        analysis=stored["analysis"],
    )
    return answer


@app.get("/api/runs/{run_id}/analysis")
def get_run_analysis(run_id: RunIdPath):
    """A run's analysis (#61) and its state, as analysis_body answers them: status (null if
    never analysed, else "running", "done" or "failed"), answer_state (null unless running:
    "reading" or "writing"), progress (the claims written so far), model, error and
    error_status for a failure, started_at and finished_at, then analysis: the last one found,
    so while a rerun runs or after a failed one it is still shown. Reading needs no login, like
    the run itself. 404 if the run doesn't exist, or has no reference fix to compare with (a
    SWE-chat run or a Claude Code transcript, or a task the dataset has no row for)."""
    find_analysis_reference(run_id)
    with database_errors():
        stored = db.get_analysis(run_id, ANALYSIS_STALE_AFTER)
    return analysis_body(stored)


@app.post("/api/runs/{run_id}/analysis", dependencies=[LOGIN_REQUIRED])
def start_run_analysis(
    run_id: RunIdPath, response: Response, background_tasks: BackgroundTasks
):
    """Start an analysis of a run with the Swiss AI model (analysis.find_analysis). Answers 202
    and the analysis's state as GET answers it, while the analysis runs in the background: it
    keeps running when the browser leaves. An analysis already running for the run is answered
    with 200 and its state; no second one starts. A rerun of a finished analysis replaces it
    when it succeeds. 404 if the run doesn't exist, or has no reference fix to compare with;
    502 if the reference fix can't be fetched from Hugging Face right now; 503 if Swiss AI isn't
    configured; 409 if the run has no phases yet (nothing is stored then)."""
    task = find_analysis_reference(run_id)
    if task is None:
        raise HTTPException(status_code=502, detail=REFERENCE_UNAVAILABLE_MESSAGE)
    if not swiss_ai.api_keys():
        raise HTTPException(status_code=503, detail=swiss_ai.NOT_CONFIGURED_MESSAGE)

    with database_errors():
        found = db.get_phases(run_id, PHASES_STALE_AFTER)
    if found is None or found["phases"] is None:
        raise HTTPException(status_code=409, detail=analysis.NO_PHASES_MESSAGE)
    run = find_run(run_id)
    outcome_body = get_run_outcome(run_id)
    model = analysis.configured_model()
    with database_errors():
        started_at = db.start_analysis(run_id, model, ANALYSIS_STALE_AFTER)
        stored = db.get_analysis(run_id, ANALYSIS_STALE_AFTER)
    if started_at is not None:
        background_tasks.add_task(
            find_and_store_analysis,
            run_id,
            started_at,
            run["task"],
            run["steps"],
            found["phases"],
            outcome_body,
            model,
        )
        response.status_code = 202
    else:
        response.status_code = 200
    return analysis_body(stored)


def find_and_store_analysis(
    run_id: int,
    started_at: datetime,
    task: str,
    steps: list[dict],
    phases_found: list[dict],
    outcome_body: dict,
    model: str,
) -> None:
    """Analyse a run (analysis.find_analysis) and store it, after POST has answered. The
    analysis is the one that started at started_at: it changes the row only while it is still
    the run's current analysis, so one overtaken by a newer one stores nothing. The model's
    answer state and progress are stored as its answer reaches each claim. A failure is stored
    with its reason and HTTP status (the same as the Swiss AI errors of other endpoints), so GET
    shows it; an unexpected error is logged and stored as ANALYSIS_FAILED_MESSAGE."""

    def on_progress(answer_state: str, progress: int) -> None:
        with logged_database_errors(run_id, "analysis"):
            db.set_analysis_progress(run_id, started_at, answer_state, progress)

    run_ai_job(
        "analysis",
        run_id,
        work=lambda: analysis.find_analysis(
            task, steps, phases_found, outcome_body, model, on_progress
        ),
        finish=lambda found: db.finish_analysis(run_id, started_at, found),
        fail=lambda error, status: db.fail_analysis(run_id, started_at, error, status),
        failed_message=ANALYSIS_FAILED_MESSAGE,
        log_message=f"Analysing run {run_id} failed",
    )


# How long a step's hint may take before its row counts as cut off: as for the phases and the
# analysis, two attempts of at most llm_answers.MAX_ANSWER_SECONDS each, plus a margin. It is
# the same limit, so the rows of all three are read the same way.
HINT_STALE_AFTER = PHASES_STALE_AFTER
# The stored failure of a hint that was cut off before it finished (see hint_body), and the
# stored failure of one that failed in a way nobody expected. Its traceback goes to the log.
HINT_STOPPED_MESSAGE = "Asking the AI stopped before it finished. Try again"
HINT_FAILED_MESSAGE = "Asking the AI failed unexpectedly"
# The 422 of POST for a step that hints.can_hint refuses: it is short, an edit or an error.
NOT_HINTABLE_MESSAGE = (
    "Only a step with long output that isn't an edit or an error can be asked about"
)
# The 404 for a position that is no step of the run.
NO_STEP_MESSAGE = "Step not found"
# A step's position in the path: counted from 0, as the steps are stored.
StepPositionPath = Annotated[int, Path(ge=0, le=MAX_INTEGER_ID)]


def find_step(run_id: int, position: int) -> tuple[dict, dict]:
    """The stored run and its step at this position (counted from 0), with the step's result
    (main.add_results), which hints.can_hint reads. Answers 404 if the run doesn't exist, or
    it has no step at this position."""
    run = find_run(run_id)
    add_results(run["steps"])
    for step in run["steps"]:
        if step["position"] == position:
            return run, step
    raise HTTPException(status_code=404, detail=NO_STEP_MESSAGE)


def hint_body(stored: db.StoredHint | None) -> dict:
    """The answer of GET and POST /api/runs/{id}/steps/{position}/hint, from the step's row
    (db.get_hint), or None if no ask was ever started for it. status is None, "running", "done"
    or "failed", and says how the latest ask went. A running row that is stale is reported as
    failed with HINT_STOPPED_MESSAGE and STOPPED_STATUS. hint is set only when the status is
    done: a hint is asked for once, and a failed ask that starts again has none."""
    answer = {
        "status": None,
        "model": None,
        "error": None,
        "error_status": None,
        "started_at": None,
        "finished_at": None,
        "hint": None,
    }
    if stored is None:
        return answer

    status, error, error_status = stored["status"], stored["error"], stored["error_status"]
    if stored["stale"]:
        status, error, error_status = "failed", HINT_STOPPED_MESSAGE, STOPPED_STATUS
    answer.update(
        status=status,
        model=stored["model"],
        error=error,
        error_status=error_status,
        started_at=stored["started_at"],
        finished_at=stored["finished_at"],
        hint=stored["hint"],
    )
    return answer


@app.get("/api/runs/{run_id}/steps/{position}/hint")
def get_step_hint(run_id: RunIdPath, position: StepPositionPath):
    """A step's hint (#65, "Where should I look") and its state, as hint_body answers them:
    status (null if never asked, else "running", "done" or "failed"), model, error and
    error_status for a failure, started_at and finished_at, then hint: the last one found, with
    why, look and the line to look at. Reading needs no login, like the run itself. 404 if the
    run or the step doesn't exist."""
    # Only the step's existence is checked here, not the run's steps with their results: this
    # is polled every 2 seconds, so it stays cheap.
    with database_errors():
        exists = db.step_exists(run_id, position)
    if exists is None:
        raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
    if not exists:
        raise HTTPException(status_code=404, detail=NO_STEP_MESSAGE)
    with database_errors():
        stored = db.get_hint(db.StepKey(run_id, position), HINT_STALE_AFTER)
    return hint_body(stored)


@app.post("/api/runs/{run_id}/steps/{position}/hint", dependencies=[LOGIN_REQUIRED])
def start_step_hint(
    run_id: RunIdPath,
    position: StepPositionPath,
    response: Response,
    background_tasks: BackgroundTasks,
):
    """Ask the Swiss AI model where to look in a step's output (hints.find_hint). Answers 202
    and the hint's state as GET answers it, while the ask runs in the background: it keeps
    running when the browser leaves. A step whose ask is running or that has a hint is answered
    with 200 and its state; nothing new starts, since a hint is asked for once (only a failed
    ask starts again). The phase the step is in is passed to the model when
    the run has phases. 404 if the run or the step doesn't exist; 422 if the step can't be
    asked about (hints.can_hint); 503 if Swiss AI isn't configured (nothing is stored then)."""
    _, step = find_step(run_id, position)
    if not hints.can_hint(step):
        raise HTTPException(status_code=422, detail=NOT_HINTABLE_MESSAGE)
    if not swiss_ai.api_keys():
        raise HTTPException(status_code=503, detail=swiss_ai.NOT_CONFIGURED_MESSAGE)

    model = hints.configured_model()
    step_key = db.StepKey(run_id, position)
    with database_errors():
        found = db.get_phases(run_id, PHASES_STALE_AFTER)
        started_at = db.start_hint(step_key, model, HINT_STALE_AFTER)
        stored = db.get_hint(step_key, HINT_STALE_AFTER)
    if started_at is not None:
        phase = hints.phase_of(position, found["phases"] if found is not None else None)
        background_tasks.add_task(
            find_and_store_hint, run_id, position, started_at, step, phase, model
        )
        response.status_code = 202
    else:
        response.status_code = 200
    return hint_body(stored)


def find_and_store_hint(
    run_id: int,
    position: int,
    started_at: datetime,
    step: dict,
    phase: dict | None,
    model: str,
) -> None:
    """Ask the model about a step (hints.find_hint) and store the hint, after POST has answered.
    The ask is the one that started at started_at: it changes the row only while it is still
    the step's current ask, so one overtaken by a newer one stores nothing. A failure is stored
    with its reason and HTTP status (the same as the Swiss AI errors of other endpoints), so GET
    shows it; an unexpected error is logged and stored as HINT_FAILED_MESSAGE."""
    step_key = db.StepKey(run_id, position)
    run_ai_job(
        "hint",
        run_id,
        work=lambda: hints.find_hint(step, phase, model),
        finish=lambda found: db.finish_hint(step_key, started_at, found),
        fail=lambda error, status: db.fail_hint(step_key, started_at, error, status),
        failed_message=HINT_FAILED_MESSAGE,
        log_message=f"Asking about the step at position {position} of run {run_id} failed",
    )
