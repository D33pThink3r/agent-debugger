import logging
import os
from collections.abc import Iterator
from contextlib import asynccontextmanager, contextmanager

import httpx
import psycopg
from fastapi import FastAPI, HTTPException, Path, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware

import db
from nebius import NebiusError, check_run, fetch_rows, fetch_run, read_run_file
from parse import get_task, get_task_title, parse_steps
from result import get_result


@asynccontextmanager
async def lifespan(app: FastAPI):
    # The cluster has no database until #18, so the app must start without one.
    if db.DATABASE_URL:
        db.create_tables()
    yield


logger = logging.getLogger(__name__)

app = FastAPI(title="Mosaic API", lifespan=lifespan)

cors_origins = os.getenv("CORS_ORIGINS", "*")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in cors_origins.split(",")],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


# The errors that mean "the database can't be reached" (RuntimeError: DATABASE_URL isn't set).
DATABASE_DOWN_ERRORS = (psycopg.OperationalError, RuntimeError)
DATABASE_DOWN_MESSAGE = "Database is not available"


@contextmanager
def database_errors() -> Iterator[None]:
    """Turn 'the database can't be reached' into a 503 for the caller."""
    try:
        yield
    except DATABASE_DOWN_ERRORS as e:
        raise HTTPException(status_code=503, detail=DATABASE_DOWN_MESSAGE) from e


@contextmanager
def hugging_face_errors() -> Iterator[None]:
    """Turn 'Hugging Face can't be reached or sent something we can't read' into a 502."""
    try:
        yield
    except httpx.HTTPError as e:
        raise HTTPException(status_code=502, detail="Hugging Face could not be reached") from e
    except NebiusError as e:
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
    """The answer for a nebius row that is already stored: 200 and its run's id."""
    response.status_code = 200
    return {"id": run_id}


@app.post("/api/runs/import/nebius/{row}", status_code=201)
def import_nebius_run(response: Response, row: int = Path(ge=0)):
    # Each nebius row is one run, so importing it again returns the stored run.
    with database_errors():
        existing_id = db.find_nebius_runs([row]).get(row)
    if existing_id is not None:
        return already_imported(response, existing_id)

    with hugging_face_errors():
        run = fetch_run(row)
        if run is None:
            raise HTTPException(status_code=404, detail="Run not found")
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


@app.post("/api/runs/import/files")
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


# The most dataset runs one page may hold. Hugging Face sends a page with the runs' full
# trajectories, about 70 KB each, and the backend reads all of it to send only a summary.
MAX_DATASET_PAGE = 50


@app.get("/api/datasets/nebius/runs")
def list_dataset_runs(
    offset: int = Query(0, ge=0),
    limit: int = Query(ge=1, le=MAX_DATASET_PAGE),
):
    # One Hugging Face request per page; the browser gets only what the import popup lists.
    with hugging_face_errors():
        rows, total = fetch_rows(offset, limit)
        for row in rows:
            check_run(row["run"])
    with database_errors():
        run_ids = db.find_nebius_runs([row["row"] for row in rows])
    return {
        "total": total,
        "runs": [
            {
                "row": row["row"],
                "instance_id": row["run"]["instance_id"],
                "task_title": get_task_title(get_task(row["run"]["trajectory"])),
                "solved": row["run"]["target"],  # nebius calls a solved run's flag "target"
                "run_id": run_ids.get(row["row"]),  # null until this row is imported
            }
            for row in rows
        ],
    }


@app.get("/api/runs")
def list_runs():
    # Only what the run library lists: GET /api/runs/{id} returns a run's full task and steps.
    with database_errors():
        runs = db.list_runs()
    # The title isn't stored, so its rule can change without importing runs again.
    for run in runs:
        run["task_title"] = get_task_title(run.pop("task"))
    return runs


@app.get("/api/runs/{run_id}")
def get_run(run_id: int = Path(ge=1, le=2147483647)):
    with database_errors():
        run = db.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    # The result isn't stored, so its rules can change without importing runs again.
    for step in run["steps"]:
        step["result"] = get_result(step["kind"], step["output"])
    return run
