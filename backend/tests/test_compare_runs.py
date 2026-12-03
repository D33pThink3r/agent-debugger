"""GET /api/runs/compare: the aligned steps of two runs of the same task."""

import psycopg
import pytest

import db
import main
from conftest import client, pair, steps
from parse import get_kind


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
            {**step, "kind": get_kind(step["command"]), "text": "", "output": None}
            for step in steps(*commands)
        ],
    }


@pytest.fixture
def runs(monkeypatch: pytest.MonkeyPatch) -> dict[int, dict]:
    """Stand in for db.get_run: the runs stored by id. Tests store theirs."""
    stored: dict[int, dict] = {}

    def fake_get_run(run_id: int) -> dict | None:
        run = stored.get(run_id)
        # A fresh copy each time, as from the database.
        return None if run is None else {**run, "steps": [dict(s) for s in run["steps"]]}

    monkeypatch.setattr(db, "get_run", fake_get_run)
    return stored


def compare(**params):
    """GET /api/runs/compare with these query parameters, such as a=1, b=2."""
    return client.get("/api/runs/compare", params=params)


def test_answer_has_the_pairs_and_the_first_divergence(runs):
    runs[1] = stored_run(1, "task-1", "create reproduce.py", "python reproduce.py", "submit")
    runs[2] = stored_run(2, "task-1", "create reproduce.py", None, "submit")

    response = compare(a=1, b=2)

    assert response.status_code == 200
    assert response.json() == {
        "pairs": [
            pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
            pair(1, 1, "python reproduce.py", "message", "different"),
            pair(2, 2, "submit", "submit", "same"),
        ],
        "first_divergence": 1,
    }


def test_compare_is_not_read_as_a_run_id(runs):
    # If GET /api/runs/{run_id} came first, "compare" would be a run id that isn't a number.
    runs[1] = stored_run(1, "task-1", "submit")

    response = compare(a=1, b=1)

    assert response.status_code == 200
    assert response.json() == {
        "pairs": [pair(0, 0, "submit", "submit", "same")],
        "first_divergence": None,
    }


@pytest.mark.parametrize(("a", "b"), [(1, 99), (99, 1)])
def test_missing_run_is_404(runs, a, b):
    runs[1] = stored_run(1, "task-1", "submit")

    response = compare(a=a, b=b)

    assert response.status_code == 404
    assert response.json() == {"detail": main.RUN_NOT_FOUND_MESSAGE}


def test_runs_of_different_tasks_are_422(runs):
    runs[1] = stored_run(1, "task-1", "submit")
    runs[2] = stored_run(2, "task-2", "submit")

    response = compare(a=1, b=2)

    assert response.status_code == 422
    assert response.json() == {"detail": main.DIFFERENT_TASKS_MESSAGE}


@pytest.mark.parametrize(
    "params",
    [
        {"b": 1},  # a is missing
        {"a": 1},  # b is missing
        {"a": "x", "b": 1},  # not a number
        {"a": 0, "b": 1},  # run ids start at 1
        {"a": 1, "b": 0},
        {"a": 1, "b": main.MAX_RUN_ID + 1},  # above the largest run id
        {"a": main.MAX_RUN_ID + 1, "b": 1},
    ],
)
def test_bad_run_ids_are_422(runs, params):
    runs[1] = stored_run(1, "task-1", "submit")

    response = compare(**params)

    assert response.status_code == 422
    # FastAPI's list of what is wrong with the query, not the 422 for different tasks.
    assert isinstance(response.json()["detail"], list)


def test_database_down_is_503(monkeypatch: pytest.MonkeyPatch):
    def get_run_without_database(run_id: int):
        raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(db, "get_run", get_run_without_database)

    response = compare(a=1, b=2)

    assert response.status_code == 503
    assert response.json() == {"detail": main.DATABASE_DOWN_MESSAGE}
