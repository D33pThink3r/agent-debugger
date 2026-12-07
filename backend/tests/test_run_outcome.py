"""A run's outcome (A1): the final patch and evaluation log stored on import, their
availability, GET /api/runs/{id}/outcome, GET /api/runs/{id}/artifacts/{name}, and
POST /api/runs/{id}/refresh-outcome for runs imported before outcomes were stored. Hugging
Face and the database are faked."""

import json
from datetime import datetime, timezone

import httpx
import pytest

import db
import hugging_face
import main
import nebius
import outcome
from conftest import EVAL_LOG, FETCHED_AT, NOT_FETCHED, PATCH, client, nebius_run, stored_run


def dataset_run(instance_id: str, **fields) -> dict:
    """A dataset run with a final patch and an evaluation log, unless fields replace them."""
    return {
        **nebius_run(instance_id),
        "generated_patch": PATCH,
        "eval_logs": EVAL_LOG,
        **fields,
    }


@pytest.fixture
def hf(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Stand in for Hugging Face's /rows (httpx.get). Row r holds dataset_run(f"task-{r}"),
    unless `rows` has another for it; `truncated` lists each row's cut cells. While
    `failures` isn't empty, a call raises its first error. `calls` counts the requests.
    Other endpoints, such as /filter for a reference fix, can't be reached and aren't
    counted."""
    fake: dict = {"rows": {}, "truncated": {}, "failures": [], "calls": 0}

    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        if url != hugging_face.ROWS_URL:
            raise httpx.ConnectError("Not faked", request=httpx.Request("GET", url))
        fake["calls"] += 1
        if fake["failures"]:
            raise fake["failures"].pop(0)
        row = params["offset"]
        values = fake["rows"].get(row, dataset_run(f"task-{row}"))
        rows = [
            {
                "row_idx": row,
                "row": values,
                "truncated_cells": list(fake["truncated"].get(row, ())),
            }
        ]
        return httpx.Response(
            200, json={"rows": rows, "num_rows_total": 2000}, request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(httpx, "get", fake_get)
    return fake


def artifacts(run_id: int) -> dict:
    response = client.get(f"/api/runs/{run_id}/outcome")
    assert response.status_code == 200
    return response.json()["artifacts"]


# --- Hugging Face: which cells were cut short --------------------------------------------


def test_fetch_rows_can_report_the_cells_cut_short(hf):
    hf["truncated"][5] = ("eval_logs",)

    reported, _ = hugging_face.fetch_rows(
        nebius.DATASET, "default", 5, 1,
        whole_columns={"trajectory"}, send_token=False, report_truncated=True,
    )
    plain, _ = hugging_face.fetch_rows(
        nebius.DATASET, "default", 5, 1, whole_columns={"trajectory"}, send_token=False
    )

    assert [(row, cut) for row, _, cut in reported] == [(5, frozenset({"eval_logs"}))]
    # Existing callers still get (row number, values).
    assert [row for row, _ in plain] == [5]


@pytest.mark.parametrize(
    ("cell", "text"),
    [
        # /rows sends the start of a cut cell's JSON, quote and escapes included.
        ('"line one\\nline tw', "line one\nline tw"),
        ('"done\\', "done"),  # cut after the backslash of an escape
        ('"done\\u00', "done"),  # cut inside a \u escape
        ('"ok \\ud83d\\ude0', "ok "),  # cut inside a pair: no half of it is kept
        ('"ok \\ud83d\\ude00', "ok \U0001f600"),
        ("not JSON", "not JSON"),  # left as it is
        (None, None),
    ],
)
def test_a_text_cell_cut_short_is_read_as_the_start_of_its_text(cell, text):
    assert hugging_face.read_truncated_text(cell) == text


def test_an_imported_log_cut_short_keeps_its_line_breaks(hf, database):
    hf["rows"][7] = dataset_run("task-7", eval_logs='"PASSED a\\nFAILED b\\nPASS')
    hf["truncated"][7] = ("eval_logs",)

    run_id = client.post("/api/runs/import/nebius/7").json()["id"]

    assert database["runs"][run_id]["eval_logs"] == "PASSED a\nFAILED b\nPASS"
    # The patch wasn't cut, so it is stored as it is, even if it looks like JSON.
    assert database["runs"][run_id]["generated_patch"] == PATCH


def test_a_trajectory_cut_short_still_cannot_be_loaded(hf):
    hf["truncated"][5] = ("trajectory", "eval_logs")

    with pytest.raises(hugging_face.TruncatedCellError):
        hugging_face.fetch_rows(
            nebius.DATASET, "default", 5, 1,
            whole_columns={"trajectory"}, send_token=False, report_truncated=True,
        )


# --- check_run: both outcome fields are optional ------------------------------------------


@pytest.mark.parametrize(
    "fields",
    [{}, {"generated_patch": None, "eval_logs": None}, {"generated_patch": "", "eval_logs": " "}],
)
def test_a_run_without_an_outcome_can_be_imported(fields):
    run = {**nebius_run("a"), **fields}

    nebius.check_run(run)

    assert nebius.get_artifacts(run) == {
        "generated_patch": fields.get("generated_patch"),
        "eval_logs": fields.get("eval_logs"),
        "generated_patch_truncated": False,
        "eval_logs_truncated": False,
    }


@pytest.mark.parametrize(
    ("fields", "message"),
    [
        ({"generated_patch": 3}, "The run's final patch or evaluation log is not text"),
        ({"eval_logs": ["a"]}, "The run's final patch or evaluation log is not text"),
        ({"eval_logs": "\ud800"}, "The run has text that is not valid Unicode"),
    ],
)
def test_an_outcome_that_is_not_text_is_refused(fields, message):
    with pytest.raises(nebius.NebiusError, match=message):
        nebius.check_run({**nebius_run("a"), **fields})


# --- Import stores the outcome ------------------------------------------------------------


def test_importing_rows_1000_and_1001_stores_both_artifacts(hf, database):
    ids = []
    for row in (1000, 1001):
        response = client.post(f"/api/runs/import/nebius/{row}")
        assert response.status_code == 201
        ids.append(response.json()["id"])

    for run_id in ids:
        run = database["runs"][run_id]
        assert (run["generated_patch"], run["eval_logs"]) == (PATCH, EVAL_LOG)
        assert run["outcome_fetched_at"] is not None
        assert artifacts(run_id) == {
            "final_patch": {"status": "present", "chars": len(PATCH)},
            "eval_log": {"status": "present", "chars": len(EVAL_LOG)},
        }


def test_an_evaluation_log_cut_short_is_stored_as_truncated(hf, database):
    hf["truncated"][7] = ("eval_logs",)

    run_id = client.post("/api/runs/import/nebius/7").json()["id"]

    assert database["runs"][run_id]["eval_logs_truncated"] is True
    assert artifacts(run_id)["eval_log"]["status"] == "truncated"
    assert artifacts(run_id)["final_patch"]["status"] == "present"


def test_a_dataset_row_whose_log_is_not_text_is_imported_with_the_log_missing(
    hf, database, caplog
):
    hf["rows"][7] = dataset_run("task-7", eval_logs=42)

    response = client.post("/api/runs/import/nebius/7")

    assert response.status_code == 201
    run_id = response.json()["id"]
    assert database["runs"][run_id]["eval_logs"] is None
    assert artifacts(run_id) == {
        "final_patch": {"status": "present", "chars": len(PATCH)},
        "eval_log": {"status": "missing", "chars": None},
    }
    assert "nebius row 7: eval_logs is not valid text" in caplog.text


@pytest.mark.parametrize("value", [42, ["a"], {"a": 1}, "\ud800"])
def test_a_dataset_artifact_that_is_not_valid_text_is_dropped(value):
    run = dataset_run("a", eval_logs=value)

    cleaned = nebius.drop_bad_artifacts(run, 7)

    assert cleaned["eval_logs"] is None
    assert cleaned["generated_patch"] == PATCH
    nebius.check_run(cleaned)


def test_refreshing_a_row_whose_patch_is_not_text_stores_it_as_missing(hf, database):
    database["runs"][12] = stored_run(12, **NOT_FETCHED)
    hf["rows"][12] = dataset_run("task-12", generated_patch=3)

    response = client.post("/api/runs/12/refresh-outcome")

    assert response.status_code == 200
    assert response.json()["artifacts"] == {
        "final_patch": {"status": "missing", "chars": None},
        "eval_log": {"status": "present", "chars": len(EVAL_LOG)},
    }


def test_a_run_file_whose_log_is_not_text_is_still_refused(database):
    data = json.dumps(dataset_run("a", eval_logs=42)).encode()

    (result,) = client.post(
        "/api/runs/import/files", files=[("files", ("a.json", data, "application/json"))]
    ).json()

    assert result["id"] is None
    assert result["error"] == "The run's final patch or evaluation log is not text"
    assert database["runs"] == {}


def test_a_run_file_is_imported_with_its_outcome_fetched(database):
    data = json.dumps(dataset_run("a", eval_logs=None)).encode()

    (result,) = client.post(
        "/api/runs/import/files", files=[("files", ("a.json", data, "application/json"))]
    ).json()

    # The file is all there is: fetched, so a missing log is "missing", not "not_fetched".
    run = database["runs"][result["id"]]
    assert run["outcome_fetched_at"] is not None
    assert run["generated_patch_truncated"] is False


def test_a_run_file_without_the_artifact_fields_shows_both_as_missing(database):
    data = json.dumps(nebius_run("a")).encode()  # no generated_patch or eval_logs key

    (result,) = client.post(
        "/api/runs/import/files", files=[("files", ("a.json", data, "application/json"))]
    ).json()

    assert artifacts(result["id"]) == {
        "final_patch": {"status": "missing", "chars": None},
        "eval_log": {"status": "missing", "chars": None},
    }


# --- Availability -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("source", "columns", "status"),
    [
        ("nebius", NOT_FETCHED, "not_fetched"),
        ("nebius", {"generated_patch": None}, "missing"),
        ("nebius", {"generated_patch": " \n\t"}, "empty"),
        ("nebius", {"generated_patch": ""}, "empty"),
        ("nebius", {"generated_patch_truncated": True}, "truncated"),
        ("nebius", {}, "present"),
        ("file", {}, "present"),
        # A run file imported before A1: never "not_fetched", the file was all there was.
        ("file", NOT_FETCHED, "missing"),
        ("swe-chat", {}, "missing"),
    ],
)
def test_availability(source, columns, status):
    run = stored_run(1, source, **columns)

    assert outcome.get_availability(run, source, "final_patch") == status


# --- GET /api/runs/{id}/outcome -----------------------------------------------------------


def test_the_outcome_of_a_dataset_run(database):
    database["runs"][12] = stored_run(12)

    response = client.get("/api/runs/12/outcome")

    assert response.status_code == 200
    assert response.json() == {
        "run_id": 12,
        "source": "nebius",
        "judgement": {"solved": False, "score": None, "basis": "hidden_tests"},
        "exit_status": "submitted (exit_context)",
        "artifacts": {
            "final_patch": {"status": "present", "chars": len(PATCH)},
            "eval_log": {"status": "present", "chars": len(EVAL_LOG)},
        },
        # A2. EVAL_LOG has no test section and no summary line, so no results are read.
        "evaluation": {
            "parsed": False,
            "complete": True,
            "counts": None,
            "counts_from_summary": False,
            "summary_line": None,
            "tests": [],
            "test_files": [],
        },
        # PATCH names a file but has no hunk header.
        "patch": {
            "files": [
                {
                    "path": "src/widget.py",
                    "new_file": False,
                    "deleted_file": False,
                    "scratch": False,
                    "hunks": [],
                }
            ]
        },
        "reference": None,
        "reference_comparison": None,
        # A5. Without a reference fix no rule is certain; only the evidence that holds.
        "summary": {
            "category": None,
            "headline": None,
            "start_step": None,
            "start_reason": None,
            "evidence": [
                {"text": "The run was cut off because its history got too long.",
                 "steps": [], "hunk": None, "test": None},
            ],
        },
    }


@pytest.mark.parametrize(("score", "expected"), [(72.0, 72.0), (None, None)])
def test_a_swe_chat_run_is_judged_by_its_ai_score(database, score, expected):
    database["runs"][3] = stored_run(3, "swe-chat", score=score)

    body = client.get("/api/runs/3/outcome").json()

    assert body["judgement"] == {"solved": False, "score": expected, "basis": "ai_score"}
    assert body["artifacts"] == {
        "final_patch": {"status": "missing", "chars": None},
        "eval_log": {"status": "missing", "chars": None},
    }


def test_the_outcome_of_a_run_that_does_not_exist_is_a_404(database):
    assert client.get("/api/runs/99/outcome").status_code == 404


# --- GET /api/runs/{id}/artifacts/{name} --------------------------------------------------


def test_an_artifact_is_read_whole_by_default(database):
    database["runs"][12] = stored_run(12)

    response = client.get("/api/runs/12/artifacts/final_patch")

    assert response.status_code == 200
    assert response.json() == {
        "name": "final_patch",
        "total_chars": len(PATCH),
        "offset": 0,
        "text": PATCH,
        "partial": False,
        "truncated_at_source": False,
    }


def test_an_artifact_is_read_in_slices(database):
    database["runs"][12] = stored_run(12, eval_logs="0123456789", eval_logs_truncated=True)

    first = client.get("/api/runs/12/artifacts/eval_log?limit=4").json()
    last = client.get("/api/runs/12/artifacts/eval_log?offset=8&limit=4").json()

    assert (first["text"], first["partial"], first["total_chars"]) == ("0123", True, 10)
    assert (last["text"], last["offset"], last["partial"]) == ("89", 8, True)
    assert last["truncated_at_source"] is True


@pytest.mark.parametrize(
    ("columns", "name"),
    [
        (NOT_FETCHED, "final_patch"),
        ({"eval_logs": None}, "eval_log"),
        ({"eval_logs": "  \n"}, "eval_log"),
        ({}, "reference_patch"),  # A3 adds it; until then there is no such artifact
    ],
)
def test_an_artifact_that_cannot_be_read_is_a_404(database, columns, name):
    database["runs"][12] = stored_run(12, **columns)

    response = client.get(f"/api/runs/12/artifacts/{name}")

    assert response.status_code == 404
    assert response.json() == {"detail": main.ARTIFACT_NOT_FOUND_MESSAGE}


def test_an_artifact_of_a_run_that_does_not_exist_is_a_404(database):
    assert client.get("/api/runs/99/artifacts/final_patch").status_code == 404


def test_a_slice_larger_than_the_limit_is_refused(database):
    database["runs"][12] = stored_run(12)

    response = client.get(f"/api/runs/12/artifacts/eval_log?limit={main.MAX_ARTIFACT_CHARS + 1}")

    assert response.status_code == 422


# --- POST /api/runs/{id}/refresh-outcome --------------------------------------------------


def test_refreshing_a_run_imported_before_a1_fetches_its_outcome(hf, database):
    database["runs"][12] = stored_run(12, **NOT_FETCHED)
    assert artifacts(12)["final_patch"]["status"] == "not_fetched"

    first = client.post("/api/runs/12/refresh-outcome")
    second = client.post("/api/runs/12/refresh-outcome")

    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert first.json()["artifacts"] == {
        "final_patch": {"status": "present", "chars": len(PATCH)},
        "eval_log": {"status": "present", "chars": len(EVAL_LOG)},
    }
    # Twice is harmless: the same outcome is written again, and only to this run.
    assert [run_id for run_id, _ in database["updates"]] == [12, 12]
    assert database["runs"][12]["id"] == 12


@pytest.mark.parametrize(
    "other",
    [dataset_run("task-other"), {**dataset_run("task-12"), "model_name": "other-model"}],
)
def test_refreshing_a_run_whose_row_holds_another_run_is_a_409(hf, database, other):
    database["runs"][12] = stored_run(12, **NOT_FETCHED)
    hf["rows"][12] = other

    response = client.post("/api/runs/12/refresh-outcome")

    assert response.status_code == 409
    assert response.json() == {"detail": main.OUTCOME_MISMATCH_MESSAGE}
    assert database["updates"] == []


def test_refreshing_while_hugging_face_is_down_changes_nothing(hf, database):
    database["runs"][12] = stored_run(12, **NOT_FETCHED)
    hf["failures"].append(httpx.ConnectTimeout("timed out"))

    response = client.post("/api/runs/12/refresh-outcome")

    assert response.status_code == 502
    assert response.json() == {"detail": main.HUGGING_FACE_DOWN_MESSAGE}
    assert database["updates"] == []
    assert database["runs"][12]["outcome_fetched_at"] is None


def test_a_failed_refresh_keeps_the_artifacts_already_stored(hf, database):
    earlier = datetime(2026, 11, 1, 9, 0, tzinfo=timezone.utc)
    database["runs"][12] = stored_run(
        12, generated_patch="old patch", eval_logs="old log", outcome_fetched_at=earlier
    )
    hf["failures"].append(httpx.ConnectTimeout("timed out"))

    response = client.post("/api/runs/12/refresh-outcome")

    assert response.status_code == 502
    stored = database["runs"][12]
    assert (stored["generated_patch"], stored["eval_logs"]) == ("old patch", "old log")
    assert stored["outcome_fetched_at"] == earlier


@pytest.mark.parametrize(("source", "status"), [("file", 422), ("swe-chat", 422)])
def test_only_dataset_runs_can_be_refreshed(hf, database, source, status):
    database["runs"][12] = stored_run(12, source)

    response = client.post("/api/runs/12/refresh-outcome")

    assert response.status_code == status
    assert hf["calls"] == 0


def test_refreshing_a_run_that_does_not_exist_is_a_404(hf, database):
    assert client.post("/api/runs/99/refresh-outcome").status_code == 404


def test_refreshing_needs_a_login(hf, database):
    main.app.dependency_overrides.clear()  # the real require_login: no cookie, logged out
    database["runs"][12] = stored_run(12, **NOT_FETCHED)

    response = client.post("/api/runs/12/refresh-outcome")

    assert response.status_code == 401
    assert hf["calls"] == 0


# --- Importing a row already stored -------------------------------------------------------


def test_importing_a_row_stored_before_a1_fetches_its_outcome(hf, database):
    database["runs"][12] = stored_run(12, **NOT_FETCHED)

    response = client.post("/api/runs/import/nebius/12")

    assert response.status_code == 200
    assert response.json() == {"id": 12}
    assert [run_id for run_id, _ in database["updates"]] == [12]
    assert artifacts(12)["eval_log"]["status"] == "present"


def test_importing_a_row_whose_outcome_is_stored_asks_hugging_face_nothing(hf, database):
    database["runs"][12] = stored_run(12)

    response = client.post("/api/runs/import/nebius/12")

    assert response.json() == {"id": 12}
    assert hf["calls"] == 0
    assert database["updates"] == []


def test_importing_a_stored_row_still_answers_its_id_when_hugging_face_is_down(hf, database):
    database["runs"][12] = stored_run(12, **NOT_FETCHED)
    hf["failures"].append(httpx.ConnectTimeout("timed out"))

    response = client.post("/api/runs/import/nebius/12")

    # As before A1: the stored run's id. Its outcome stays not fetched, to refresh later.
    assert response.status_code == 200
    assert response.json() == {"id": 12}
    assert database["updates"] == []
