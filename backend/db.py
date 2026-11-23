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


def clean(value: str | None) -> str | None:
    """Remove NUL characters, which PostgreSQL text can't store."""
    if value is None:
        return None
    return value.replace("\x00", "")


def save_run(run: dict, aens: list[dict]) -> int:
    """Store a run and its AENs in one transaction and return the run's id."""
    with connect() as conn:
        row = conn.execute(
            """
            INSERT INTO runs (instance_id, model_name, target, exit_status)
            VALUES (%s, %s, %s, %s)
            RETURNING id
            """,
            (
                clean(run["instance_id"]),
                clean(run["model_name"]),
                run["target"],
                clean(run["exit_status"]),
            ),
        ).fetchone()

        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO aens (run_id, position, kind, text, command, output)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        row["id"],
                        aen["position"],
                        aen["kind"],
                        clean(aen["text"]),
                        clean(aen["command"]),
                        clean(aen["output"]),
                    )
                    for aen in aens
                ],
            )
    return row["id"]


def get_run(run_id: int) -> dict | None:
    """Return a stored run with its AENs in order, or None if it doesn't exist."""
    with connect() as conn:
        run = conn.execute(
            """
            SELECT id, instance_id, model_name, target, exit_status, imported_at
            FROM runs
            WHERE id = %s
            """,
            (run_id,),
        ).fetchone()
        if run is None:
            return None

        aens = conn.execute(
            """
            SELECT position, kind, text, command, output
            FROM aens
            WHERE run_id = %s
            ORDER BY position
            """,
            (run_id,),
        ).fetchall()
    return {**run, "aens": aens}
