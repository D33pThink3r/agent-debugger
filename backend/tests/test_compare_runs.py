"""GET /api/runs/compare: the aligned steps of two runs of the same task."""

import psycopg
import pytest
from fastapi.testclient import TestClient

import db
import main
from parse import get_kind

# Without "with", TestClient doesn't run the app's lifespan, so no database is needed.
client = TestClient(main.app)


def stored_run(run_id: int, instance_id: str, *commands: str | None) -> dict:
    """A run as db.get_run returns it."""
    return {
        "id": run_id,
        "instance_id": instance_id,
        "task": "Fix the bug",
        "model_name": "test-model",
        "solved": True,
        "exit_status": "submitted",
        "imported_at": "2026-12-03T12:00:00+00:00",
        "steps": [
            {
                "position": i,
                "kind": get_kind(command),
                "text": "",
                "command": command,
                "output": None,
            }
            for i, command in enumerate(commands)
        ],
    }


@pytest.fixture
def runs(monkeypatch: pytest.MonkeyPatch) -> dict[int, dict]:
    """Stand in for db.get_run: the runs stored by id. Tests add theirs."""
    stored: dict[int, dict] = {}

    def fake_get_run(run_id: int) -> dict | None:
        run = stored.get(run_id)
        # A fresh copy each time, as from the database.
        return None if run is None else {**run, "steps": [dict(s) for s in run["steps"]]}

    monkeypatch.setattr(db, "get_run", fake_get_run)
    return stored


def compare(a: int, b: int):
    return client.get("/api/runs/compare", params={"a": a, "b": b})


def test_answer_has_the_pairs_and_the_first_divergence(runs):
    runs[1] = stored_run(1, "task-1", "create reproduce.py", "python reproduce.py", "submit")
    runs[2] = stored_run(2, "task-1", "create reproduce.py", None, "submit")

    response = compare(1, 2)

    assert response.status_code == 200
    assert response.json() == {
        "pairs": [
            {
                "a": 0,
                "b": 0,
                "label_a": "create reproduce.py",
                "label_b": "create reproduce.py",
                "match": "same",
            },
            {
                "a": 1,
                "b": 1,
                "label_a": "python reproduce.py",
                "label_b": "message",
                "match": "different",
            },
            {
                "a": 2,
                "b": 2,
                "label_a": "submit",
                "label_b": "submit",
                "match": "same",
            },
        ],
        "first_divergence": 1,
    }


def test_compare_is_not_read_as_a_run_id(runs):
    # If GET /api/runs/{run_id} came first, "compare" would be a run id that isn't a number.
    runs[1] = stored_run(1, "task-1", "submit")

    response = compare(1, 1)

    assert response.status_code == 200
    assert response.json() == {
        "pairs": [
            {"a": 0, "b": 0, "label_a": "submit", "label_b": "submit", "match": "same"}
        ],
        "first_divergence": None,
    }


@pytest.mark.parametrize(("a", "b"), [(1, 99), (99, 1)])
def test_missing_run_is_404(runs, a, b):
    runs[1] = stored_run(1, "task-1", "submit")

    response = compare(a, b)

    assert response.status_code == 404
    assert response.json() == {"detail": "Run not found"}


def test_runs_of_different_tasks_are_422(runs):
    runs[1] = stored_run(1, "task-1", "submit")
    runs[2] = stored_run(2, "task-2", "submit")

    response = compare(1, 2)

    assert response.status_code == 422
    assert response.json() == {"detail": "Only runs of the same task can be compared"}


def test_database_down_is_503(monkeypatch: pytest.MonkeyPatch):
    def get_run_without_database(run_id: int):
        raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(db, "get_run", get_run_without_database)

    response = compare(1, 2)

    assert response.status_code == 503
    assert response.json() == {"detail": main.DATABASE_DOWN_MESSAGE}
