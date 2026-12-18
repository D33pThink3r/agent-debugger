"""GET /api/runs and GET /api/runs/{id}: each run's source and score, with the database faked."""

import pytest

import db
from conftest import client

# Runs as db.list_runs and db.get_run return them, one from each source.
NEBIUS = {"nebius_row": 3, "swe_chat_session": None, "claude_code_transcript": False, "score": None}
SWE_CHAT = {
    "nebius_row": None, "swe_chat_session": "s-1", "claude_code_transcript": False, "score": 72.0
}
FILE = {
    "nebius_row": None, "swe_chat_session": None, "claude_code_transcript": False, "score": None
}


def summary(run_id: int, columns: dict) -> dict:
    return {
        "id": run_id,
        "instance_id": f"task-{run_id}",
        "task": "Fix the bug",
        "solved": True,
        "imported_at": "2026-12-04T10:00:00+00:00",
        "step_count": 0,
        **columns,
    }


@pytest.fixture
def stored(monkeypatch: pytest.MonkeyPatch) -> None:
    runs = {1: NEBIUS, 2: SWE_CHAT, 3: FILE}
    monkeypatch.setattr(
        db, "list_runs", lambda: [summary(i, columns) for i, columns in runs.items()]
    )

    def fake_get_run(run_id: int) -> dict:
        step = {
            "position": 0,
            "kind": "function_call",
            "text": "x",
            "command": "Read",
            "output": "Error: in the file",
            # SWE-chat says whether a step failed; nebius and files don't.
            "is_error": False if run_id == 2 else None,
        }
        return {
            **summary(run_id, runs[run_id]),
            "model_name": "m",
            "exit_status": None,
            "steps": [step],
        }

    monkeypatch.setattr(db, "get_run", fake_get_run)


def test_the_run_library_has_each_runs_source_and_score(stored):
    runs = client.get("/api/runs").json()

    assert [(r["source"], r["score"]) for r in runs] == [
        ("nebius", None),
        ("swe-chat", 72.0),
        ("file", None),
    ]
    # Only fields added: the source columns aren't in the answer, the old fields still are.
    assert set(runs[0]) == {
        "id", "instance_id", "task_title", "solved", "imported_at", "step_count",
        "source", "score",
    }


@pytest.mark.parametrize(
    ("run_id", "source", "score", "result"),
    # The same output is an error by nebius's rules, but SWE-chat said the call succeeded.
    [(1, "nebius", None, "error"), (2, "swe-chat", 72.0, "success"), (3, "file", None, "error")],
)
def test_a_run_has_its_source_and_score(stored, run_id, source, score, result):
    run = client.get(f"/api/runs/{run_id}").json()

    assert run["source"] == source
    assert run["score"] == score
    assert "nebius_row" not in run and "swe_chat_session" not in run
    assert "claude_code_transcript" not in run
    (step,) = run["steps"]
    assert step["result"] == result
    assert set(step) == {"position", "kind", "text", "command", "output", "result"}
