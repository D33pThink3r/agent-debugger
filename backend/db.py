import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

DATABASE_URL = os.getenv("DATABASE_URL")
SCHEMA_FILE = Path(__file__).parent / "schema.sql"


def connect() -> psycopg.Connection:
    """Open a connection whose query results are dicts."""
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not set")
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=5)


def create_tables() -> None:
    """Create the tables if they don't exist yet."""
    with connect() as conn:
        conn.execute(SCHEMA_FILE.read_text(encoding="utf-8"))


def strip_nul(value: str | None) -> str | None:
    """Remove NUL characters, which PostgreSQL text can't store."""
    if value is None:
        return None
    return value.replace("\x00", "")


def find_nebius_runs(nebius_rows: list[int]) -> dict[int, int]:
    """Return the ids of the runs already imported from these nebius rows, by row.
    Rows not imported yet are left out."""
    with connect() as conn:
        runs = conn.execute(
            "SELECT nebius_row, id FROM runs WHERE nebius_row = ANY(%s)",
            (nebius_rows,),
        ).fetchall()
    return {run["nebius_row"]: run["id"] for run in runs}


def save_run(nebius_row: int | None, run: dict, task: str, steps: list[dict]) -> int:
    """Store a run in nebius's shape and its steps in one transaction and return the run's id.
    nebius_row is None for a run that doesn't come from the dataset, such as an uploaded file."""
    with connect() as conn:
        row = conn.execute(
            """
            INSERT INTO runs (nebius_row, instance_id, task, model_name, solved, exit_status)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                nebius_row,
                strip_nul(run["instance_id"]),
                strip_nul(task),
                strip_nul(run["model_name"]),
                run["target"],  # nebius calls a solved run's flag "target"
                strip_nul(run["exit_status"]),
            ),
        ).fetchone()

        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO steps (run_id, position, kind, text, command, output)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        row["id"],
                        step["position"],
                        step["kind"],
                        strip_nul(step["text"]),
                        strip_nul(step["command"]),
                        strip_nul(step["output"]),
                    )
                    for step in steps
                ],
            )
    return row["id"]


def list_runs() -> list[dict]:
    """Return a summary of every stored run (no model, exit status or steps), newest first, with its task and step count."""
    with connect() as conn:
        # LEFT JOIN keeps a run without steps; COUNT(steps.id) then gives it 0.
        return conn.execute(
            """
            SELECT runs.id, runs.instance_id, runs.task, runs.solved, runs.imported_at,
                   COUNT(steps.id) AS step_count
            FROM runs
            LEFT JOIN steps ON steps.run_id = runs.id
            GROUP BY runs.id
            ORDER BY runs.imported_at DESC, runs.id DESC
            """
        ).fetchall()


def get_run(run_id: int) -> dict | None:
    """Return a stored run with its steps in order, or None if it doesn't exist."""
    with connect() as conn:
        run = conn.execute(
            """
            SELECT id, instance_id, task, model_name, solved, exit_status, imported_at
            FROM runs
            WHERE id = %s
            """,
            (run_id,),
        ).fetchone()
        if run is None:
            return None

        steps = conn.execute(
            """
            SELECT position, kind, text, command, output
            FROM steps
            WHERE run_id = %s
            ORDER BY position
            """,
            (run_id,),
        ).fetchall()
    return {**run, "steps": steps}
