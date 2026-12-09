"""GET /api/runs/compare/phases: the aligned phases of two runs of the same task (#63)."""

import pytest

import db
import main
from conftest import client
# runs is a fixture: pytest finds it by its name here.
from test_compare_runs import runs, stored_run  # noqa: F401


def stored_phase(kind: str, first_step: int, *files: str) -> dict:
    """A phase as it is stored (phases.find_phases)."""
    return {
        "kind": kind,
        "first_step": first_step,
        "last_step": first_step,
        "summary": f"A {kind} phase",
        "files": list(files),
        "concern": None,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    }


@pytest.fixture
def phases(monkeypatch: pytest.MonkeyPatch, runs) -> dict[int, list[dict] | None]:
    """Stand in for db.get_phases: each run's stored phases by run id, or None for a search
    that found none yet. A run that isn't here never had a search. Tests store theirs. Also
    stands in for db.get_instance_id, from the runs the tests store."""
    stored: dict[int, list[dict] | None] = {}
    monkeypatch.setattr(
        db, "get_instance_id", lambda run_id: runs[run_id]["instance_id"] if run_id in runs else None
    )

    def fake_get_phases(run_id: int, stale_after) -> dict | None:
        if run_id not in stored:
            return None
        return {"status": "done", "phases": stored[run_id], "stale": False}

    monkeypatch.setattr(db, "get_phases", fake_get_phases)
    return stored


def compare_phases(**params):
    """GET /api/runs/compare/phases with these query parameters, such as a=1, b=2."""
    return client.get("/api/runs/compare/phases", params=params)


def test_answer_has_both_runs_phases_the_pairs_and_the_first_divergence(runs, phases):
    runs[1] = stored_run(1, "task-1", "open a.py", "edit 1:1", "submit")
    runs[2] = stored_run(2, "task-1", "open a.py", "edit 1:1", "submit")
    phases[1] = [stored_phase("explore", 1, "a.py"), stored_phase("change", 2, "a.py")]
    phases[2] = [stored_phase("explore", 1, "a.py"), stored_phase("change", 2, "b.py")]

    response = compare_phases(a=1, b=2)

    assert response.status_code == 200
    assert response.json() == {
        "phases_a": phases[1],
        "phases_b": phases[2],
        "pairs": [
            {"a": 0, "b": 0, "match": "same"},
            {"a": 1, "b": 1, "match": "different"},
        ],
        "first_divergence": 1,
    }


@pytest.mark.parametrize("stored", ["never searched", "no phases yet"])
def test_a_run_without_phases_has_no_pairs(runs, phases, stored):
    runs[1] = stored_run(1, "task-1", "submit")
    runs[2] = stored_run(2, "task-1", "submit")
    phases[1] = [stored_phase("wrap_up", 1)]
    if stored == "no phases yet":
        phases[2] = None

    response = compare_phases(a=1, b=2)

    assert response.status_code == 200
    assert response.json() == {
        "phases_a": phases[1],
        "phases_b": None,
        "pairs": None,
        "first_divergence": None,
    }


def test_missing_run_is_404(runs, phases):
    runs[1] = stored_run(1, "task-1", "submit")

    response = compare_phases(a=1, b=2)

    assert response.status_code == 404
    assert response.json() == {"detail": main.RUN_NOT_FOUND_MESSAGE}


def test_runs_of_different_tasks_are_422(runs, phases):
    runs[1] = stored_run(1, "task-1", "submit")
    runs[2] = stored_run(2, "task-2", "submit")

    response = compare_phases(a=1, b=2)

    assert response.status_code == 422
    assert response.json() == {"detail": main.DIFFERENT_TASKS_MESSAGE}


def test_the_steps_are_not_read(runs, phases, monkeypatch):
    runs[1] = stored_run(1, "task-1", "submit")
    runs[2] = stored_run(2, "task-1", "submit")

    def no_steps(run_id: int):
        raise AssertionError("The phase comparison read a run's steps")

    monkeypatch.setattr(db, "get_run", no_steps)

    assert compare_phases(a=1, b=2).status_code == 200
