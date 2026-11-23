import os
import random
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Path
from fastapi.middleware.cors import CORSMiddleware

import db
from nebius import fetch_run


@asynccontextmanager
async def lifespan(app: FastAPI):
    # The cluster has no database until #18, so the app must start without one.
    if db.DATABASE_URL:
        db.create_tables()
    yield


app = FastAPI(title="Dragon API", lifespan=lifespan)

cors_origins = os.getenv("CORS_ORIGINS", "*")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in cors_origins.split(",")],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/dragons")
def get_dragons():
    return {"n": random.randint(2, 20)}


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.get("/api/nebius/{row}")
def get_nebius_run(row: int = Path(ge=0)):
    try:
        run = fetch_run(row)
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not load the run from Hugging Face")
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return {
        "instance_id": run["instance_id"],
        "model_name": run["model_name"],
        "target": run["target"],
        "entry_count": len(run["trajectory"]),
    }
