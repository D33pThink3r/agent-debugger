"""What the backend tests share: the test client, a run, and steps and pairs as the code
passes them. Also fixtures that run before every test, in every file: one logs the test in
(require_login), one clears the pages of dataset runs (get_dataset_page) and of SWE-chat
sessions (get_swe_chat_page and get_importable_swe_chat_page) that the backend keeps, one
unsets HF_TOKEN.

pytest loads this file first. The tests import from it, as `from conftest import ...`.
"""

import pytest
from fastapi.testclient import TestClient

import main

# Without "with", TestClient doesn't run the app's lifespan, so no database is needed.
client = TestClient(main.app)

# The task of nebius_run. It is one line, so it is also the run's task title.
TASK = "Fix the bug"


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
    main.get_importable_swe_chat_page.cache_clear()


@pytest.fixture(autouse=True)
def no_hugging_face_token(monkeypatch: pytest.MonkeyPatch):
    """Start every test without HF_TOKEN, even where the container has the real one, so no
    test can send it anywhere. Tests that need a token set a fake one."""
    monkeypatch.delenv("HF_TOKEN", raising=False)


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
