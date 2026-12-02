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


def upload_abc() -> list[dict]:
    return upload(
        ("a.json", run_file("a")), ("b.json", run_file("b")), ("c.json", run_file("c"))
    )


@pytest.fixture
def save_run(monkeypatch: pytest.MonkeyPatch):
    """Stand in for db.save_run. A run whose instance_id is in `failures` raises that
    exception; the others get ids 1, 2, ... in the order they are saved."""
    saved: list[str] = []
    failures: dict[str, Exception] = {}

    def fake_save_run(nebius_row, run, task, steps):
        if run["instance_id"] in failures:
            raise failures[run["instance_id"]]
        saved.append(run["instance_id"])
        return len(saved)

    monkeypatch.setattr(db, "save_run", fake_save_run)
    return saved, failures


def test_database_down_is_one_files_result_to_send_again(save_run):
    saved, failures = save_run
    failures["b"] = psycopg.OperationalError("connection refused")

    results = upload_abc()

    # The file stored before the error keeps its id, so it isn't sent and stored again.
    # Only the file the database missed is marked to send again.
    assert results == [
        {"filename": "a.json", "id": 1, "error": None, "retry": False},
        {
            "filename": "b.json",
            "id": None,
            "error": main.DATABASE_DOWN_MESSAGE,
            "retry": True,
        },
        {"filename": "c.json", "id": 2, "error": None, "retry": False},
    ]
    assert saved == ["a", "c"]


def test_unexpected_error_is_one_files_result(save_run):
    saved, failures = save_run
    # Not one of the "database can't be reached" errors.
    failures["b"] = psycopg.DataError("value too long")

    results = upload_abc()

    # Not a 500 for the request: a and c are still stored, and b isn't sent again.
    assert results == [
        {"filename": "a.json", "id": 1, "error": None, "retry": False},
        {
            "filename": "b.json",
            "id": None,
            "error": main.IMPORT_FAILED_MESSAGE,
            "retry": False,
        },
        {"filename": "c.json", "id": 2, "error": None, "retry": False},
    ]
    assert saved == ["a", "c"]


def test_bad_file_is_one_files_result(save_run):
    saved, _ = save_run

    results = upload(("bad.json", b"not json"), ("a.json", run_file("a")))

    assert results == [
        {
            "filename": "bad.json",
            "id": None,
            "error": "The file is not valid JSON",
            "retry": False,
        },
        {"filename": "a.json", "id": 1, "error": None, "retry": False},
    ]
    assert saved == ["a"]
