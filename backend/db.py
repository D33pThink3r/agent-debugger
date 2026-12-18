import os
from datetime import datetime, timedelta
from pathlib import Path
from typing import NamedTuple, TypedDict

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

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


def strip_nul_json(value):
    """A copy of JSON-like data (dicts, lists, strings) with NUL characters removed from every
    string, keys included, so a jsonb column accepts it. Other values are kept as they are."""
    if isinstance(value, str):
        return strip_nul(value)
    if isinstance(value, dict):
        return {strip_nul(key): strip_nul_json(item) for key, item in value.items()}
    if isinstance(value, list):
        return [strip_nul_json(item) for item in value]
    return value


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
    claude_code_transcript: bool = False,
    score: float | None = None,
    artifacts: dict | None = None,
) -> int:
    """Store a run in nebius's shape and its steps in one transaction and return the run's id.
    nebius_row is None for a run that doesn't come from the dataset, such as an uploaded file.
    swe_chat_session and score are set only for a run imported from SWE-chat, and
    claude_code_transcript only for an uploaded Claude Code transcript. A step may have
    "is_error" (True or False, from sources that say); without it, it is stored as null.

    artifacts is the run's final patch and evaluation log (nebius.get_artifacts), for a run
    from nebius or a run file; outcome_fetched_at is then set to now. Without it, as for
    SWE-chat, all five artifact columns stay null."""
    with connect() as conn:
        row = conn.execute(
            """
            INSERT INTO runs (nebius_row, swe_chat_session, claude_code_transcript, instance_id,
                              task, model_name, solved, exit_status, score,
                              generated_patch, eval_logs, generated_patch_truncated,
                              eval_logs_truncated, outcome_fetched_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    CASE WHEN %s THEN now() END)
            RETURNING id
            """,
            (
                nebius_row,
                strip_nul(swe_chat_session),
                claude_code_transcript,
                strip_nul(run["instance_id"]),
                strip_nul(task),
                strip_nul(run["model_name"]),
                run["target"],  # nebius calls a solved run's flag "target"
                strip_nul(run["exit_status"]),
                score,
                *artifact_values(artifacts),
                artifacts is not None,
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


def artifact_values(artifacts: dict | None) -> tuple:
    """The four stored artifact columns, in the order save_run and save_artifacts write them:
    generated_patch, eval_logs, generated_patch_truncated, eval_logs_truncated."""
    if artifacts is None:
        return (None, None, None, None)
    return (
        strip_nul(artifacts["generated_patch"]),
        strip_nul(artifacts["eval_logs"]),
        artifacts["generated_patch_truncated"],
        artifacts["eval_logs_truncated"],
    )


def list_runs() -> list[dict]:
    """Return a summary of every stored run (no model, exit status or steps), newest first,
    with its task and step count, and the columns main.get_source reads."""
    with connect() as conn:
        # LEFT JOIN keeps a run without steps; COUNT(steps.id) then gives it 0.
        return conn.execute(
            """
            SELECT runs.id, runs.instance_id, runs.task, runs.solved, runs.imported_at,
                   runs.score, runs.nebius_row, runs.swe_chat_session,
                   runs.claude_code_transcript,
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
                   score, nebius_row, swe_chat_session, claude_code_transcript
            FROM runs
            WHERE id = %s
            """,
            (run_id,),
        ).fetchone()
        if run is None:
            return None
        steps = select_steps(conn, run_id)
    return {**run, "steps": steps}


def get_instance_id(run_id: int) -> str | None:
    """Return a run's task (instance_id), or None if the run doesn't exist. Without its steps,
    for a check that only needs to know which task a run is of."""
    with connect() as conn:
        row = conn.execute(
            "SELECT instance_id FROM runs WHERE id = %s", (run_id,)
        ).fetchone()
    return None if row is None else row["instance_id"]


def get_steps(run_id: int) -> list[dict]:
    """Return a stored run's steps in order, as get_run returns them: none if the run
    doesn't exist."""
    with connect() as conn:
        return select_steps(conn, run_id)


def select_steps(conn: psycopg.Connection, run_id: int) -> list[dict]:
    """A run's steps in order, each with its is_error."""
    return conn.execute(
        """
        SELECT position, kind, text, command, output, is_error
        FROM steps
        WHERE run_id = %s
        ORDER BY position
        """,
        (run_id,),
    ).fetchall()


def get_artifact_columns(run_id: int) -> dict | None:
    """Return what a run's outcome is made of, or None if the run doesn't exist: the columns
    main.get_source reads, its task's names (instance_id, model_name), solved, score and
    exit_status, and the five artifact columns. Without its steps."""
    with connect() as conn:
        return conn.execute(
            """
            SELECT id, nebius_row, swe_chat_session, claude_code_transcript, instance_id,
                   model_name, solved, score,
                   exit_status, generated_patch, eval_logs, generated_patch_truncated,
                   eval_logs_truncated, outcome_fetched_at, task
            FROM runs
            WHERE id = %s
            """,
            (run_id,),
        ).fetchone()


def save_artifacts(run_id: int, artifacts: dict) -> None:
    """Replace a stored run's artifacts (nebius.get_artifacts) in one UPDATE, and set
    outcome_fetched_at to now. Nothing else of the run changes: its id, steps and flags."""
    with connect() as conn:
        conn.execute(
            """
            UPDATE runs
            SET generated_patch = %s, eval_logs = %s, generated_patch_truncated = %s,
                eval_logs_truncated = %s, outcome_fetched_at = now()
            WHERE id = %s
            """,
            (*artifact_values(artifacts), run_id),
        )


TASK_COLUMNS = "instance_id, found, reference_patch, test_patch, fail_to_pass, pass_to_pass"


def get_task(instance_id: str) -> dict | None:
    """Return a task's stored reference fix (reference.get_reference), or None if it was
    never fetched. fail_to_pass and pass_to_pass come back as lists, or null (pass_to_pass
    when Hugging Face cut it short)."""
    with connect() as conn:
        return conn.execute(
            f"SELECT {TASK_COLUMNS} FROM tasks WHERE instance_id = %s",
            (strip_nul(instance_id),),
        ).fetchone()


def save_task(task: dict) -> None:
    """Store a task's reference fix as reference.get_reference fetched it ({"instance_id",
    "found", "reference_patch", "test_patch", "fail_to_pass", "pass_to_pass"}). A task
    already stored, by another request at the same time, is left as it is."""
    with connect() as conn:
        conn.execute(
            f"""
            INSERT INTO tasks ({TASK_COLUMNS})
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (instance_id) DO NOTHING
            """,
            (
                strip_nul(task["instance_id"]),
                task["found"],
                strip_nul(task["reference_patch"]),
                strip_nul(task["test_patch"]),
                json_list(task["fail_to_pass"]),
                json_list(task["pass_to_pass"]),
            ),
        )


def json_list(ids: list[str] | None) -> Jsonb | None:
    """A list of test ids for a JSONB column, without NUL characters, or None."""
    if ids is None:
        return None
    return Jsonb([strip_nul(test_id) for test_id in ids])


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


# The phases, analyses and step_hints tables are job tables: a row per run (per step, for the
# hints) that says how the latest job went, running, done or failed. Their rows start, finish,
# fail and get the same way, so the helpers below build that SQL for each table. The table and
# column names are sql identifiers, never formatted into the text.


class StepKey(NamedTuple):
    """A step of a run, as the step_hints table keys it: the run's id and the step's position,
    counted from 0. It is a tuple, so it also works as a dict key."""

    run_id: int
    position: int


def _step_key(step: StepKey) -> dict[str, object]:
    """The key columns of a step's row in step_hints."""
    return {"run_id": step.run_id, "position": step.position}


def _key_condition(key: dict[str, object]) -> sql.Composed:
    """The WHERE condition that matches one row by its key columns, as `run_id = %s`, or
    `run_id = %s AND position = %s`. The values are passed in the key's order."""
    return sql.SQL(" AND ").join(
        sql.SQL("{} = %s").format(sql.Identifier(column)) for column in key
    )


def _start_job(
    conn: psycopg.Connection,
    table: str,
    key: dict[str, object],
    model: str,
    stale_after: timedelta,
    reset: dict[str, object],
    restart_statuses: tuple[str, ...],
) -> datetime | None:
    """Start a job for a row, as running with this model: the row is inserted, or updated when
    one exists. The row is updated only when its status is one of restart_statuses (the
    finished or failed ones that may be asked again) or it is running and started more than
    stale_after ago, so the backend stopped in the middle of it. A start clears the error and
    the finish time, and sets the reset columns to their values, such as the answer state back
    to reading. Returns the new job's started_at, or None when the row is still running. One
    statement, so two requests at the same time start one job."""
    values = [*key.values(), "running", model, *reset.values()]
    query = sql.SQL(
        "INSERT INTO {table} ({columns}) VALUES ({placeholders}) "
        "ON CONFLICT ({key}) DO UPDATE SET {updates} "
        "WHERE {table}.status IN ({restart}) "
        "OR ({table}.status = 'running' AND {table}.started_at < now() - %s) "
        "RETURNING started_at"
    ).format(
        table=sql.Identifier(table),
        columns=sql.SQL(", ").join(
            sql.Identifier(column) for column in [*key, "status", "model", *reset]
        ),
        placeholders=sql.SQL(", ").join(sql.Placeholder() for _ in values),
        key=sql.SQL(", ").join(sql.Identifier(column) for column in key),
        updates=sql.SQL(", ").join(
            [
                sql.SQL("status = 'running'"),
                sql.SQL("model = EXCLUDED.model"),
                sql.SQL("error = NULL"),
                sql.SQL("error_status = NULL"),
                sql.SQL("started_at = now()"),
                sql.SQL("finished_at = NULL"),
                *(
                    sql.SQL("{column} = EXCLUDED.{column}").format(column=sql.Identifier(column))
                    for column in reset
                ),
            ]
        ),
        restart=sql.SQL(", ").join(sql.Literal(status) for status in restart_statuses),
    )
    row = conn.execute(query, (*values, stale_after)).fetchone()
    return row["started_at"] if row is not None else None


def _set_progress(
    conn: psycopg.Connection,
    table: str,
    key: dict[str, object],
    started_at: datetime,
    answer_state: str,
    progress: int,
) -> None:
    """Record a running job's answer state and progress. Does nothing once the job is done or
    failed, or if a newer job has started since (started_at is the job's own)."""
    conn.execute(
        sql.SQL(
            "UPDATE {table} SET answer_state = %s, progress = %s "
            "WHERE {condition} AND status = 'running' AND started_at = %s"
        ).format(table=sql.Identifier(table), condition=_key_condition(key)),
        (answer_state, progress, *key.values(), started_at),
    )


def _finish_job(
    conn: psycopg.Connection,
    table: str,
    key: dict[str, object],
    started_at: datetime,
    column: str,
    value: object,
) -> int:
    """Store a job's checked result in its column and mark the row done, if the job that
    started at started_at is still the row's running one. Returns how many rows changed, 0 or
    1. The caller does anything else in the same transaction, on the same connection."""
    return conn.execute(
        sql.SQL(
            "UPDATE {table} SET status = 'done', {column} = %s, finished_at = now() "
            "WHERE {condition} AND status = 'running' AND started_at = %s"
        ).format(
            table=sql.Identifier(table),
            column=sql.Identifier(column),
            condition=_key_condition(key),
        ),
        (Jsonb(strip_nul_json(value)), *key.values(), started_at),
    ).rowcount


def _fail_job(
    conn: psycopg.Connection,
    table: str,
    key: dict[str, object],
    started_at: datetime,
    error: str,
    error_status: int,
) -> None:
    """Mark a running job as failed, with the plain-language reason and the HTTP status for it.
    The result found before is kept. Does nothing if the job is no longer running or a newer
    job has started since."""
    conn.execute(
        sql.SQL(
            "UPDATE {table} SET status = 'failed', error = %s, error_status = %s, "
            "finished_at = now() "
            "WHERE {condition} AND status = 'running' AND started_at = %s"
        ).format(table=sql.Identifier(table), condition=_key_condition(key)),
        (strip_nul(error), error_status, *key.values(), started_at),
    )


def _get_job(
    conn: psycopg.Connection,
    table: str,
    key: dict[str, object],
    columns: list[str],
    stale_after: timedelta,
) -> dict | None:
    """The columns of a row, or None if there is no row. stale is true when the row says
    running but it started more than stale_after ago, so the job was cut off."""
    return conn.execute(
        sql.SQL(
            "SELECT {columns}, status = 'running' AND started_at < now() - %s AS stale "
            "FROM {table} WHERE {condition}"
        ).format(
            columns=sql.SQL(", ").join(sql.Identifier(column) for column in columns),
            table=sql.Identifier(table),
            condition=_key_condition(key),
        ),
        (stale_after, *key.values()),
    ).fetchone()


class PhaseSearch(TypedDict):
    """A run's row in the phases table, as get_phases returns it. status is running, done or
    failed. answer_state is reading or writing while running, else None, and progress is the
    highest first_step the answer has reached. phases are the last ones found (None before
    the first search finishes), error and error_status are set when failed, and stale is true
    when the row says running but the search started long ago, so it was cut off."""

    status: str
    answer_state: str | None
    progress: int
    phases: list[dict] | None
    model: str
    error: str | None
    error_status: int | None
    started_at: datetime
    finished_at: datetime | None
    stale: bool


def start_phases(run_id: int, model: str, stale_after: timedelta) -> datetime | None:
    """Start a phase search for a run, with this model, in the reading state at 0. Returns
    the new search's started_at, or None if a phase search is already running for the run.
    One statement, so two requests at the same time start one search. A running row older
    than stale_after counts as stopped (the backend restarted in the middle of the search),
    so it is started again. The phases found before stay until the new search finishes."""
    with connect() as conn:
        return _start_job(
            conn,
            "phases",
            {"run_id": run_id},
            model,
            stale_after,
            reset={"answer_state": "reading", "progress": 0},
            restart_statuses=("done", "failed"),
        )


def set_phases_progress(
    run_id: int, started_at: datetime, answer_state: str, progress: int
) -> None:
    """Record the answer state of a run's phase search (reading or writing) and how far its
    answer has reached: the highest first_step so far. Both are set exactly, so a retry can
    start again from 0. Does nothing once the search is done or failed, or if a newer search
    has started since (started_at is the search's own)."""
    with connect() as conn:
        _set_progress(conn, "phases", {"run_id": run_id}, started_at, answer_state, progress)


def finish_phases(run_id: int, started_at: datetime, phases: list[dict]) -> None:
    """Store a run's checked phases (phases.find_phases) and mark them done, in place of the
    phases found before. The run's AI flags (flags.AI_PHASES) go with the phases they came
    from, and their verdicts with them: the next flags read writes the new ones. The run's
    step hints (#65) go too, since they were made from the phases before. All of it changes
    in one transaction. Does nothing if the phase search is no longer running (it failed,
    or a newer search started since)."""
    with connect() as conn:
        updated = _finish_job(conn, "phases", {"run_id": run_id}, started_at, "phases", phases)
        if updated == 1:
            conn.execute(
                "DELETE FROM flags WHERE run_id = %s AND detector = %s",
                (run_id, flags.AI_PHASES),
            )
            conn.execute("DELETE FROM step_hints WHERE run_id = %s", (run_id,))


def fail_phases(run_id: int, started_at: datetime, error: str, error_status: int) -> None:
    """Mark a run's phase search as failed, with the plain-language reason and the HTTP status
    for it. The phases found before are kept. Does nothing if the search is no longer running
    or a newer search started since."""
    with connect() as conn:
        _fail_job(conn, "phases", {"run_id": run_id}, started_at, error, error_status)


def get_phases(run_id: int, stale_after: timedelta) -> PhaseSearch | None:
    """Return a run's row in the phases table, or None if no phase search was ever started for
    it. The columns are those of the table, without run_id, and stale: true when the row says
    running but it started more than stale_after ago, so the search was cut off."""
    with connect() as conn:
        return _get_job(
            conn,
            "phases",
            {"run_id": run_id},
            [
                "status",
                "answer_state",
                "progress",
                "phases",
                "model",
                "error",
                "error_status",
                "started_at",
                "finished_at",
            ],
            stale_after,
        )


class StoredAnalysis(TypedDict):
    """A run's row in the analyses table, as get_analysis returns it. status is running, done or
    failed. answer_state is reading or writing while running, else None, and progress is how
    many claims the answer has written so far. analysis is the last one found (None before the
    first analysis finishes), error and error_status are set when failed, and stale is true
    when the row says running but the analysis started long ago, so it was cut off."""

    status: str
    answer_state: str | None
    progress: int
    analysis: dict | None
    model: str
    error: str | None
    error_status: int | None
    started_at: datetime
    finished_at: datetime | None
    stale: bool


def start_analysis(run_id: int, model: str, stale_after: timedelta) -> datetime | None:
    """Start an analysis of a run, with this model, in the reading state at 0. Returns the new
    analysis's started_at, or None if an analysis is already running for the run. One
    statement, so two requests at the same time start one analysis. A running row older than
    stale_after counts as stopped (the backend restarted in the middle of the analysis), so it
    is started again. The analysis found before stays until the new one finishes."""
    with connect() as conn:
        return _start_job(
            conn,
            "analyses",
            {"run_id": run_id},
            model,
            stale_after,
            reset={"answer_state": "reading", "progress": 0},
            restart_statuses=("done", "failed"),
        )


def set_analysis_progress(
    run_id: int, started_at: datetime, answer_state: str, progress: int
) -> None:
    """Record the answer state of a run's analysis (reading or writing) and how far its answer
    has reached: the number of claims written so far. Both are set exactly, so a retry can start
    again from 0. Does nothing once the analysis is done or failed, or if a newer analysis has
    started since (started_at is the analysis's own)."""
    with connect() as conn:
        _set_progress(conn, "analyses", {"run_id": run_id}, started_at, answer_state, progress)


def finish_analysis(run_id: int, started_at: datetime, analysis: dict) -> None:
    """Store a run's checked analysis (analysis.find_analysis) and mark it done, in place of the
    analysis found before. Does nothing if the analysis is no longer running (it failed, or a
    newer analysis started since)."""
    with connect() as conn:
        _finish_job(conn, "analyses", {"run_id": run_id}, started_at, "analysis", analysis)


def fail_analysis(run_id: int, started_at: datetime, error: str, error_status: int) -> None:
    """Mark a run's analysis as failed, with the plain-language reason and the HTTP status for
    it. The analysis found before is kept. Does nothing if the analysis is no longer running or
    a newer analysis started since."""
    with connect() as conn:
        _fail_job(conn, "analyses", {"run_id": run_id}, started_at, error, error_status)


def get_analysis(run_id: int, stale_after: timedelta) -> StoredAnalysis | None:
    """Return a run's row in the analyses table, or None if no analysis was ever started for it.
    The columns are those of the table, without run_id, and stale: true when the row says
    running but it started more than stale_after ago, so the analysis was cut off."""
    with connect() as conn:
        return _get_job(
            conn,
            "analyses",
            {"run_id": run_id},
            [
                "status",
                "answer_state",
                "progress",
                "analysis",
                "model",
                "error",
                "error_status",
                "started_at",
                "finished_at",
            ],
            stale_after,
        )


class StoredHint(TypedDict):
    """A step's row in the step_hints table, as get_hint returns it. status is running, done or
    failed. hint is set only when done (a running or failed ask has none), error and
    error_status are set when failed, and stale is true when the row says running but the ask
    started long ago, so it was cut off."""

    status: str
    hint: dict | None
    model: str
    error: str | None
    error_status: int | None
    started_at: datetime
    finished_at: datetime | None
    stale: bool


def start_hint(step: StepKey, model: str, stale_after: timedelta) -> datetime | None:
    """Start asking about a step, with this model. Returns the new ask's started_at, or None if
    the step already has an ask running or a hint: a hint is asked for once (#65, Where to look
    decision 5: no "Ask again"), and only a failed ask starts again. One statement, so two
    requests at the same time start one ask. A running row older than stale_after counts as
    stopped (the backend restarted in the middle of the ask), so it is started again."""
    with connect() as conn:
        return _start_job(
            conn,
            "step_hints",
            _step_key(step),
            model,
            stale_after,
            reset={"hint": None},
            restart_statuses=("failed",),
        )


def finish_hint(step: StepKey, started_at: datetime, hint: dict) -> None:
    """Store a step's checked hint (hints.find_hint) and mark it done. Does nothing if the ask
    is no longer running (it failed, or a newer ask started since)."""
    with connect() as conn:
        _finish_job(conn, "step_hints", _step_key(step), started_at, "hint", hint)


def fail_hint(step: StepKey, started_at: datetime, error: str, error_status: int) -> None:
    """Mark a step's ask as failed, with the plain-language reason and the HTTP status for it.
    Does nothing if the ask is no longer running or a newer ask started since."""
    with connect() as conn:
        _fail_job(conn, "step_hints", _step_key(step), started_at, error, error_status)


def get_hint(step: StepKey, stale_after: timedelta) -> StoredHint | None:
    """Return a step's row in the step_hints table, or None if no ask was ever started for it.
    The columns are those of the table, without run_id and position, and stale: true when the
    row says running but it started more than stale_after ago, so the ask was cut off."""
    with connect() as conn:
        return _get_job(
            conn,
            "step_hints",
            _step_key(step),
            ["status", "hint", "model", "error", "error_status", "started_at", "finished_at"],
            stale_after,
        )


def step_exists(run_id: int, position: int) -> bool | None:
    """Whether a run has a step at this position (counted from 0): None if the run doesn't
    exist, False if it does but has no step there. One query, a LEFT JOIN from the runs to the
    steps, so the run's steps are not loaded."""
    with connect() as conn:
        row = conn.execute(
            """
            SELECT steps.position IS NOT NULL AS has_step
            FROM runs
            LEFT JOIN steps ON steps.run_id = runs.id AND steps.position = %s
            WHERE runs.id = %s
            """,
            (position, run_id),
        ).fetchone()
    return row["has_step"] if row is not None else None
