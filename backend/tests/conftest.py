"""What the backend tests share: the test client, a run, steps and pairs as the code
passes them, and a stored run with its outcome columns (stored_run) in a fake runs table
(database), with a fake tasks table of reference fixes. Also fixtures that run before
every test, in every file: one logs the test in (require_login), one clears the pages of
dataset runs (get_dataset_page) and of SWE-chat sessions (get_swe_chat_page) that the
backend keeps, one unsets HF_TOKEN, one unsets the Swiss AI keys and model, and one makes
httpx.get fail unless the test fakes it. And a helper (stream_over) that sends httpx.stream
requests to a fake network.

pytest loads this file first. The tests import from it, as `from conftest import ...`.
"""

from collections.abc import Callable
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

import db
import flags
import main

# Without "with", TestClient doesn't run the app's lifespan, so no database is needed.
client = TestClient(main.app)

# The task of nebius_run. It is one line, so it is also the run's task title.
TASK = "Fix the bug"

# The final patch and evaluation log of stored_run, and when its outcome was fetched.
PATCH = "diff --git a/src/widget.py b/src/widget.py\n-old\n+new\n"
EVAL_LOG = "Will execute following command for apply_patch:\n...\nPASSED test_widget\n"
FETCHED_AT = datetime(2026, 12, 6, 10, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def logged_in():
    """Run every test logged in, so the endpoints that change data let it through. A test
    of being logged out removes this with `main.app.dependency_overrides.clear()`."""
    main.app.dependency_overrides[main.require_login] = lambda: None
    yield
    main.app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def clear_page_caches():
    """Start every test with no page of dataset runs or SWE-chat sessions cached, so no
    test gets another's pages."""
    main.get_dataset_page.cache_clear()
    main.get_swe_chat_page.cache_clear()


@pytest.fixture(autouse=True)
def no_hugging_face_token(monkeypatch: pytest.MonkeyPatch):
    """Start every test without HF_TOKEN, even where the container has the real one, so no
    test can send it anywhere. Tests that need a token set a fake one."""
    monkeypatch.delenv("HF_TOKEN", raising=False)


@pytest.fixture(autouse=True)
def no_network(monkeypatch: pytest.MonkeyPatch):
    """Start every test with httpx.get patched to fail, so no test's /rows or /filter request
    reaches the real Hugging Face, even when it reads an outcome, which looks for the task's
    reference fix. Only httpx.get: httpx.stream (file downloads) is not patched. A test that
    needs answers fakes httpx.get itself."""

    def unreachable(url: str, **kwargs):
        raise httpx.ConnectError("No network in the tests", request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", unreachable)


@pytest.fixture(autouse=True)
def no_swiss_ai_keys(monkeypatch: pytest.MonkeyPatch):
    """Start every test without Swiss AI keys or model, even where the container has the
    real ones, so no test can send a key anywhere. Tests that need keys set fake ones."""
    monkeypatch.delenv("SWISSAI_API_KEYS", raising=False)
    monkeypatch.delenv("SWISSAI_MODEL", raising=False)


def errors_in_a_row(found_steps: list[dict]) -> list[flags.Finding]:
    """A stand-in rule for the tests: the removed error streak detector (#62), three or more
    failed steps in a row. Tests about rule flags next to AI flags, verdicts and the summary
    need some rule's flag, and this one needs only failing commands."""
    findings: list[flags.Finding] = []
    streak: list[int] = []
    for step in [*found_steps, {"position": -1, "result": "success"}]:
        if step["result"] == "error":
            streak.append(step["position"])
            continue
        if len(streak) >= 3:
            findings.append(
                flags.Finding(
                    flags.ERROR_STREAK,
                    list(streak),
                    f"{flags.describe_steps(streak)} failed one after another "
                    f"({len(streak)} errors in a row)",
                )
            )
        streak = []
    return findings


@pytest.fixture
def streak_rule(monkeypatch: pytest.MonkeyPatch):
    """Run the stand-in error streak rule with the real detectors."""
    monkeypatch.setattr(flags, "DETECTORS", [errors_in_a_row, *flags.DETECTORS])


def stream_over(
    monkeypatch: pytest.MonkeyPatch, network: Callable[[httpx.Request], httpx.Response]
) -> None:
    """Send every httpx.stream request to `network` instead of the internet. httpx still
    does its own work, such as following redirects."""

    @contextmanager
    def stream_over_fake_network(method: str, url: str, **kwargs):
        with httpx.Client(transport=httpx.MockTransport(network)) as fake_client:
            with fake_client.stream(method, url, **kwargs) as response:
                yield response

    monkeypatch.setattr(httpx, "stream", stream_over_fake_network)


def nebius_run(instance_id: str) -> dict:
    """A run in nebius's shape with the fewest fields check_run accepts."""
    return {
        "instance_id": instance_id,
        "model_name": "test-model",
        "target": True,
        "exit_status": "submitted",
        "trajectory": [
            {"role": "system", "text": None},
            {"role": "user", "text": TASK},
        ],
    }


def steps(*commands: str | None) -> list[dict]:
    """A run's steps with these commands, as db.get_run returns them (other fields left out)."""
    return [{"position": i, "command": c} for i, c in enumerate(commands)]


def pair(
    a: int | None, b: int | None, label_a: str | None, label_b: str | None, match: str
) -> dict:
    """One pair of GET /api/runs/compare (make_pair in align.py)."""
    return {"a": a, "b": b, "label_a": label_a, "label_b": label_b, "match": match}


def stored_run(run_id: int, source: str = "nebius", **columns) -> dict:
    """A run as db.get_artifact_columns returns it: by default a dataset run of row run_id with
    both artifacts fetched whole."""
    return {
        "id": run_id,
        "nebius_row": run_id if source == "nebius" else None,
        "swe_chat_session": "s-1" if source == "swe-chat" else None,
        "claude_code_session": f"task-{run_id}" if source == "claude-code" else None,
        "instance_id": f"task-{run_id}",
        "model_name": "test-model",
        "solved": False,
        "score": 72.0 if source == "swe-chat" else None,
        "exit_status": "submitted (exit_context)",
        "generated_patch": None if source == "swe-chat" else PATCH,
        "eval_logs": None if source == "swe-chat" else EVAL_LOG,
        "generated_patch_truncated": None if source == "swe-chat" else False,
        "eval_logs_truncated": None if source == "swe-chat" else False,
        "outcome_fetched_at": None if source == "swe-chat" else FETCHED_AT,
        **columns,
    }


# Stored before A1: the outcome columns that ALTER TABLE added are all null.
NOT_FETCHED = {
    "generated_patch": None,
    "eval_logs": None,
    "generated_patch_truncated": None,
    "eval_logs_truncated": None,
    "outcome_fetched_at": None,
}


def _is_running(row: dict | None, started_at: datetime) -> bool:
    """As the SQL's WHERE: the row is still running and was started by this phase search or
    analysis (the same started_at)."""
    return row is not None and row["status"] == "running" and row["started_at"] == started_at


@pytest.fixture
def database(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Stand in for the runs table: `runs` by id, as db.get_artifact_columns returns them.
    save_run stores a run with its artifacts; `updates` lists each save_artifacts call.
    For the steps table: `steps` by run id, as db.get_steps returns them (none by default).
    For the tasks table: `tasks` by instance_id, as db.get_task returns them. And for the
    flags table: `flags` by run id, as db.list_flags returns them; save_flags adds the
    findings not stored yet, with no verdict, and a test sets a verdict on a stored one.
    For the phases table: `phases` by run id, as db.get_phases returns them (with stale).
    start_phases, set_phases_progress, finish_phases and fail_phases change the rows the way
    the SQL does: a phase search can't start while a row is running and fresh, a restart
    keeps the phases found before, and the updates change a row only for the phase search
    that started it (the same started_at).
    For the analyses table: `analyses` by run id, as db.get_analysis returns it (with stale),
    changed the same way as the phases table by the analysis functions.
    For the step_hints table: `hints` by (run id, position), as db.get_hint returns them (with
    stale). start_hint, finish_hint and fail_hint change the rows the way the SQL does: an ask
    can't start while a row is running and fresh, a new ask clears the hint, and the updates
    change a row only for the ask that started it (the same started_at). finish_phases deletes
    the run's hints, as the SQL does.
    get_run is db.get_run: a stored run with its task and steps. step_exists is db.step_exists:
    None for a run that isn't stored, else whether the run has a step at the position. The hint
    functions take a db.StepKey, a (run id, position) tuple, so their keys are those tuples."""
    fake: dict = {
        "runs": {},
        "updates": [],
        "tasks": {},
        "steps": {},
        "flags": {},
        "phases": {},
        "analyses": {},
        "hints": {},
    }

    def fake_find_nebius_runs(rows: list[int]) -> dict[int, int]:
        return {
            r["nebius_row"]: r["id"]
            for r in fake["runs"].values()
            if r["nebius_row"] in rows
        }

    def fake_save_run(nebius_row, run, task, steps, *, swe_chat_session=None, score=None,
                      artifacts=None):
        run_id = 100 + len(fake["runs"])
        columns = (
            NOT_FETCHED if artifacts is None else {**artifacts, "outcome_fetched_at": FETCHED_AT}
        )
        fake["runs"][run_id] = stored_run(
            run_id,
            nebius_row=nebius_row,
            instance_id=run["instance_id"],
            model_name=run["model_name"],
            **columns,
        )
        fake["steps"][run_id] = [{"is_error": None, **step} for step in steps]
        return run_id

    def fake_save_artifacts(run_id: int, artifacts: dict) -> None:
        fake["updates"].append((run_id, artifacts))
        fake["runs"][run_id].update(artifacts, outcome_fetched_at=FETCHED_AT)

    monkeypatch.setattr(db, "find_nebius_runs", fake_find_nebius_runs)
    monkeypatch.setattr(db, "save_run", fake_save_run)
    monkeypatch.setattr(db, "save_artifacts", fake_save_artifacts)
    def fake_save_task(task: dict) -> None:
        # ON CONFLICT DO NOTHING: a task already stored stays as it is.
        fake["tasks"].setdefault(task["instance_id"], dict(task))

    monkeypatch.setattr(db, "get_artifact_columns", lambda run_id: fake["runs"].get(run_id))
    # Fresh rows on every call, as the database gives them: the endpoints change the steps.
    monkeypatch.setattr(
        db, "get_steps", lambda run_id: [dict(s) for s in fake["steps"].get(run_id, [])]
    )
    monkeypatch.setattr(db, "get_task", lambda instance_id: fake["tasks"].get(instance_id))
    monkeypatch.setattr(db, "save_task", fake_save_task)

    def fake_save_flags(run_id: int, findings: list) -> None:
        stored = fake["flags"].setdefault(run_id, [])
        for finding in findings:
            same = [
                f for f in stored
                if (f["detector"], f["step_positions"])
                == (finding.detector, list(finding.step_positions))
            ]
            if same:
                same[0]["summary"] = finding.summary
                continue
            stored.append(
                {
                    "id": 1 + sum(len(flags) for flags in fake["flags"].values()),
                    "detector": finding.detector,
                    "step_positions": list(finding.step_positions),
                    "summary": finding.summary,
                    "verdict": None,
                }
            )

    def fake_list_flags(run_id: int) -> list[dict]:
        stored = fake["flags"].get(run_id, [])
        return [dict(f) for f in sorted(stored, key=lambda f: (f["step_positions"][0], f["id"]))]

    monkeypatch.setattr(db, "save_flags", fake_save_flags)
    monkeypatch.setattr(db, "list_flags", fake_list_flags)

    def fake_get_run(run_id: int) -> dict | None:
        if run_id not in fake["runs"]:
            return None
        steps = [dict(s) for s in fake["steps"].get(run_id, [])]
        return {**fake["runs"][run_id], "task": TASK, "steps": steps}

    def fake_start_phases(run_id: int, model: str, stale_after: timedelta) -> datetime | None:
        # As the SQL: started unless a row is running and started within stale_after. The
        # phases found before stay until a search finishes.
        now = datetime.now(timezone.utc)
        row = fake["phases"].get(run_id)
        running = row is not None and row["status"] == "running"
        if running and row["started_at"] >= now - stale_after:
            return None
        fake["phases"][run_id] = {
            "status": "running",
            "answer_state": "reading",
            "progress": 0,
            "phases": row["phases"] if row is not None else None,
            "model": model,
            "error": None,
            "error_status": None,
            "started_at": now,
            "finished_at": None,
        }
        return now

    def fake_set_phases_progress(
        run_id: int, started_at: datetime, answer_state: str, progress: int
    ) -> None:
        row = fake["phases"].get(run_id)
        if _is_running(row, started_at):
            row.update(answer_state=answer_state, progress=progress)

    def fake_finish_phases(run_id: int, started_at: datetime, phases: list[dict]) -> None:
        row = fake["phases"].get(run_id)
        if _is_running(row, started_at):
            row.update(
                status="done", phases=phases, finished_at=datetime.now(timezone.utc)
            )
            # As the SQL: the run's AI flags, and their verdicts, go with the phases.
            fake["flags"][run_id] = [
                f for f in fake["flags"].get(run_id, []) if f["detector"] != flags.AI_PHASES
            ]
            # As the SQL: the run's step hints were made from the phases before.
            for key in [key for key in fake["hints"] if key[0] == run_id]:
                del fake["hints"][key]

    def fake_fail_phases(run_id: int, started_at: datetime, error: str, error_status: int) -> None:
        row = fake["phases"].get(run_id)
        if _is_running(row, started_at):
            row.update(
                status="failed",
                error=error,
                error_status=error_status,
                finished_at=datetime.now(timezone.utc),
            )

    def fake_get_phases(run_id: int, stale_after: timedelta) -> dict | None:
        row = fake["phases"].get(run_id)
        if row is None:
            return None
        stale = (
            row["status"] == "running"
            and row["started_at"] < datetime.now(timezone.utc) - stale_after
        )
        return {**row, "stale": stale}

    def fake_start_analysis(run_id: int, model: str, stale_after: timedelta) -> datetime | None:
        # As the SQL: started unless a row is running and started within stale_after. The
        # analysis kept before stays until an analysis finishes.
        now = datetime.now(timezone.utc)
        row = fake["analyses"].get(run_id)
        running = row is not None and row["status"] == "running"
        if running and row["started_at"] >= now - stale_after:
            return None
        fake["analyses"][run_id] = {
            "status": "running",
            "answer_state": "reading",
            "progress": 0,
            "analysis": row["analysis"] if row is not None else None,
            "model": model,
            "error": None,
            "error_status": None,
            "started_at": now,
            "finished_at": None,
        }
        return now

    def fake_set_analysis_progress(
        run_id: int, started_at: datetime, answer_state: str, progress: int
    ) -> None:
        row = fake["analyses"].get(run_id)
        if _is_running(row, started_at):
            row.update(answer_state=answer_state, progress=progress)

    def fake_finish_analysis(run_id: int, started_at: datetime, analysis: dict) -> None:
        row = fake["analyses"].get(run_id)
        if _is_running(row, started_at):
            row.update(
                status="done", analysis=analysis, finished_at=datetime.now(timezone.utc)
            )

    def fake_fail_analysis(
        run_id: int, started_at: datetime, error: str, error_status: int
    ) -> None:
        row = fake["analyses"].get(run_id)
        if _is_running(row, started_at):
            row.update(
                status="failed",
                error=error,
                error_status=error_status,
                finished_at=datetime.now(timezone.utc),
            )

    def fake_get_analysis(run_id: int, stale_after: timedelta) -> dict | None:
        row = fake["analyses"].get(run_id)
        if row is None:
            return None
        stale = (
            row["status"] == "running"
            and row["started_at"] < datetime.now(timezone.utc) - stale_after
        )
        return {**row, "stale": stale}

    def fake_step_exists(run_id: int, position: int) -> bool | None:
        # As the SQL: None for a run that isn't stored, else whether the run has the step.
        if run_id not in fake["runs"]:
            return None
        return any(s["position"] == position for s in fake["steps"].get(run_id, []))

    def fake_start_hint(step: db.StepKey, model: str, stale_after: timedelta):
        # As the SQL: started unless the step's row is done, or running and started within
        # stale_after.
        now = datetime.now(timezone.utc)
        row = fake["hints"].get(step)
        if row is not None and row["status"] == "done":
            return None
        running = row is not None and row["status"] == "running"
        if running and row["started_at"] >= now - stale_after:
            return None
        fake["hints"][step] = {
            "status": "running",
            "hint": None,
            "model": model,
            "error": None,
            "error_status": None,
            "started_at": now,
            "finished_at": None,
        }
        return now

    def fake_finish_hint(step: db.StepKey, started_at: datetime, hint: dict) -> None:
        row = fake["hints"].get(step)
        if _is_running(row, started_at):
            row.update(status="done", hint=hint, finished_at=datetime.now(timezone.utc))

    def fake_fail_hint(
        step: db.StepKey, started_at: datetime, error: str, error_status: int
    ) -> None:
        row = fake["hints"].get(step)
        if _is_running(row, started_at):
            row.update(
                status="failed",
                error=error,
                error_status=error_status,
                finished_at=datetime.now(timezone.utc),
            )

    def fake_get_hint(step: db.StepKey, stale_after: timedelta) -> dict | None:
        row = fake["hints"].get(step)
        if row is None:
            return None
        stale = (
            row["status"] == "running"
            and row["started_at"] < datetime.now(timezone.utc) - stale_after
        )
        return {**row, "stale": stale}

    monkeypatch.setattr(db, "get_run", fake_get_run)
    monkeypatch.setattr(db, "step_exists", fake_step_exists)
    monkeypatch.setattr(db, "start_hint", fake_start_hint)
    monkeypatch.setattr(db, "finish_hint", fake_finish_hint)
    monkeypatch.setattr(db, "fail_hint", fake_fail_hint)
    monkeypatch.setattr(db, "get_hint", fake_get_hint)
    monkeypatch.setattr(db, "start_phases", fake_start_phases)
    monkeypatch.setattr(db, "set_phases_progress", fake_set_phases_progress)
    monkeypatch.setattr(db, "finish_phases", fake_finish_phases)
    monkeypatch.setattr(db, "fail_phases", fake_fail_phases)
    monkeypatch.setattr(db, "get_phases", fake_get_phases)
    monkeypatch.setattr(db, "start_analysis", fake_start_analysis)
    monkeypatch.setattr(db, "set_analysis_progress", fake_set_analysis_progress)
    monkeypatch.setattr(db, "finish_analysis", fake_finish_analysis)
    monkeypatch.setattr(db, "fail_analysis", fake_fail_analysis)
    monkeypatch.setattr(db, "get_analysis", fake_get_analysis)
    return fake
