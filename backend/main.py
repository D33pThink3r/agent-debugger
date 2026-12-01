import os
from collections.abc import Iterator
from contextlib import asynccontextmanager, contextmanager

import httpx
import psycopg
from fastapi import FastAPI, HTTPException, Path, Response
from fastapi.middleware.cors import CORSMiddleware

import db
from nebius import NebiusError, fetch_run
from parse import get_task, get_task_title, parse_steps
from result import get_result


@asynccontextmanager
async def lifespan(app: FastAPI):
    # The cluster has no database until #18, so the app must start without one.
    if db.DATABASE_URL:
        db.create_tables()
    yield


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


@contextmanager
def database_errors() -> Iterator[None]:
    """Turn 'the database can't be reached' into a 503 for the caller."""
    try:
        yield
    except (psycopg.OperationalError, RuntimeError) as e:
        raise HTTPException(status_code=503, detail="Database is not available") from e


@app.post("/api/runs/import/nebius/{row}", status_code=201)
def import_nebius_run(response: Response, row: int = Path(ge=0)):
    # Each nebius row is one run, so importing it again returns the stored run.
    with database_errors():
        existing_id = db.find_nebius_run(row)
    if existing_id is not None:
        response.status_code = 200
        return {"id": existing_id}

    try:
        run = fetch_run(row)
    except httpx.HTTPError as e:
        raise HTTPException(status_code=502, detail="Could not load the run from Hugging Face") from e
    except NebiusError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")

    steps = parse_steps(run["trajectory"])
    with database_errors():
        run_id = db.save_run(row, run, get_task(run["trajectory"]), steps)
    return {"id": run_id}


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
