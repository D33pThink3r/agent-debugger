import asyncio
import logging
import os
import secrets
from collections.abc import Iterator
from contextlib import asynccontextmanager, contextmanager
from functools import lru_cache
from typing import Annotated, NamedTuple

import httpx
import psycopg
from fastapi import (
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

import db
import flags
import login_sessions
from align import compare_steps
import swe_chat
import swiss_ai
from hugging_face import FileTooLargeError, HuggingFaceAccessError, UnexpectedAnswerError
from nebius import NebiusError, check_run, fetch_rows, fetch_run, read_run_file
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


def import_run(run: dict, nebius_row: int | None = None) -> int:
    """Check a run in nebius's shape, turn it into steps and store it. Returns its new id.

    nebius_row is the dataset row it came from, or None for an uploaded file. Raises
    NebiusError if the run can't be read, and the database's errors (see database_errors).
    """
    check_run(run)
    steps = parse_steps(run["trajectory"])
    return db.save_run(nebius_row, run, get_task(run["trajectory"]), steps)


def already_imported(response: Response, run_id: int) -> dict:
    """The answer for a nebius row or SWE-chat session that is already stored as a run: 200
    and that run's id."""
    response.status_code = 200
    return {"id": run_id}


@app.post(
    "/api/runs/import/nebius/{row}", status_code=201, dependencies=[LOGIN_REQUIRED]
)
def import_nebius_run(response: Response, row: int = Path(ge=0)):
    # Each nebius row is one run, so importing it again returns the stored run.
    with database_errors():
        existing_id = db.find_nebius_runs([row]).get(row)
    if existing_id is not None:
        return already_imported(response, existing_id)

    with hugging_face_errors():
        run = fetch_run(row)
        if run is None:
            raise HTTPException(status_code=404, detail=RUN_NOT_FOUND_MESSAGE)
        with database_errors():
            try:
                run_id = import_run(run, nebius_row=row)
            # Another request imported the same row since we looked (two tabs, say).
            except psycopg.errors.UniqueViolation:
                return already_imported(response, db.find_nebius_runs([row])[row])
    return {"id": run_id}


# Limits for one upload. The largest run in the dataset's first 100 rows is about 140 KB.
MAX_UPLOAD_FILES = 20
MAX_UPLOAD_FILE_MB = 5
MAX_UPLOAD_FILE_BYTES = MAX_UPLOAD_FILE_MB * 1024 * 1024


IMPORT_FAILED_MESSAGE = "The run could not be imported"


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
                run_id = import_run(read_run_file(data))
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

    Raises like fetch_rows, and NebiusError if a run can't be read (check_run).
    """
    rows, total = fetch_rows(offset, limit)
    for row in rows:
        check_run(row["run"])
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
    """Where a stored run came from: "nebius", "swe-chat" or "file" (an uploaded run file).
    Not stored, but read from the columns that say: a run has at most one of them."""
    if run["nebius_row"] is not None:
        return "nebius"
    if run["swe_chat_session"] is not None:
        return "swe-chat"
    return "file"


def add_source(run: dict) -> None:
    """Replace the run's source columns with its source. The answer keeps its score."""
    run["source"] = get_source(run)
    del run["nebius_row"], run["swe_chat_session"]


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
    run_a, run_b = find_run(a), find_run(b)
    if run_a["instance_id"] != run_b["instance_id"]:
        raise HTTPException(status_code=422, detail=DIFFERENT_TASKS_MESSAGE)
    # Step labels aren't stored, so their rule can change without importing runs again.
    return compare_steps(run_a["steps"], run_b["steps"])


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
    Reading needs no login, like the run itself. 404 if the run doesn't exist.
    """
    run = find_run(run_id)
    add_results(run["steps"])
    findings = flags.find_flags(run["steps"])
    with database_errors():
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
