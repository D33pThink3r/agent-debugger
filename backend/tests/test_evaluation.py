"""The hidden tests' results read from an evaluation log (A2, evaluation.parse_evaluation),
and how GET /api/runs/{id}/outcome shows them and the final patch. The logs of rows 1000
and 1001 are the real ones, in fixtures/pygame-menu-357-artifacts.json."""

import json
from pathlib import Path

import pytest

import outcome
from conftest import client, stored_run
from evaluation import parse_evaluation

FIXTURES = Path(__file__).parent / "fixtures"
# Rows 1000 (solved) and 1001 (failed) of ppizarror__pygame-menu-357: their final patch
# (generated_patch) and evaluation log (eval_logs), as Hugging Face sends them.
ROWS = json.loads((FIXTURES / "pygame-menu-357-artifacts.json").read_text(encoding="utf-8"))
FAILED_TEST = "test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range"
TEST_FILE = "test/test_widget_rangeslider.py"


def log(*lines: str) -> str:
    return "\n".join(lines) + "\n"


def pytest_section(*lines: str, end: bool = True) -> str:
    """A log with the evaluator's setup lines and these lines in its test section."""
    return log(
        "Will execute following command for apply_patch:",
        "git apply -v /swebench_matterhorn/test_patch.patch --allow-empty",
        "Checking patch tests/test_a.py...",
        "___TESTS_SECTION___",
        *lines,
        *(["___TESTS_SECTION_END___", "Some tests failed."] if end else []),
    )


# --- The real logs ------------------------------------------------------------------------


def test_row_1001_has_one_failed_test_and_seven_passed():
    text = ROWS["1001"]["eval_logs"]

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["parsed"] is True
    assert evaluation["complete"] is True
    assert evaluation["counts"] == {"passed": 7, "failed": 1, "errors": 0, "skipped": 0}
    assert evaluation["counts_from_summary"] is True
    assert evaluation["summary_line"] == "1 failed, 7 passed, 7 warnings in 1.74s"
    failed = [test for test in evaluation["tests"] if test["status"] == "FAILED"]
    assert failed == [{"id": FAILED_TEST, "status": "FAILED", "log_line": 76}]
    # log_line counts from 1 in the whole log, so the UI can find the line.
    assert text.split("\n")[75] == f"FAILED {FAILED_TEST}"
    assert len(evaluation["tests"]) == 8
    # Only the evaluator's test patch, not the final patch's rangeslider.py and reproduce.py.
    assert evaluation["test_files"] == [TEST_FILE]


def test_row_1000_has_eight_passed_tests():
    evaluation = parse_evaluation(ROWS["1000"]["eval_logs"], truncated=False)

    assert evaluation["counts"] == {"passed": 8, "failed": 0, "errors": 0, "skipped": 0}
    assert evaluation["complete"] is True
    assert {test["status"] for test in evaluation["tests"]} == {"PASSED"}
    assert FAILED_TEST in [test["id"] for test in evaluation["tests"]]


def test_a_log_cut_before_the_section_end_is_incomplete():
    text = ROWS["1001"]["eval_logs"]
    cut = text[: text.index(f"PASSED {TEST_FILE}::RangeSliderWidgetTest::test_kwargs")]

    evaluation = parse_evaluation(cut, truncated=True)

    assert evaluation["complete"] is False
    assert evaluation["counts_from_summary"] is False
    # Counted from the four tests listed before the cut.
    assert evaluation["counts"] == {"passed": 4, "failed": 0, "errors": 0, "skipped": 0}


def test_a_log_without_its_end_marker_is_incomplete_even_if_not_cut_at_the_source():
    text = pytest_section("PASSED tests/test_a.py::test_one", end=False)

    evaluation = parse_evaluation(text, truncated=False)

    assert (evaluation["parsed"], evaluation["complete"]) == (True, False)


