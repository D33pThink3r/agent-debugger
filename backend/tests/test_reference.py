"""The task's reference fix (A3, reference.py): fetched from nebius/SWE-bench-extra with
Hugging Face's /filter once per task and stored in the tasks table, and how GET
/api/runs/{id}/outcome shows it: its files, and the run's results on its target and kept
tests. Hugging Face is faked (httpx.get), as in test_hugging_face.py.

The reference fixes of ppizarror__pygame-menu-357 and AnalogJ__lexicon-336 are the real
ones (fixtures/swe-bench-extra-tasks.json), as are the final patches and evaluation logs of
rows 1000, 1001 (pygame-menu-357-artifacts.json) and 0 (lexicon-336-artifacts.json).
"""

import asyncio
import json
from pathlib import Path

import httpx
import psycopg
import pytest
from fastapi import BackgroundTasks, Response

import db
import hugging_face
import main
import reference
from conftest import client, nebius_run, stored_run

FIXTURES = Path(__file__).parent / "fixtures"
# The rows of nebius/SWE-bench-extra, by instance_id, with the columns reference.py reads.
TASKS = json.loads((FIXTURES / "swe-bench-extra-tasks.json").read_text(encoding="utf-8"))
ARTIFACTS = {
    **json.loads((FIXTURES / "pygame-menu-357-artifacts.json").read_text(encoding="utf-8")),
    **json.loads((FIXTURES / "lexicon-336-artifacts.json").read_text(encoding="utf-8")),
}
PYGAME_MENU = "ppizarror__pygame-menu-357"
LEXICON = "AnalogJ__lexicon-336"
# Not in nebius/SWE-bench-extra (checked on Hugging Face, 7 Dec 2026).
PVLIB = "pvlib__pvlib-python-1157"
TARGET_TEST = "test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range"
RANGESLIDER = "pygame_menu/widgets/widget/rangeslider.py"


def task_row(instance_id: str) -> dict:
    """The dataset row of a task in TASKS."""
    return dict(TASKS[instance_id])


