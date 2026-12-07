"""GET /api/datasets/nebius/runs: pages of dataset runs, fetched from Hugging Face once."""

import httpx
import pytest

import db
import main
from conftest import TASK, client, nebius_run

# The number of runs in the fake dataset.
DATASET_RUNS = 1000


@pytest.fixture
def hugging_face(monkeypatch: pytest.MonkeyPatch) -> tuple[list[dict], list[Exception]]:
    """Stand in for Hugging Face (httpx.get). Each call's params are added to `calls`. While
    `failures` isn't empty, a call raises its first error instead of answering."""
    calls: list[dict] = []
    failures: list[Exception] = []

    def fake_get(
        url: str, params: dict, headers: dict, timeout: float
    ) -> httpx.Response:
        calls.append(params)
        if failures:
            raise failures.pop(0)
        start = params["offset"]
        end = min(start + params["length"], DATASET_RUNS)
        rows = [
            {"row_idx": i, "row": nebius_run(f"task-{i}"), "truncated_cells": []}
            for i in range(start, end)
        ]
        return httpx.Response(
            200,
            json={"rows": rows, "num_rows_total": DATASET_RUNS},
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(httpx, "get", fake_get)
    return calls, failures


@pytest.fixture
def imported(monkeypatch: pytest.MonkeyPatch) -> dict[int, int]:
    """Stand in for db.find_nebius_runs: the run ids of the imported rows. Tests add theirs."""
    run_ids: dict[int, int] = {}

    def fake_find_nebius_runs(nebius_rows: list[int]) -> dict[int, int]:
        return {row: run_ids[row] for row in nebius_rows if row in run_ids}

    monkeypatch.setattr(db, "find_nebius_runs", fake_find_nebius_runs)
    return run_ids


def request_page(offset: int, limit: int) -> httpx.Response:
    return client.get(
        "/api/datasets/nebius/runs", params={"offset": offset, "limit": limit}
    )


def get_page(offset: int, limit: int) -> dict:
    """The page's JSON, which must have come with a 200."""
    response = request_page(offset, limit)
    assert response.status_code == 200
    return response.json()


def test_a_page_already_fetched_is_not_fetched_again(hugging_face, imported):
    calls, _ = hugging_face

    first = get_page(0, 10)

    assert first["total"] == DATASET_RUNS
    assert first["runs"][2] == {
        "row": 2,
        "instance_id": "task-2",
        "task_title": TASK,
        "solved": True,
        "run_id": None,
    }
    assert get_page(0, 10) == first
    assert len(calls) == 1

    # Another page is fetched.
    assert get_page(10, 10)["runs"][0]["row"] == 10
    assert len(calls) == 2


def test_a_page_hugging_face_failed_is_fetched_again(hugging_face, imported):
    calls, failures = hugging_face
    failures.append(httpx.ConnectError("Connection refused"))

    assert request_page(0, 10).status_code == 502
    assert get_page(0, 10)["runs"][0]["row"] == 0
    assert len(calls) == 2


def test_a_row_imported_after_its_page_was_fetched_shows_its_run_id(
    hugging_face, imported
):
    calls, _ = hugging_face
    assert get_page(0, 10)["runs"][3]["run_id"] is None

    imported[3] = 7

    assert get_page(0, 10)["runs"][3]["run_id"] == 7
    assert len(calls) == 1


def test_a_full_cache_drops_the_page_used_longest_ago(hugging_face, imported):
    calls, _ = hugging_face
    size = main.DATASET_PAGE_CACHE_SIZE
    for offset in range(size):
        get_page(offset, 1)
    assert len(calls) == size

    # Page 0 is read again, so page 1 is now the page used longest ago.
    get_page(0, 1)
    assert len(calls) == size

    # One more page overflows the cache and drops page 1, not page 0.
    get_page(size, 1)
    assert len(calls) == size + 1
    get_page(0, 1)
    assert len(calls) == size + 1
    get_page(1, 1)
    assert len(calls) == size + 2


def test_a_row_whose_log_is_not_text_does_not_hide_its_page(monkeypatch, imported):
    # The listing doesn't use the artifacts, so it doesn't check them.
    def fake_get(url: str, params: dict, headers: dict, timeout: float) -> httpx.Response:
        rows = [
            {"row_idx": i, "row": nebius_run(f"task-{i}"), "truncated_cells": []}
            for i in range(3)
        ]
        rows[1]["row"]["eval_logs"] = 42
        return httpx.Response(
            200,
            json={"rows": rows, "num_rows_total": 3},
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(httpx, "get", fake_get)

    page = get_page(0, 3)

    assert [run["instance_id"] for run in page["runs"]] == ["task-0", "task-1", "task-2"]