def test_a_whole_log_cut_short_at_the_source_is_incomplete():
    evaluation = parse_evaluation(ROWS["1001"]["eval_logs"], truncated=True)

    assert evaluation["complete"] is False
    assert evaluation["counts"]["failed"] == 1


# --- Reading the lines --------------------------------------------------------------------


def test_ansi_colour_codes_are_stripped():
    text = pytest_section(
        "\x1b[32mPASSED\x1b[0m tests/test_a.py::test_one",
        "\x1b[31mFAILED\x1b[0m tests/test_a.py::test_two - AssertionError",
        "\x1b[31m===== \x1b[31m\x1b[1m1 failed\x1b[0m, \x1b[32m1 passed\x1b[0m"
        "\x1b[31m in 0.12s\x1b[0m\x1b[31m =====\x1b[0m",
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["tests"] == [
        {"id": "tests/test_a.py::test_one", "status": "PASSED", "log_line": 5},
        {"id": "tests/test_a.py::test_two", "status": "FAILED", "log_line": 6},
    ]
    assert evaluation["counts"] == {"passed": 1, "failed": 1, "errors": 0, "skipped": 0}
    assert evaluation["summary_line"] == "1 failed, 1 passed in 0.12s"


def test_each_status_is_read_and_the_reason_dropped():
    text = pytest_section(
        "PASSED tests/test_a.py::test_one",
        "FAILED tests/test_a.py::test_two - assert 1 == 2",
        "ERROR tests/test_b.py - ImportError: no module named x",
        "SKIPPED [1] tests/test_a.py:30: needs a display",
        "XFAIL tests/test_a.py::test_three - known bug",
        "XPASS tests/test_a.py::test_four",
        "FAILED tests/test_a.py::test_five[a - b] - ValueError",
        "= 2 failed, 1 passed, 1 skipped, 1 xfailed, 1 xpassed, 1 error in 0.50s =",
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert [(test["id"], test["status"]) for test in evaluation["tests"]] == [
        ("tests/test_a.py::test_one", "PASSED"),
        ("tests/test_a.py::test_two", "FAILED"),
        ("tests/test_b.py", "ERROR"),
        # The skip reported by place names no test, so it isn't listed.
        ("tests/test_a.py::test_three", "XFAIL"),
        ("tests/test_a.py::test_four", "XPASS"),
        # " - " inside a parametrized test's brackets is part of its id.
        ("tests/test_a.py::test_five[a - b]", "FAILED"),
    ]
    assert evaluation["counts"] == {"passed": 1, "failed": 2, "errors": 1, "skipped": 1}


def test_a_test_listed_twice_keeps_its_last_status():
    text = pytest_section(
        "FAILED tests/test_a.py::test_flaky",
        "PASSED tests/test_a.py::test_other",
        "PASSED tests/test_a.py::test_flaky",
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["tests"] == [
        {"id": "tests/test_a.py::test_other", "status": "PASSED", "log_line": 6},
        {"id": "tests/test_a.py::test_flaky", "status": "PASSED", "log_line": 7},
    ]


def test_without_a_summary_line_the_listed_tests_are_counted():
    text = pytest_section(
        "PASSED tests/test_a.py::test_one",
        "FAILED tests/test_a.py::test_two",
        "ERROR tests/test_a.py::test_three",
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["counts"] == {"passed": 1, "failed": 1, "errors": 1, "skipped": 0}
    assert evaluation["counts_from_summary"] is False
    assert evaluation["summary_line"] is None


def test_the_last_summary_line_gives_the_counts():
    text = pytest_section(
        "===== 3 failed in 0.10s =====",
        "===== 2 passed, 1 skipped in 0.20s (0:00:00) =====",
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["counts"] == {"passed": 2, "failed": 0, "errors": 0, "skipped": 1}


@pytest.mark.parametrize(
    ("summary", "passed"),
    [
        ("=== no tests ran in 0.01s ===", 0),
        ("== 5 deselected, no tests ran in 0.01s ==", 0),
        # Older pytest versions write the time out.
        ("== 1 passed in 0.10 seconds ==", 1),
    ],
)
def test_other_pytest_summaries_give_the_counts(summary, passed):
    evaluation = parse_evaluation(pytest_section(summary), truncated=False)

    assert evaluation["parsed"] is True
    assert evaluation["counts_from_summary"] is True
    assert evaluation["summary_line"] == summary.strip("= ")
    assert evaluation["counts"] == {"passed": passed, "failed": 0, "errors": 0, "skipped": 0}


def test_a_section_with_no_results_is_not_parsed():
    text = pytest_section("ImportError while loading conftest '/repo/conftest.py'.")

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["parsed"] is False
    assert evaluation["counts"] is None
    assert evaluation["tests"] == []
    assert evaluation["test_files"] == ["tests/test_a.py"]


# --- Logs without a test section ----------------------------------------------------------


def test_a_log_without_a_test_section_is_read_if_it_has_a_pytest_summary():
    text = log(
        "collected 2 items",
        "PASSED tests/test_a.py::test_one",
        "FAILED tests/test_a.py::test_two",
        "========== 1 failed, 1 passed in 0.30s ==========",
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["parsed"] is True
    assert evaluation["complete"] is True
    assert evaluation["counts"] == {"passed": 1, "failed": 1, "errors": 0, "skipped": 0}
    assert [test["log_line"] for test in evaluation["tests"]] == [2, 3]


def test_a_log_without_a_test_section_or_a_summary_is_not_parsed():
    text = log("Checking patch src/a.py...", "PASSED tests/test_a.py::test_one", "Done.")

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["parsed"] is False
    assert evaluation["counts"] is None
    assert evaluation["tests"] == []


@pytest.mark.parametrize(
    ("result", "counts"),
    [
        ("FAILED (failures=1, errors=2, skipped=1)", (4, 1, 2, 1)),
        ("OK", (8, 0, 0, 0)),
        ("OK (skipped=3)", (5, 0, 0, 3)),
    ],
)
def test_a_unittest_report_is_read(result, counts):
    text = log(
        "test_a (tests.test_a.TestA) ... ok",
        "-" * 70,
        "Ran 8 tests in 0.012s",
        "",
        result,
    )

    evaluation = parse_evaluation(text, truncated=False)

    assert evaluation["parsed"] is True
    assert evaluation["counts_from_summary"] is True
    assert evaluation["summary_line"] == "Ran 8 tests in 0.012s"
    # The result line ("FAILED (failures=1, …)", "OK") is not a test.
    assert evaluation["tests"] == []
    passed, failed, errors, skipped = counts
    assert evaluation["counts"] == {
        "passed": passed,
        "failed": failed,
        "errors": errors,
        "skipped": skipped,
    }


def test_a_ran_line_without_a_result_is_not_a_report():
    evaluation = parse_evaluation(log("Ran 8 tests in 0.012s", ""), truncated=True)

    assert evaluation["parsed"] is False


def test_windows_line_endings_are_read():
    text = pytest_section("PASSED tests/test_a.py::test_one", "= 1 passed in 0.1s =")

    evaluation = parse_evaluation(text.replace("\n", "\r\n"), truncated=False)

    assert evaluation["tests"][0]["id"] == "tests/test_a.py::test_one"
    assert evaluation["counts"]["passed"] == 1
    assert evaluation["complete"] is True


@pytest.mark.parametrize("text", [None, "", " \n\t"])
def test_no_log_gives_no_evaluation(text):
    assert parse_evaluation(text, truncated=False) is None


# --- GET /api/runs/{id}/outcome -----------------------------------------------------------


def stored_row(row: str, **columns) -> dict:
    return stored_run(
        int(row),
        generated_patch=ROWS[row]["generated_patch"],
        eval_logs=ROWS[row]["eval_logs"],
        **columns,
    )


def test_the_outcome_of_row_1001_has_its_evaluation_and_patch(database):
    database["runs"][1001] = stored_row("1001")

    body = client.get("/api/runs/1001/outcome").json()

    evaluation = body["evaluation"]
    assert evaluation["counts"] == {"passed": 7, "failed": 1, "errors": 0, "skipped": 0}
    assert {"id": FAILED_TEST, "status": "FAILED", "log_line": 76} in evaluation["tests"]
    assert evaluation["complete"] is True
    files = body["patch"]["files"]
    assert [(file["path"], file["scratch"]) for file in files] == [
        ("pygame_menu/widgets/widget/rangeslider.py", False),
        ("reproduce.py", True),
    ]
    product_hunks = files[0]["hunks"]
    assert [hunk["old_start"] for hunk in product_hunks] == [7]


def test_the_outcome_of_row_1000_has_its_evaluation_and_patch(database):
    database["runs"][1000] = stored_row("1000", solved=True)

    body = client.get("/api/runs/1000/outcome").json()

    assert body["evaluation"]["counts"] == {"passed": 8, "failed": 0, "errors": 0, "skipped": 0}
    [file] = body["patch"]["files"]
    [hunk] = file["hunks"]
    assert (hunk["old_start"], hunk["context"]) == (816, "class RangeSlider(Widget):")


def test_a_truncated_log_is_still_read_but_incomplete(database):
    database["runs"][1001] = stored_row("1001", eval_logs_truncated=True)

    evaluation = client.get("/api/runs/1001/outcome").json()["evaluation"]

    assert evaluation["complete"] is False


@pytest.mark.parametrize(
    ("columns", "patch"),
    [
        ({"generated_patch": None, "eval_logs": None}, None),
        ({"generated_patch": " \n", "eval_logs": ""}, {"files": []}),
        (
            {"generated_patch": "--- a/x.py\n+++ b/x.py\n@@ -1,5 +1,5 @@\n-a\n+b\n"},
            {"files": None, "unparsed": True},
        ),
    ],
)
def test_without_a_log_or_a_patch_to_read(database, columns, patch):
    database["runs"][5] = stored_run(5, **columns)

    body = client.get("/api/runs/5/outcome").json()

    assert body["patch"] == patch
    if "eval_logs" in columns:
        assert body["evaluation"] is None


def test_a_run_imported_before_a1_has_no_evaluation_or_patch(database):
    database["runs"][5] = stored_run(
        5,
        generated_patch=None,
        eval_logs=None,
        generated_patch_truncated=None,
        eval_logs_truncated=None,
        outcome_fetched_at=None,
    )

    body = client.get("/api/runs/5/outcome").json()

    assert (body["evaluation"], body["patch"]) == (None, None)


def test_a_swe_chat_run_has_no_evaluation_or_patch(database):
    database["runs"][3] = stored_run(3, "swe-chat")

    body = client.get("/api/runs/3/outcome").json()

    assert (body["evaluation"], body["patch"]) == (None, None)


def test_an_evaluation_log_that_fails_to_be_read_does_not_break_the_outcome(
    database, monkeypatch: pytest.MonkeyPatch
):
    def fail(eval_log, truncated):
        raise ValueError("a log the parser didn't expect")

    monkeypatch.setattr(outcome, "parse_evaluation", fail)
    database["runs"][5] = stored_run(5)

    response = client.get("/api/runs/5/outcome")

    assert response.status_code == 200
    assert response.json()["evaluation"] == {
        "parsed": False,
        "complete": False,
        "counts": None,
        "counts_from_summary": False,
        "summary_line": None,
        "tests": [],
        "test_files": [],
    }


def test_a_final_patch_that_fails_to_be_read_is_shown_as_plain_text(
    database, monkeypatch: pytest.MonkeyPatch
):
    def fail(text):
        raise ValueError("a patch the parser didn't expect")

    monkeypatch.setattr(outcome, "parse_patch", fail)
    database["runs"][5] = stored_run(5)

    response = client.get("/api/runs/5/outcome")

    assert response.status_code == 200
    assert response.json()["patch"] == {"files": None, "unparsed": True}