@pytest.fixture
def swe_bench_extra(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Stand in for Hugging Face's /filter on nebius/SWE-bench-extra (httpx.get). It answers
    the row of the instance_id in the request's condition: `rows` by instance_id, TASKS by
    default; none for another task. `truncated` lists a task's cut cells. `partial` is the
    answer's "partial" flag while `partials` isn't empty, its first value for each request;
    the answer has none after that. While `failures` isn't empty, a request raises its first
    error, or answers it if it is a Response. `requests` lists each request's params."""
    fake: dict = {"rows": {}, "truncated": {}, "partials": [], "failures": [], "requests": []}

    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        request = httpx.Request("GET", url)
        assert url == hugging_face.FILTER_URL
        assert headers == {}  # a public dataset: never the token
        fake["requests"].append(params)
        if fake["failures"]:
            failure = fake["failures"].pop(0)
            if isinstance(failure, httpx.Response):
                failure.request = request
                return failure
            raise failure
        instance_id = read_condition(params["where"])
        values = fake["rows"].get(instance_id) or (
            task_row(instance_id) if instance_id in TASKS else None
        )
        rows = (
            []
            if values is None
            else [
                {
                    "row_idx": 4607,
                    "row": values,
                    "truncated_cells": list(fake["truncated"].get(instance_id, ())),
                }
            ]
        )
        # As Hugging Face sends it: JSON with escapes, which can hold half of a UTF-16 pair.
        answer = {"rows": rows, "num_rows_total": len(rows)}
        if fake["partials"]:
            answer["partial"] = fake["partials"].pop(0)
        body = json.dumps(answer)
        return httpx.Response(
            200,
            content=body.encode("ascii"),
            headers={"Content-Type": "application/json"},
            request=request,
        )

    monkeypatch.setattr(httpx, "get", fake_get)
    return fake


def read_condition(where: str) -> str:
    """The instance_id in a condition `"instance_id"='<id>'`, its doubled quotes undone."""
    prefix = '"instance_id"='
    assert where.startswith(prefix + "'") and where.endswith("'")
    return where[len(prefix) + 1 : -1].replace("''", "'")


# The ids the tests give the stored runs of these rows: a run id starts at 1.
RUN_IDS = {"0": 10, "1000": 1000, "1001": 1001}


def store_row(database: dict, row: str, instance_id: str, **columns) -> int:
    """Store nebius row `row` of a task as a dataset run, with its real artifacts unless
    columns replace them. Returns its run id (RUN_IDS)."""
    run_id = RUN_IDS[row]
    database["runs"][run_id] = stored_run(
        run_id,
        **{
            "nebius_row": int(row),
            "instance_id": instance_id,
            "generated_patch": ARTIFACTS[row]["generated_patch"],
            "eval_logs": ARTIFACTS[row]["eval_logs"],
            **columns,
        },
    )
    return run_id


def get_reference(run_id: int) -> dict | None:
    response = client.get(f"/api/runs/{run_id}/outcome")
    assert response.status_code == 200
    return response.json()["reference"]


# --- Hugging Face's /filter ---------------------------------------------------------------


def test_filter_rows_asks_for_the_rows_that_match(swe_bench_extra):
    rows, total, partial = hugging_face.filter_rows(
        reference.DATASET, "default", f"\"instance_id\"='{PYGAME_MENU}'", 0, 1,
        send_token=False,
    )

    assert swe_bench_extra["requests"] == [
        {
            "dataset": "nebius/SWE-bench-extra",
            "config": "default",
            "split": "train",
            "where": f"\"instance_id\"='{PYGAME_MENU}'",
            "offset": 0,
            "length": 1,
        }
    ]
    assert total == 1
    assert [(row, values["instance_id"], cut) for row, values, cut in rows] == [
        (4607, PYGAME_MENU, frozenset())
    ]
    assert partial is False  # the answer has no "partial" flag


@pytest.mark.parametrize("flag", [True, False])
def test_filter_rows_reads_the_partial_flag(swe_bench_extra, flag):
    swe_bench_extra["partials"].append(flag)

    _, _, partial = hugging_face.filter_rows(
        reference.DATASET, "default", f"\"instance_id\"='{PVLIB}'", 0, 1, send_token=False
    )

    assert partial is flag


def test_a_partial_flag_that_isnt_true_or_false_is_unexpected(swe_bench_extra):
    swe_bench_extra["partials"].append("yes")

    with pytest.raises(hugging_face.UnexpectedAnswerError):
        hugging_face.filter_rows(
            reference.DATASET, "default", f"\"instance_id\"='{PVLIB}'", 0, 1, send_token=False
        )


def test_a_quote_in_a_condition_value_is_doubled():
    assert hugging_face.sql_text("a'b") == "'a''b'"
    assert hugging_face.sql_text("x' OR '1'='1") == "'x'' OR ''1''=''1'"


def test_a_task_id_with_a_quote_is_asked_for_as_it_is(swe_bench_extra, database):
    instance_id = "o'brien__repo-1"
    swe_bench_extra["rows"][instance_id] = {**task_row(PYGAME_MENU), "instance_id": instance_id}

    task = reference.get_reference(instance_id)

    assert swe_bench_extra["requests"][0]["where"] == "\"instance_id\"='o''brien__repo-1'"
    assert task is not None and task["found"] is True


# --- Rows 1000, 1001 and 0 ----------------------------------------------------------------


def test_row_1001_has_the_reference_fix_and_its_target_test_failed(swe_bench_extra, database):
    run_id = store_row(database, "1001", PYGAME_MENU)

    ref = get_reference(run_id)

    assert ref["found"] is True
    assert [(file["path"], file["ignored"]) for file in ref["files"]] == [
        ("pygame_menu/version.py", True),
        (RANGESLIDER, False),
    ]
    rangeslider = ref["files"][1]
    assert [hunk["old_start"] for hunk in rangeslider["hunks"]] == [816]
    assert rangeslider["hunks"][0]["context"] == "class RangeSlider(Widget):"
    # parse_patch's file shape, plus ignored; a reference file is never a scratch file.
    assert set(rangeslider) == {
        "path", "new_file", "deleted_file", "scratch", "hunks", "ignored"
    }
    assert rangeslider["scratch"] is False
    assert ref["target_tests"] == [TARGET_TEST]
    assert ref["target_results"] == {"passed": [], "failed": [TARGET_TEST], "not_reported": []}
    # The 7 other tests of the log are the kept tests, and they passed.
    assert ref["kept_tests_count"] == 7
    assert ref["kept_failed"] == []


def test_row_1000_passed_the_same_target_test(swe_bench_extra, database):
    run_id = store_row(database, "1000", PYGAME_MENU, solved=True)

    ref = get_reference(run_id)

    assert ref["target_results"] == {"passed": [TARGET_TEST], "failed": [], "not_reported": []}
    assert ref["kept_failed"] == []


def test_row_0_failed_all_five_target_tests_of_a_fix_in_cli_py(swe_bench_extra, database):
    run_id = store_row(database, "0", LEXICON)

    ref = get_reference(run_id)

    assert [(file["path"], file["ignored"]) for file in ref["files"]] == [
        ("lexicon/cli.py", False)
    ]
    assert len(ref["target_tests"]) == 5
    assert all(test.startswith("tests/test_output.py::") for test in ref["target_tests"])
    assert sorted(ref["target_results"]["failed"]) == sorted(ref["target_tests"])
    assert ref["target_results"]["passed"] == ref["target_results"]["not_reported"] == []
    assert ref["kept_tests_count"] == 0


# --- Stored once per task -----------------------------------------------------------------


def test_a_second_request_asks_hugging_face_nothing(swe_bench_extra, database):
    store_row(database, "1000", PYGAME_MENU, solved=True)
    store_row(database, "1001", PYGAME_MENU)

    first = get_reference(1001)
    again = get_reference(1001)
    other_run_of_the_task = get_reference(1000)

    assert len(swe_bench_extra["requests"]) == 1
    assert first == again
    assert other_run_of_the_task["found"] is True
    stored = database["tasks"][PYGAME_MENU]
    assert stored["found"] is True
    assert stored["reference_patch"] == TASKS[PYGAME_MENU]["patch"]
    assert stored["test_patch"] == TASKS[PYGAME_MENU]["test_patch"]
    assert stored["fail_to_pass"] == [TARGET_TEST]
    assert stored["pass_to_pass"] == TASKS[PYGAME_MENU]["PASS_TO_PASS"]


@pytest.mark.parametrize("partials", [[], [False]], ids=["no partial flag", "partial false"])
def test_a_task_the_dataset_lacks_is_stored_as_not_found(swe_bench_extra, database, partials):
    swe_bench_extra["partials"].extend(partials)
    run_id = store_row(database, "1001", PVLIB)

    ref = get_reference(run_id)
    get_reference(run_id)

    assert ref == {
        "found": False,
        "files": [],
        "target_tests": [],
        "kept_tests_count": 0,
        "target_results": {"passed": [], "failed": [], "not_reported": []},
        "kept_failed": [],
    }
    assert database["tasks"][PVLIB] == {
        "instance_id": PVLIB,
        "found": False,
        "reference_patch": None,
        "test_patch": None,
        "fail_to_pass": None,
        "pass_to_pass": None,
    }
    assert len(swe_bench_extra["requests"]) == 1


def test_a_partial_answer_without_the_task_stores_nothing(swe_bench_extra, database):
    # Hugging Face searched only part of the dataset: the task may still be in it.
    swe_bench_extra["partials"].append(True)
    run_id = store_row(database, "1001", PVLIB)

    response = client.get(f"/api/runs/{run_id}/outcome")

    assert response.status_code == 200
    assert response.json()["reference"] is None
    assert database["tasks"] == {}
    # A later request asks again; this answer is complete, so not found is stored.
    assert get_reference(run_id)["found"] is False
    assert database["tasks"][PVLIB]["found"] is False
    assert len(swe_bench_extra["requests"]) == 2


def test_a_partial_answer_with_the_task_is_stored(swe_bench_extra, database):
    swe_bench_extra["partials"].append(True)

    task = reference.get_reference(PYGAME_MENU)

    assert task is not None and task["found"] is True
    assert database["tasks"][PYGAME_MENU]["found"] is True


@pytest.mark.parametrize(
    "failure",
    [
        httpx.ConnectError("down"),
        httpx.ReadTimeout("slow"),
        # /filter before the dataset's index is ready, or while Hugging Face is busy.
        httpx.Response(500, json={"error": "The response is not ready yet"}),
        httpx.Response(200, json={"error": "not the shape we read"}),
    ],
    ids=["unreachable", "timeout", "error status", "unexpected answer"],
)
def test_while_hugging_face_fails_nothing_is_stored_and_the_outcome_still_answers(
    swe_bench_extra, database, failure
):
    run_id = store_row(database, "1001", PYGAME_MENU)
    swe_bench_extra["failures"].append(failure)

    response = client.get(f"/api/runs/{run_id}/outcome")

    assert response.status_code == 200
    body = response.json()
    assert body["reference"] is None
    assert body["evaluation"]["counts"]["failed"] == 1  # the rest of the outcome is there
    assert database["tasks"] == {}
    # A later request tries again.
    assert get_reference(run_id)["found"] is True
    assert len(swe_bench_extra["requests"]) == 2


@pytest.mark.parametrize(
    "columns", [("patch",), ("FAIL_TO_PASS",), ("patch", "PASS_TO_PASS")]
)
def test_a_reference_cut_short_is_not_stored(swe_bench_extra, database, columns):
    run_id = store_row(database, "1001", PYGAME_MENU)
    swe_bench_extra["truncated"][PYGAME_MENU] = columns

    assert get_reference(run_id) is None
    assert database["tasks"] == {}


def test_kept_tests_cut_short_are_stored_as_unknown(swe_bench_extra, database):
    run_id = store_row(database, "1001", PYGAME_MENU)
    swe_bench_extra["truncated"][PYGAME_MENU] = ("PASS_TO_PASS",)

    ref = get_reference(run_id)
    get_reference(run_id)

    stored = database["tasks"][PYGAME_MENU]
    assert stored["found"] is True and stored["pass_to_pass"] is None
    assert stored["fail_to_pass"] == [TARGET_TEST]
    assert len(swe_bench_extra["requests"]) == 1  # stored: not asked again
    # The target tests are still graded; of the kept tests nothing is known, not "none
    # broke": no count.
    assert ref["target_results"]["failed"] == [TARGET_TEST]
    assert ref["kept_tests_count"] is None
    assert ref["kept_failed"] == []


def test_a_test_patch_cut_short_is_stored_as_null(swe_bench_extra, database):
    swe_bench_extra["truncated"][PYGAME_MENU] = ("test_patch",)

    task = reference.get_reference(PYGAME_MENU)

    assert task is not None and task["found"] is True and task["test_patch"] is None


def test_a_row_of_another_task_is_not_stored(swe_bench_extra, database):
    swe_bench_extra["rows"][PYGAME_MENU] = task_row(LEXICON)

    assert reference.get_reference(PYGAME_MENU) is None
    assert database["tasks"] == {}


@pytest.mark.parametrize(
    "fields",
    [
        {"patch": None},
        {"FAIL_TO_PASS": "not json"},
        {"FAIL_TO_PASS": {"a": 1}},
        {"PASS_TO_PASS": [1, 2]},
        {"patch": "\ud800"},
    ],
)
def test_a_reference_in_another_shape_is_not_stored(swe_bench_extra, database, fields):
    swe_bench_extra["rows"][PYGAME_MENU] = {**task_row(PYGAME_MENU), **fields}

    assert reference.get_reference(PYGAME_MENU) is None
    assert database["tasks"] == {}


def test_test_ids_sent_as_a_json_string_are_read_as_a_list(swe_bench_extra, database):
    row = task_row(PYGAME_MENU)
    swe_bench_extra["rows"][PYGAME_MENU] = {
        **row,
        "FAIL_TO_PASS": json.dumps(row["FAIL_TO_PASS"]),
        "PASS_TO_PASS": json.dumps(row["PASS_TO_PASS"]),
    }
    run_id = store_row(database, "1001", PYGAME_MENU)

    ref = get_reference(run_id)

    assert ref["target_tests"] == [TARGET_TEST]
    assert ref["kept_tests_count"] == 7
    assert database["tasks"][PYGAME_MENU]["fail_to_pass"] == [TARGET_TEST]


@pytest.mark.parametrize("column", ["FAIL_TO_PASS", "PASS_TO_PASS"])
def test_a_null_test_list_is_read_as_no_tests_and_stored(swe_bench_extra, database, column):
    swe_bench_extra["rows"][PYGAME_MENU] = {**task_row(PYGAME_MENU), column: None}

    task = reference.get_reference(PYGAME_MENU)

    assert task is not None and task["found"] is True
    assert task[column.lower()] == []
    assert database["tasks"][PYGAME_MENU][column.lower()] == []


# --- Fetched when a nebius run is imported ------------------------------------------------


@pytest.fixture
def nebius_rows(swe_bench_extra, monkeypatch: pytest.MonkeyPatch) -> dict:
    """Also stand in for Hugging Face's /rows on the nebius dataset: every row is a run of
    ppizarror__pygame-menu-357. /filter is still answered by swe_bench_extra, returned."""
    answer_filter = httpx.get

    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        if url != hugging_face.ROWS_URL:
            return answer_filter(url, params=params, headers=headers, timeout=timeout)
        rows = [
            {"row_idx": params["offset"], "row": nebius_run(PYGAME_MENU), "truncated_cells": []}
        ]
        return httpx.Response(
            200, json={"rows": rows, "num_rows_total": 2000}, request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(httpx, "get", fake_get)
    return swe_bench_extra


def test_importing_a_nebius_run_stores_its_tasks_reference_fix(nebius_rows, database):
    # The test client runs the import's background tasks before it returns.
    response = client.post("/api/runs/import/nebius/1001")

    assert response.status_code == 201
    assert database["tasks"][PYGAME_MENU]["found"] is True
    # Opening the run's outcome reads it from the database, without asking again.
    assert get_reference(response.json()["id"])["found"] is True
    assert len(nebius_rows["requests"]) == 1


def test_an_import_answers_before_it_fetches_the_reference_fix(nebius_rows, database):
    background_tasks = BackgroundTasks()

    answer = main.import_nebius_run(Response(), background_tasks, row=1001)

    assert set(answer) == {"id"} and answer["id"] in database["runs"]
    assert nebius_rows["requests"] == []  # /filter not asked yet
    assert database["tasks"] == {}
    asyncio.run(background_tasks())  # after the answer is sent
    assert database["tasks"][PYGAME_MENU]["found"] is True


@pytest.mark.parametrize(
    "error",
    [psycopg.OperationalError("connection lost"), RuntimeError("DATABASE_URL is not set")],
    ids=["database down", "any other error"],
)
def test_an_import_answers_201_when_storing_the_reference_fix_fails(
    nebius_rows, database, monkeypatch, caplog, error
):
    def fail(task: dict) -> None:
        raise error

    monkeypatch.setattr(db, "save_task", fail)

    response = client.post("/api/runs/import/nebius/1001")

    assert response.status_code == 201
    assert response.json()["id"] in database["runs"]  # the run is stored
    assert f"Storing the reference fix of {PYGAME_MENU} failed" in caplog.text


@pytest.mark.parametrize(
    "failure",
    [
        httpx.ConnectError("down", request=httpx.Request("GET", hugging_face.FILTER_URL)),
        httpx.Response(503, text="busy"),
    ],
    ids=["unreachable", "error status"],
)
def test_an_import_still_answers_201_while_filter_fails(nebius_rows, database, failure):
    nebius_rows["failures"].append(failure)

    response = client.post("/api/runs/import/nebius/1001")

    assert response.status_code == 201
    assert database["tasks"] == {}  # nothing stored: opening the outcome tries again


# --- Which runs get one -------------------------------------------------------------------


def test_a_swe_chat_run_has_no_reference_and_asks_for_none(swe_bench_extra, database):
    database["runs"][3] = stored_run(3, "swe-chat", instance_id=PYGAME_MENU)

    assert get_reference(3) is None
    assert swe_bench_extra["requests"] == []


def test_a_run_file_has_its_tasks_reference(swe_bench_extra, database):
    run_id = store_row(database, "1001", PYGAME_MENU, nebius_row=None)

    body = client.get(f"/api/runs/{run_id}/outcome").json()

    assert body["source"] == "file"
    assert body["reference"]["target_results"]["failed"] == [TARGET_TEST]


def test_a_run_without_an_evaluation_has_no_test_results(swe_bench_extra, database):
    run_id = store_row(database, "1001", PYGAME_MENU, eval_logs=None)

    ref = get_reference(run_id)

    assert ref["target_tests"] == [TARGET_TEST]
    assert ref["target_results"] == {"passed": [], "failed": [], "not_reported": []}
    assert ref["kept_failed"] == []


def test_the_database_down_while_reading_a_reference_is_a_503(database, monkeypatch):
    def down(instance_id):
        raise RuntimeError("DATABASE_URL is not set")

    store_row(database, "1001", PYGAME_MENU)
    monkeypatch.setattr(db, "get_task", down)

    assert client.get("/api/runs/1001/outcome").status_code == 503


# --- The target and kept tests' results ---------------------------------------------------


def task(fail_to_pass: list[str], pass_to_pass: list[str] | None, patch: str = "") -> dict:
    return {
        "instance_id": "t",
        "found": True,
        "reference_patch": patch,
        "test_patch": None,
        "fail_to_pass": fail_to_pass,
        "pass_to_pass": pass_to_pass,
    }


def evaluation(*tests: tuple[str, str], parsed: bool = True) -> dict:
    return {
        "parsed": parsed,
        "tests": [
            {"id": test_id, "status": status, "log_line": i + 1}
            for i, (test_id, status) in enumerate(tests)
        ],
    }


def test_each_target_test_goes_by_its_status():
    ref = reference.describe_reference(
        task(["a", "b", "c", "d", "e", "f", "g"], []),
        evaluation(
            ("a", "PASSED"), ("b", "XFAIL"), ("c", "FAILED"), ("d", "ERROR"),
            ("e", "SKIPPED"), ("f", "XPASS"),
        ),
    )

    assert ref["target_results"] == {
        "passed": ["a", "b"],
        "failed": ["c", "d"],
        # g isn't in the log; a skipped or unexpectedly passing test reports no pass or fail.
        "not_reported": ["e", "f", "g"],
    }


def test_test_ids_match_exactly():
    ref = reference.describe_reference(
        task(["tests/test_a.py::test_x"], []),
        evaluation(("tests/test_a.py::test_x[1]", "FAILED"), ("test_a.py::test_x", "FAILED")),
    )

    assert ref["target_results"]["not_reported"] == ["tests/test_a.py::test_x"]


def test_kept_tests_that_failed_are_listed():
    ref = reference.describe_reference(
        task(["t"], ["k1", "k2", "k3", "k4"]),
        evaluation(("t", "PASSED"), ("k1", "PASSED"), ("k2", "FAILED"), ("k3", "ERROR")),
    )

    assert ref["kept_tests_count"] == 4
    # k4 isn't in the log: not known to have failed.
    assert ref["kept_failed"] == ["k2", "k3"]


def test_unknown_kept_tests_have_no_count_and_none_failed():
    ref = reference.describe_reference(
        task(["t"], None), evaluation(("t", "PASSED"), ("k", "FAILED"))
    )

    assert ref["kept_tests_count"] is None
    assert ref["kept_failed"] == []
    assert ref["target_results"]["passed"] == ["t"]


def test_an_unparsed_evaluation_gives_no_results():
    ref = reference.describe_reference(
        task(["t"], ["k"]), evaluation(("t", "FAILED"), ("k", "FAILED"), parsed=False)
    )

    assert ref["target_results"] == {"passed": [], "failed": [], "not_reported": []}
    assert ref["kept_failed"] == []


def test_a_reference_fix_unidiff_cannot_read_is_marked_unparsed():
    ref = reference.describe_reference(task(["t"], [], patch="not a diff\n"), None)

    assert ref["files"] is None and ref["unparsed"] is True


@pytest.mark.parametrize(
    ("path", "ignored"),
    [
        ("pygame_menu/version.py", True),
        ("src/pkg/_version.py", True),
        ("pkg/__version__.py", True),
        ("setup.cfg", True),
        ("CHANGELOG.md", True),
        ("CHANGELOG", True),
        ("docs/changelog.rst", True),
        ("HISTORY.rst", True),
        ("HISTORY", True),
        ("CHANGES.md", True),
        ("NEWS", True),
        ("NEWS.txt", True),
        ("AUTHORS", True),
        ("CHANGELOG.adoc", True),
        ("README.md", True),
        ("requirements.txt", True),
        ("docs/source/conf.py", True),
        ("pkg/docs/api.py", True),
        ("pygame_menu/widgets/widget/rangeslider.py", False),
        ("lexicon/cli.py", False),
        ("setup.py", False),
        ("pkg/versioning.py", False),
        ("docs.py", False),
        # Code whose name starts like a changelog, history, news or authors file.
        ("history.py", False),
        ("IPython/core/history.py", False),
        ("newsletter.py", False),
        ("authorship.py", False),
    ],
)
def test_files_that_are_not_code_a_fix_depends_on_are_ignored(path, ignored):
    assert reference.is_ignored(path) is ignored


# --- Scratch files the reference fix also creates -----------------------------------------


def new_file(path: str) -> str:
    return (
        f"diff --git a/{path} b/{path}\n"
        "new file mode 100644\n"
        "--- /dev/null\n"
        f"+++ b/{path}\n"
        "@@ -0,0 +1,1 @@\n"
        "+print('hi')\n"
    )


def scratch_files(run_id: int) -> dict[str, bool]:
    body = client.get(f"/api/runs/{run_id}/outcome").json()
    return {file["path"]: file["scratch"] for file in body["patch"]["files"]}


def test_a_new_file_the_reference_fix_also_creates_is_not_a_scratch_file(
    swe_bench_extra, database
):
    swe_bench_extra["rows"]["t-1"] = {
        **task_row(PYGAME_MENU),
        "instance_id": "t-1",
        "patch": new_file("debug_tools.py"),
    }
    database["runs"][5] = stored_run(
        5, instance_id="t-1", generated_patch=new_file("debug_tools.py") + new_file("repro.py")
    )

    assert scratch_files(5) == {"debug_tools.py": False, "repro.py": True}


def test_without_a_reference_scratch_files_stay_as_their_names_say(swe_bench_extra, database):
    swe_bench_extra["failures"].append(httpx.ConnectError("down"))
    database["runs"][5] = stored_run(
        5, instance_id="t-1", generated_patch=new_file("debug_tools.py")
    )

    assert scratch_files(5) == {"debug_tools.py": True}


def test_a_file_the_reference_fix_only_changes_does_not_unmark_a_new_one(
    swe_bench_extra, database
):
    changed = (
        "diff --git a/debug_tools.py b/debug_tools.py\n"
        "--- a/debug_tools.py\n"
        "+++ b/debug_tools.py\n"
        "@@ -1,1 +1,1 @@\n"
        "-a\n"
        "+b\n"
    )
    swe_bench_extra["rows"]["t-1"] = {
        **task_row(PYGAME_MENU), "instance_id": "t-1", "patch": changed
    }
    database["runs"][5] = stored_run(
        5, instance_id="t-1", generated_patch=new_file("debug_tools.py")
    )

    assert scratch_files(5) == {"debug_tools.py": True}


def test_row_1001s_reproduce_py_stays_a_scratch_file(swe_bench_extra, database):
    run_id = store_row(database, "1001", PYGAME_MENU)

    assert scratch_files(run_id) == {RANGESLIDER: False, "reproduce.py": True}


# --- GET /api/runs/{id}/artifacts/reference_patch -----------------------------------------


def test_the_reference_fix_is_read_as_an_artifact(swe_bench_extra, database):
    run_id = store_row(database, "1001", PYGAME_MENU)
    patch = TASKS[PYGAME_MENU]["patch"]

    whole = client.get(f"/api/runs/{run_id}/artifacts/reference_patch").json()
    part = client.get(f"/api/runs/{run_id}/artifacts/reference_patch?offset=5&limit=10").json()

    assert whole == {
        "name": "reference_patch",
        "total_chars": len(patch),
        "offset": 0,
        "text": patch,
        "partial": False,
        "truncated_at_source": False,
    }
    assert part["text"] == patch[5:15] and part["partial"] is True


@pytest.mark.parametrize(
    ("instance_id", "source", "failure"),
    [
        (PVLIB, "nebius", None),  # not in the dataset
        (PYGAME_MENU, "swe-chat", None),
        (PYGAME_MENU, "nebius", httpx.ConnectError("down")),
    ],
    ids=["not found", "swe-chat", "hugging face down"],
)
def test_a_reference_fix_that_cannot_be_read_is_a_404(
    swe_bench_extra, database, instance_id, source, failure
):
    database["runs"][7] = stored_run(7, source, instance_id=instance_id)
    if failure is not None:
        swe_bench_extra["failures"].append(failure)

    response = client.get("/api/runs/7/artifacts/reference_patch")

    assert response.status_code == 404
    assert response.json() == {"detail": "Artifact not found"}


def test_the_reference_fix_of_a_run_that_does_not_exist_is_a_404(swe_bench_extra, database):
    assert client.get("/api/runs/99/artifacts/reference_patch").status_code == 404
    assert swe_bench_extra["requests"] == []
