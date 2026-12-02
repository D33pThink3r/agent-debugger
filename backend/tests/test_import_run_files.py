"""POST /api/runs/import/files: one result per file, in the files' order."""

import json

import psycopg
import pytest
from fastapi.testclient import TestClient

import db
import main

# Without "with", TestClient doesn't run the app's lifespan, so no database is needed.
client = TestClient(main.app)


def run_file(instance_id: str) -> bytes:
    """A run file with the fewest fields check_run accepts."""
    run = {
        "instance_id": instance_id,
        "model_name": "test-model",
        "target": True,
        "exit_status": "submitted",
        "trajectory": [
            {"role": "system", "text": None},
            {"role": "user", "text": "Fix the bug"},
        ],
    }
    return json.dumps(run).encode()


def upload(*files: tuple[str, bytes]) -> list[dict]:
    response = client.post(
        "/api/runs/import/files",
        files=[("files", (name, data, "application/json")) for name, data in files],
    )
    assert response.status_code == 200
    return response.json()


@pytest.fixture
def save_run(monkeypatch: pytest.MonkeyPatch):
    """Stand in for db.save_run. Runs whose instance_id is in `down` raise as if the database
    can't be reached; the others get ids 1, 2, ... in the order they are saved."""
    saved: list[str] = []
    down: set[str] = set()

    def fake_save_run(nebius_row, run, task, steps):
        if run["instance_id"] in down:
            raise psycopg.OperationalError("connection refused")
        saved.append(run["instance_id"])
        return len(saved)

    monkeypatch.setattr(db, "save_run", fake_save_run)
    return saved, down


def test_database_error_is_one_files_result(save_run):
    saved, down = save_run
    down.add("b")

    results = upload(
        ("a.json", run_file("a")), ("b.json", run_file("b")), ("c.json", run_file("c"))
    )

    # The file stored before the error keeps its id, so it isn't sent and stored again.
    assert results == [
        {"filename": "a.json", "id": 1, "error": None},
        {"filename": "b.json", "id": None, "error": main.DATABASE_DOWN_MESSAGE},
        {"filename": "c.json", "id": 2, "error": None},
    ]
    assert saved == ["a", "c"]


def test_bad_file_is_one_files_result(save_run):
    saved, _ = save_run

    results = upload(("bad.json", b"not json"), ("a.json", run_file("a")))

    assert results == [
        {"filename": "bad.json", "id": None, "error": "The file is not valid JSON"},
        {"filename": "a.json", "id": 1, "error": None},
    ]
    assert saved == ["a"]
