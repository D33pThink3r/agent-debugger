import os
from datetime import timedelta
from pathlib import Path
from typing import TYPE_CHECKING

import psycopg
from psycopg.rows import dict_row

if TYPE_CHECKING:
    import flags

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


def find_swe_chat_runs(sessions: list[str]) -> dict[str, int]:
    """Return the ids of the runs already imported from these SWE-chat sessions, by session.
    Sessions not imported yet are left out."""
    with connect() as conn:
        runs = conn.execute(
            "SELECT swe_chat_session, id FROM runs WHERE swe_chat_session = ANY(%s)",
            (sessions,),
        ).fetchall()
    return {run["swe_chat_session"]: run["id"] for run in runs}


def save_run(
    nebius_row: int | None,
    run: dict,
    task: str,
    steps: list[dict],
    *,
    swe_chat_session: str | None = None,
    score: float | None = None,
) -> int:
    """Store a run in nebius's shape and its steps in one transaction and return the run's id.
    nebius_row is None for a run that doesn't come from the dataset, such as an uploaded file.
    swe_chat_session and score are set only for a run imported from SWE-chat. A step may have
    "is_error" (True or False, from sources that say); without it, it is stored as null."""
    with connect() as conn:
        row = conn.execute(
            """
            INSERT INTO runs (nebius_row, swe_chat_session, instance_id, task, model_name,
                              solved, exit_status, score)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                nebius_row,
                strip_nul(swe_chat_session),
                strip_nul(run["instance_id"]),
                strip_nul(task),
                strip_nul(run["model_name"]),
                run["target"],  # nebius calls a solved run's flag "target"
                strip_nul(run["exit_status"]),
                score,
            ),
        ).fetchone()

        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO steps (run_id, position, kind, text, command, output, is_error)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                [
                    (
                        row["id"],
                        step["position"],
                        step["kind"],
                        strip_nul(step["text"]),
                        strip_nul(step["command"]),
                        strip_nul(step["output"]),
                        step.get("is_error"),
                    )
                    for step in steps
                ],
            )
    return row["id"]


def list_runs() -> list[dict]:
    """Return a summary of every stored run (no model, exit status or steps), newest first,
    with its task and step count, and the columns main.get_source reads."""
    with connect() as conn:
        # LEFT JOIN keeps a run without steps; COUNT(steps.id) then gives it 0.
        return conn.execute(
            """
            SELECT runs.id, runs.instance_id, runs.task, runs.solved, runs.imported_at,
                   runs.score, runs.nebius_row, runs.swe_chat_session,
                   COUNT(steps.id) AS step_count
            FROM runs
            LEFT JOIN steps ON steps.run_id = runs.id
            GROUP BY runs.id
            ORDER BY runs.imported_at DESC, runs.id DESC
            """
        ).fetchall()


def get_run(run_id: int) -> dict | None:
    """Return a stored run with its steps in order, or None if it doesn't exist. With the
    columns main.get_source reads, and each step's is_error."""
    with connect() as conn:
        run = conn.execute(
            """
            SELECT id, instance_id, task, model_name, solved, exit_status, imported_at,
                   score, nebius_row, swe_chat_session
            FROM runs
            WHERE id = %s
            """,
            (run_id,),
        ).fetchone()
        if run is None:
            return None

        steps = conn.execute(
            """
            SELECT position, kind, text, command, output, is_error
            FROM steps
            WHERE run_id = %s
            ORDER BY position
            """,
            (run_id,),
        ).fetchall()
    return {**run, "steps": steps}


def delete_timed_out_login_sessions(idle_timeout: timedelta) -> None:
    """Delete the login sessions that have timed out. Nothing reads them again."""
    with connect() as conn:
        conn.execute(
            "DELETE FROM sessions WHERE expires_at <= now() OR last_seen <= now() - %s",
            (idle_timeout,),
        )


def create_login_session(token_hash: bytes, lifetime: timedelta) -> None:
    """Store a new login session that ends `lifetime` from now, however active it is."""
    with connect() as conn:
        conn.execute(
            """
            INSERT INTO sessions (token_hash, expires_at)
            VALUES (%s, now() + %s)
            """,
            (token_hash, lifetime),
        )


def login_session_is_live(
    token_hash: bytes, idle_timeout: timedelta, last_seen_precision: timedelta
) -> bool:
    """Whether the login session exists and hasn't timed out. Marks it as seen, at most once
    per `last_seen_precision`."""
    with connect() as conn:
        live = (
            conn.execute(
                """
                SELECT 1 FROM sessions
                WHERE token_hash = %s
                  AND expires_at > now()
                  AND last_seen > now() - %s
                """,
                (token_hash, idle_timeout),
            ).fetchone()
            is not None
        )

        if live:
            conn.execute(
                """
                UPDATE sessions SET last_seen = now()
                WHERE token_hash = %s AND last_seen < now() - %s
                """,
                (token_hash, last_seen_precision),
            )
    return live


def delete_login_session(token_hash: bytes) -> None:
    """Delete a login session. Does nothing if it doesn't exist."""
    with connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = %s", (token_hash,))


def save_flags(run_id: int, findings: "list[flags.Finding]") -> None:
    """Store the findings (flags.Finding) of a run's detectors. A finding already stored, the
    same detector on the same steps, keeps its verdict; only its summary is updated, so a
    reworded summary reaches old flags too."""
    if not findings:
        return
    with connect() as conn, conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO flags (run_id, detector, step_positions, summary)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (run_id, detector, step_positions)
            DO UPDATE SET summary = EXCLUDED.summary
            """,
            [
                (run_id, f.detector, f.step_positions, strip_nul(f.summary))
                for f in findings
            ],
        )


FLAG_COLUMNS = "id, detector, step_positions, summary, verdict"


def list_flags(run_id: int) -> list[dict]:
    """Return every flag stored for a run, in the order of their first evidence step.
    main.list_run_flags shows only those today's detectors still find."""
    with connect() as conn:
        return conn.execute(
            f"""
            SELECT {FLAG_COLUMNS}
            FROM flags
            WHERE run_id = %s
            ORDER BY step_positions[1], id
            """,
            (run_id,),
        ).fetchall()


def set_flag_verdict(flag_id: int, verdict: "flags.Verdict | None") -> dict | None:
    """Set a flag's verdict ("confirmed", "rejected", or None to clear it) and return the
    flag, or None if there is no such flag."""
    with connect() as conn:
        return conn.execute(
            f"""
            UPDATE flags SET verdict = %s, verdict_at = now()
            WHERE id = %s
            RETURNING {FLAG_COLUMNS}
            """,
            (verdict, flag_id),
        ).fetchone()
