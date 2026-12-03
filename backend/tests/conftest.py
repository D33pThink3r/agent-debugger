"""What the backend tests share: the test client, and steps and pairs as the code passes them.

pytest loads this file first. The tests import from it, as `from conftest import ...`.
"""

from fastapi.testclient import TestClient

import main

# Without "with", TestClient doesn't run the app's lifespan, so no database is needed.
client = TestClient(main.app)


def steps(*commands: str | None) -> list[dict]:
    """A run's steps with these commands, as db.get_run returns them (other fields left out)."""
    return [{"position": i, "command": c} for i, c in enumerate(commands)]


def pair(
    a: int | None, b: int | None, label_a: str | None, label_b: str | None, match: str
) -> dict:
    """One pair of GET /api/runs/compare (make_pair in align.py)."""
    return {"a": a, "b": b, "label_a": label_a, "label_b": label_b, "match": match}
