"""The outcome summary (A5, summary.py): each rule of the table with small hand-made outcomes,
the evidence lines, and rows 1000, 1001 and 0 to 2 through GET /api/runs/{id}/outcome (their
real steps, final patches and reference fixes, see test_matching.py)."""

import psycopg
import pytest

import db
import flags
from conftest import client, stored_run
from matching import compare_with_reference
from summary import about, summarize
from test_matching import CLI, MEMSET, RANGESLIDER, store

# --- Hand-made outcomes --------------------------------------------------------------------


def hunk(index: int, old_start: int, old_lines: int, *edits: tuple[int, str]) -> dict:
    """A hunk whose matching edits are (position, match), as matching.find_matching_edits
    lists them."""
    return {
        "index": index,
        "old_start": old_start,
        "old_lines": old_lines,
        "matching_edits": [
            {"position": p, "match": m, "reason": "…"} for p, m in edits
        ],
        "rejected_attempts": [],
    }


def file(path: str, *hunks: dict, scratch: bool = False, ignored: bool = False) -> dict:
    return {
        "path": path,
        "new_file": scratch,
        "deleted_file": False,
        "scratch": scratch,
        "ignored": ignored,
        "hunks": list(hunks),
    }


def reference(
    *files: dict,
    targets: tuple[str, ...] = ("t1",),
    passed: tuple[str, ...] = (),
    failed: tuple[str, ...] = ("t1",),
    kept_count: int | None = 10,
    kept_failed: tuple[str, ...] = (),
) -> dict:
    return {
        "found": True,
        "files": list(files),
        "target_tests": list(targets),
        "kept_tests_count": kept_count,
        "target_results": {
            "passed": list(passed),
            "failed": list(failed),
            "not_reported": [t for t in targets if t not in passed and t not in failed],
        },
        "kept_failed": list(kept_failed),
    }


NOT_FOUND = reference(targets=(), failed=(), kept_count=0) | {"found": False}


def outcome(
    final: list[dict] | None,
    ref: dict | None = None,
    solved: bool | None = False,
    basis: str = "hidden_tests",
    exit_status: str | None = "submitted",
    patch_status: str = "present",
) -> dict:
    """An outcome as describe_outcome makes it, with only what summarize reads. final is the
    final patch's files (None: no final patch); its comparison with ref is computed.
    patch_status is the final patch's availability (outcome.get_availability)."""
    comparison = None
    if final is not None and ref is not None and ref["found"]:
        comparison = compare_with_reference(final, ref["files"])
    return {
        "judgement": {"solved": solved, "score": None, "basis": basis},
        "exit_status": exit_status,
        "artifacts": {"final_patch": {"status": patch_status}},
        "patch": None if final is None else {"files": final},
        "reference": ref,
        "reference_comparison": comparison,
    }


def headline_of(summary: dict) -> tuple:
    return summary["category"], summary["headline"], summary["start_step"]


WIDGET = "src/widget.py"
OTHER = "src/other.py"


# --- The rules, top to bottom ---------------------------------------------------------------


def test_rule_1_a_solved_run():
    summary = summarize(outcome([file(WIDGET, hunk(0, 10, 7, (4, "exact")))], solved=True), [], [])

    assert headline_of(summary) == ("solved", "Solved: all hidden tests passed.", None)
    assert summary["start_reason"] is None


def test_rule_1_needs_hidden_tests_not_an_ai_score():
    summary = summarize(outcome(None, solved=True, basis="ai_score"), [], [])

    assert headline_of(summary) == (None, None, None)


@pytest.mark.parametrize(
    "final",
    [[], [file("reproduce.py", hunk(0, 0, 0), scratch=True)]],
    ids=["empty patch", "only a scratch file"],
)
def test_rule_2_no_project_code_changed(final):
    summary = summarize(outcome(final, reference(file(WIDGET, hunk(0, 10, 7)))), [], [])

    assert headline_of(summary) == (
        "no_code_change",
        "The final patch changes no project code.",
        None,
    )


def test_rule_2_needs_a_final_patch():
    """No final patch to read (not fetched, missing, or not a diff): nothing is certain."""
    unparsed = outcome(None) | {"patch": {"files": None, "unparsed": True}}

    assert summarize(outcome(None), [], [])["category"] is None
    assert summarize(unparsed, [], [])["category"] is None


def test_rule_3_other_files_starts_at_the_first_hunks_exact_edit():
    final = [
        file(MEMSET, hunk(0, 40, 7, (9, "exact"), (3, "exact")), hunk(1, 90, 7, (20, "exact"))),
        file("reproduce.py", hunk(0, 0, 0), scratch=True),
    ]
    ref = reference(file(CLI, hunk(0, 14, 12)), file("CHANGELOG.md", hunk(0, 1, 3), ignored=True))

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (
        "other_files",
        f"The final patch changes {MEMSET}; the reference fix changes {CLI}.",
        9,
    )
    assert summary["start_reason"] == (
        f"Matching edit: Step 10 wrote the lines that the final patch adds in {MEMSET} (hunk 1)."
    )


def test_rule_3_names_every_file_and_starts_nowhere_without_an_exact_edit():
    final = [file(WIDGET, hunk(0, 10, 7, (5, "partial"))), file(OTHER, hunk(0, 1, 3))]
    ref = reference(file("a.py", hunk(0, 1, 3)), file("b.py", hunk(0, 1, 3)), file("c.py"))

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (
        "other_files",
        f"The final patch changes {WIDGET} and {OTHER}; "
        "the reference fix changes a.py, b.py and c.py.",
        None,
    )
    assert summary["start_reason"] is None


def test_rule_3_starts_at_the_first_named_file_with_a_hunk():
    """The final patch's first files are one the reference ignores and one with no hunks
    (a binary, mode-only or rename-only change): the start is in the next file's hunk."""
    final = [
        file("CHANGES.rst", hunk(0, 1, 3, (1, "exact"))),
        file(OTHER),
        file(WIDGET, hunk(0, 10, 7, (5, "exact"))),
    ]
    ref = reference(file(CLI, hunk(0, 14, 12)), file("CHANGES.rst", hunk(0, 1, 3), ignored=True))

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (
        "other_files",
        f"The final patch changes {OTHER} and {WIDGET}; the reference fix changes {CLI}.",
        5,
    )
    assert f"in {WIDGET} (hunk 1)" in summary["start_reason"]


def test_rule_3_needs_a_reference_file_that_is_not_ignored():
    final = [file(WIDGET, hunk(0, 10, 7))]
    ref = reference(file("pkg/version.py", hunk(0, 1, 3), ignored=True))

    assert summarize(outcome(final, ref), [], [])["category"] is None


def test_rule_4_other_region_names_the_file_and_the_rounded_distance():
    final = [file(RANGESLIDER, hunk(0, 7, 7, (12, "exact"), (4, "exact")))]
    ref = reference(file(RANGESLIDER, hunk(0, 816, 7)))

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (
        "other_region",
        f"{RANGESLIDER} was changed about 800 lines away from where the reference fix "
        "changes it.",
        12,
    )
    assert summary["start_reason"] == (
        "Matching edit: Step 13 wrote the lines that the final patch adds in "
        f"{RANGESLIDER} (hunk 1)."
    )


def test_rule_4_starts_at_the_hunk_closest_to_the_reference_fix():
    final = [
        file(WIDGET, hunk(0, 10, 7, (30, "exact")), hunk(1, 200, 7, (8, "exact"))),
        file(OTHER, hunk(0, 1, 3, (2, "exact"))),
    ]
    ref = reference(file(WIDGET, hunk(0, 230, 7)), file(OTHER, hunk(0, 500, 7)))

    summary = summarize(outcome(final, ref), [], [])

    # widget.py's second hunk (200-206) is 24 lines from 230; other.py is about 500 away.
    assert headline_of(summary) == (
        "other_region",
        f"{WIDGET} was changed about 24 lines away from where the reference fix changes it.",
        8,
    )


def test_rule_4_skips_a_shared_file_with_no_hunks():
    """A binary, mode-only or rename-only change has no hunks, so no distance."""
    final = [file(WIDGET), file(OTHER, hunk(0, 1, 3, (2, "exact")))]
    ref = reference(file(WIDGET, hunk(0, 10, 7)), file(OTHER, hunk(0, 60, 7)))

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (
        "other_region",
        f"{OTHER} was changed about 57 lines away from where the reference fix changes it.",
        2,
    )


def test_rule_4_has_no_category_when_no_shared_file_has_a_distance():
    final = [file(WIDGET)]
    ref = reference(file(WIDGET, hunk(0, 10, 7)))

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (None, None, None)
    assert [line["text"] for line in summary["evidence"]] == [
        "Target test failed in the hidden tests: t1",
    ]


def test_rule_5_a_kept_test_broke():
    final = [file(WIDGET, hunk(0, 10, 7, (3, "exact"))), file(OTHER, hunk(0, 1, 3, (6, "exact")))]
    ref = reference(
        file(WIDGET, hunk(0, 12, 3)),
        targets=("t1", "t2"),
        passed=("t1", "t2"),
        failed=(),
        kept_failed=("k1", "k2"),
    )

    summary = summarize(outcome(final, ref), [], [])

    assert headline_of(summary) == (
        "kept_test_broke",
        "The target tests pass, but 2 tests that passed before now fail.",
        6,
    )
    assert "src/other.py (hunk 1)" in summary["start_reason"]


def test_rule_5_says_nothing_while_the_kept_tests_are_unknown():
    final = [file(WIDGET, hunk(0, 10, 7, (3, "exact")))]
    ref = reference(file(WIDGET, hunk(0, 12, 3)), passed=("t1",), failed=(), kept_count=None)

    assert headline_of(summarize(outcome(final, ref), [], [])) == (None, None, None)


def test_rule_6_the_change_is_in_place_but_a_target_test_still_fails():
    final = [
        file(CLI, hunk(0, 23, 12, (20, "exact")), hunk(1, 300, 7, (25, "exact"))),
    ]
    ref = reference(file(CLI, hunk(0, 14, 12), hunk(1, 60, 7)))

    summary = summarize(outcome(final, ref), [], [])

    # Only the first hunk overlaps the reference fix, so its edit is where to start.
    assert headline_of(summary) == (
        "target_test_failing",
        "The change is where the reference fix is, but t1 still fails.",
        20,
    )


def test_rule_6_counts_the_other_failed_target_tests():
    final = [file(CLI, hunk(0, 23, 12))]
    ref = reference(file(CLI, hunk(0, 14, 12)), targets=("a", "b", "c"), failed=("a", "b", "c"))

    assert summarize(outcome(final, ref), [], [])["headline"] == (
        "The change is where the reference fix is, but a and 2 other target tests still fail."
    )


def test_a_final_patch_cut_short_has_no_category_but_keeps_its_evidence():
    final = [file(MEMSET, hunk(0, 40, 7, (5, "exact")))]
    ref = reference(file(CLI, hunk(0, 14, 12)))

    summary = summarize(outcome(final, ref, patch_status="truncated"), [], [])

    assert headline_of(summary) == (None, None, None)
    assert summary["start_reason"] is None
    assert [line["text"] for line in summary["evidence"]] == [
        "Target test failed in the hidden tests: t1",
        f"The final patch's hunk 1 in {MEMSET} matches the edit at Step 6.",
        "The final patch was cut short, so it may change more than shown.",
        f"{CLI} doesn't appear in any recorded output of the run.",
    ]


def test_a_solved_run_is_solved_even_with_its_final_patch_cut_short():
    solved = outcome([file(WIDGET, hunk(0, 10, 7))], solved=True, patch_status="truncated")

    assert headline_of(summarize(solved, [], []))[0] == "solved"


def test_overlapping_without_a_failed_test_has_no_category():
    final = [file(CLI, hunk(0, 23, 12, (1, "exact")))]
    ref = reference(file(CLI, hunk(0, 14, 12)), failed=())  # the target test isn't reported

    assert headline_of(summarize(outcome(final, ref), [], [])) == (None, None, None)


@pytest.mark.parametrize("ref", [None, NOT_FOUND], ids=["no reference", "not found"])
def test_without_a_reference_fix_a_failed_run_has_no_category(ref):
    final = [file(WIDGET, hunk(0, 10, 7))]

    assert summarize(outcome(final, ref), [], [])["category"] is None


@pytest.mark.parametrize(("lines", "text"), [
    (1, "about 1 line"), (7, "about 7 lines"), (99, "about 99 lines"),
    (803, "about 800 lines"), (1234, "about 1200 lines"),
])
def test_distances_are_rounded_to_two_significant_digits(lines, text):
    assert about(lines) == text


# --- Evidence -------------------------------------------------------------------------------


def step(kind: str, command: str = "", output: str | None = "", result: str = "success") -> dict:
    return {"kind": kind, "command": command, "output": output, "result": result}


def numbered(*steps: dict) -> list[dict]:
    return [{"position": i, **s} for i, s in enumerate(steps)]


FLAGS = [
    {"id": 1, "detector": "rejected_edits", "step_positions": [4, 5, 6],
     "summary": "The editor rejected 3 edit attempts.", "verdict": None},
    {"id": 2, "detector": "error_streak", "step_positions": [7, 8, 9],
     "summary": "Steps 8 to 10 failed one after another.", "verdict": "rejected"},
    {"id": 3, "detector": "error_cascade", "step_positions": [10, 12],
     "summary": "An error came back.", "verdict": "confirmed"},
]


def test_the_evidence_lists_each_true_line_in_order():
    final = [
        file(WIDGET, hunk(0, 10, 7, (3, "exact"), (1, "exact")), hunk(1, 90, 3, (2, "partial"))),
        file("reproduce.py", hunk(0, 0, 0), scratch=True),
    ]
    ref = reference(
        file(CLI, hunk(0, 14, 12)), targets=("t1", "t2"), passed=("t2",), failed=("t1",)
    )
    steps = numbered(
        step("command", "find_file cli.py", "Found 1 matches:\n/repo/lexicon/cli.py\n"),
        step("command", "open lexicon/cli.py", "[File: /repo/lexicon/cli.py (90 lines total)]"),
    )

    summary = summarize(outcome(final, ref, exit_status="submitted (exit_context)"), steps, FLAGS)

    assert summary["evidence"] == [
        {"text": "Target test failed in the hidden tests: t1", "steps": [], "hunk": None,
         "test": "t1"},
        {"text": f"The final patch's hunk 1 in {WIDGET} matches the edit at Step 4.",
         "steps": [3], "hunk": {"path": WIDGET, "index": 0}, "test": None},
        {"text": f"{CLI} was shown at Step 1 and opened at Step 2 but never edited with "
                 "the editor.",
         "steps": [0, 1], "hunk": None, "test": None},
        {"text": "Failure flag: The editor rejected 3 edit attempts.", "steps": [4, 5, 6],
         "hunk": None, "test": None},
        {"text": "Failure flag: An error came back.", "steps": [10, 12], "hunk": None,
         "test": None},
        {"text": "The run was cut off because its history got too long.", "steps": [],
         "hunk": None, "test": None},
        {"text": "The final patch also adds reproduce.py.", "steps": [], "hunk": None,
         "test": None},
    ]


def reference_file_lines(
    steps: list[dict], patch_status: str = "present"
) -> list[tuple[str, list[int]]]:
    """The evidence lines about reference files the final patch doesn't change."""
    final = [file(MEMSET, hunk(0, 40, 7))]
    ref = reference(
        file(CLI, hunk(0, 14, 12)),
        file("docs/usage.md", hunk(0, 1, 3), ignored=True),
        failed=(),
    )
    summary = summarize(outcome(final, ref, patch_status=patch_status), numbered(*steps), [])
    return [
        (line["text"], line["steps"])
        for line in summary["evidence"]
        if line["text"] != "The final patch was cut short, so it may change more than shown."
    ]


def test_a_reference_file_shown_but_never_opened():
    assert reference_file_lines([
        step("command", "ls", "README.md"),
        step("command", "grep -rn main", "./lexicon/cli.py:12:def main():\nmycli.py:1:x"),
    ]) == [(f"{CLI} was shown at Step 2 and never opened.", [1])]


def test_a_reference_file_opened_where_it_was_first_shown():
    assert reference_file_lines([
        step("command", "open lexicon/cli.py", "[File: /lexicon/lexicon/cli.py (90 lines total)]"),
    ]) == [(f"{CLI} was opened at Step 1 but never edited with the editor.", [0])]


def test_a_reference_file_that_no_output_shows():
    """A path that only ends like the file's, such as mylexicon/cli.py, isn't the file."""
    assert reference_file_lines([
        step("command", "ls", "/repo/mylexicon/cli.py\nlexicon/cli.pyc"),
    ]) == [(f"{CLI} doesn't appear in any recorded output of the run.", [])]


def test_a_reference_file_changed_but_left_out_of_the_final_patch():
    header = "[File: /repo/lexicon/cli.py (90 lines total)]"
    assert reference_file_lines([
        step("command", "open lexicon/cli.py", header),
        step("edit", "edit 1:1\nx = 1\nend_of_edit", header + "\nFile updated."),
        step("edit", "edit 1:1\nx = 2\nend_of_edit", None, result="unknown"),
    ]) == [(f"{CLI} was changed at Step 2, but the final patch doesn't change it.", [1])]


def test_a_reference_file_edited_only_without_a_recorded_output():
    header = "[File: /repo/lexicon/cli.py (90 lines total)]"
    assert reference_file_lines([
        step("command", "open lexicon/cli.py", header),
        step("edit", "edit 1:1\nx = 2\nend_of_edit", None, result="unknown"),
    ]) == [
        (f"{CLI} was edited at Step 2 with no recorded output; "
         "the final patch doesn't change it.", [1]),
    ]


def test_a_reference_file_edited_with_an_output_but_no_known_result():
    """An output without "File updated" (and no syntax error) is a recorded output whose
    result isn't known."""
    header = "[File: /repo/lexicon/cli.py (90 lines total)]"
    assert reference_file_lines([
        step("command", "open lexicon/cli.py", header),
        step("edit", "edit 1:1\nx = 2\nend_of_edit", "Usage: edit <start_line>:<end_line>",
             result="unknown"),
    ]) == [
        (f"{CLI} was edited at Step 2 but its result isn't known; "
         "the final patch doesn't change it.", [1]),
    ]


def test_a_failed_create_of_a_reference_file_is_not_a_change():
    header = "[File: /repo/lexicon/cli.py (90 lines total)]"
    assert reference_file_lines([
        step("function_call", "create lexicon/cli.py", header + "\nError: File already exists",
             result="error"),
    ]) == [(f"{CLI} was opened at Step 1 but never edited with the editor.", [0])]


def test_a_successful_create_of_a_reference_file_is_a_change():
    header = "[File: /repo/lexicon/cli.py (1 lines total)]"
    assert reference_file_lines([
        step("function_call", "create lexicon/cli.py", header + "\n1:"),
    ]) == [(f"{CLI} was changed at Step 1, but the final patch doesn't change it.", [0])]


@pytest.mark.parametrize(
    "steps",
    [
        [step("command", "open lexicon/cli.py", "[File: /repo/lexicon/cli.py (90 lines total)]"),
         step("edit", "edit 1:1\nx = 1\nend_of_edit",
              "[File: /repo/lexicon/cli.py (90 lines total)]\nFile updated.")],
        [step("command", "open lexicon/cli.py", "[File: /repo/lexicon/cli.py (90 lines total)]"),
         step("edit", "edit 1:1\nx = 2\nend_of_edit", None, result="unknown")],
    ],
    ids=["applied edit", "edit with no recorded output"],
)
def test_a_cut_short_final_patch_never_says_it_leaves_a_reference_file_out(steps):
    """The changed file may be in the patch's missing part."""
    assert reference_file_lines(steps, patch_status="truncated") == []


def test_a_cut_short_final_patch_keeps_the_lines_about_unchanged_reference_files():
    assert reference_file_lines(
        [step("command", "open lexicon/cli.py", "[File: /repo/lexicon/cli.py (90 lines total)]")],
        patch_status="truncated",
    ) == [(f"{CLI} was opened at Step 1 but never edited with the editor.", [0])]


def flag(id: int, detector: str, positions: list[int], verdict: str | None = None) -> dict:
    return {"id": id, "detector": detector, "step_positions": positions,
            "summary": f"{detector} {positions}", "verdict": verdict}


@pytest.mark.parametrize("parent", ["rejected_edits", "error_cascade"])
def test_an_error_streak_inside_a_listed_flag_is_folded_into_it(parent):
    flags = [flag(1, parent, [2, 3, 4, 5, 9]), flag(2, "error_streak", [3, 4, 5])]

    evidence = summarize(outcome(None), [], flags)["evidence"]

    assert [line["text"] for line in evidence] == [f"Failure flag: {parent} [2, 3, 4, 5, 9]"]


@pytest.mark.parametrize(
    "flags",
    [
        [flag(1, "rejected_edits", [3, 4, 5]), flag(2, "error_streak", [3, 4, 5, 6])],
        [flag(1, "rejected_edits", [3, 4, 5], "rejected"), flag(2, "error_streak", [3, 4, 5])],
        [flag(1, "error_streak", [0, 1, 2]), flag(2, "error_streak", [0, 1, 2, 3])],
    ],
    ids=["a step outside it", "it was rejected", "inside another streak"],
)
def test_an_error_streak_not_inside_a_listed_flag_stays(flags):
    evidence = summarize(outcome(None), [], flags)["evidence"]

    assert [line["steps"] for line in evidence] == [
        f["step_positions"] for f in flags if f["verdict"] != "rejected"
    ]


def test_flags_that_could_not_be_read_are_named():
    evidence = summarize(outcome(None), [], None)["evidence"]

    assert [line["text"] for line in evidence] == ["The run's failure flags couldn't be read."]


def test_a_swe_chat_run_has_only_its_flags_as_evidence():
    swe_chat = outcome(None, solved=True, basis="ai_score", exit_status=None)

    summary = summarize(swe_chat, [], FLAGS)

    assert headline_of(summary) == (None, None, None)
    assert [line["text"] for line in summary["evidence"]] == [
        "Failure flag: The editor rejected 3 edit attempts.",
        "Failure flag: An error came back.",
    ]


# --- Through GET /api/runs/{id}/outcome ------------------------------------------------------


def summary_of(database: dict, run_id: int) -> dict:
    response = client.get(f"/api/runs/{run_id}/outcome")
    assert response.status_code == 200
    return response.json()["summary"]


def test_row_1001_changed_rangeslider_py_about_800_lines_from_the_reference_fix(database):
    summary = summary_of(database, store(database, "1001"))
    texts = [line["text"] for line in summary["evidence"]]

    assert headline_of(summary) == (
        "other_region",
        f"{RANGESLIDER} was changed about 800 lines away from where the reference fix "
        "changes it.",
        12,
    )
    assert summary["start_reason"].startswith("Matching edit: Step 13 wrote")
    assert summary["evidence"][0]["test"] == (
        "test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range"
    )
    assert summary["evidence"][1] == {
        "text": f"The final patch's hunk 1 in {RANGESLIDER} matches the edit at Step 13.",
        "steps": [12], "hunk": {"path": RANGESLIDER, "index": 0}, "test": None,
    }
    # The error streak on Steps 16 to 35 lies inside the rejected-edits flag, so it is
    # folded into it, as the Flags panel does: one line for those steps, not two.
    [flag_line] = [line for line in summary["evidence"] if line["text"].startswith("Failure flag")]
    assert "The editor rejected 20 edit attempts" in flag_line["text"]
    assert flag_line["steps"] == list(range(15, 35))  # Steps 16 to 35
    assert texts[-2:] == [
        "The run was cut off because its history got too long.",
        "The final patch also adds reproduce.py.",
    ]


def test_row_1000_is_solved(database):
    run_id = store(database, "1000")
    database["runs"][run_id]["solved"] = True  # its target in the dataset

    assert headline_of(summary_of(database, run_id)) == (
        "solved", "Solved: all hidden tests passed.", None,
    )


@pytest.mark.parametrize("row", ["0", "1", "2"])
def test_rows_0_to_2_changed_other_files_than_the_reference_fix(database, row):
    summary = summary_of(database, store(database, row))

    assert summary["category"] == "other_files"
    assert summary["headline"] == (
        f"The final patch changes {MEMSET}; the reference fix changes {CLI}."
    )
    assert len([line for line in summary["evidence"] if line["test"]]) == 5


def test_a_rejected_flag_is_left_out_of_the_evidence(database):
    run_id = store(database, "1001")
    summary_of(database, run_id)  # stores the run's flags
    for flag in database["flags"][run_id]:
        flag["verdict"] = "rejected"

    evidence = summary_of(database, run_id)["evidence"]

    assert not [line for line in evidence if line["text"].startswith("Failure flag")]


def test_a_failing_detector_leaves_the_outcome_shown_and_says_so(database, monkeypatch):
    def broken_detectors(steps: list[dict], task: str = "") -> list:
        raise ValueError("a detector failed")

    monkeypatch.setattr(flags, "find_flags", broken_detectors)

    summary = summary_of(database, store(database, "1001"))

    assert summary["category"] == "other_region"
    texts = [line["text"] for line in summary["evidence"]]
    assert not [text for text in texts if text.startswith("Failure flag")]
    assert "The run's failure flags couldn't be read." in texts


def test_a_database_down_while_saving_flags_still_answers_503(database, monkeypatch):
    run_id = store(database, "1001")

    def database_down(run_id: int, findings: list) -> None:
        raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(db, "save_flags", database_down)

    assert client.get(f"/api/runs/{run_id}/outcome").status_code == 503


def failed_commands() -> list[dict]:
    """Three failed commands in a row, as db.get_steps returns them: an error streak."""
    return [
        {"position": i, "kind": "command", "text": None, "command": "pytest",
         "output": "boom", "is_error": True}
        for i in range(3)
    ]


def test_a_run_without_a_reference_fix_has_no_category_and_cites_its_flags(database):
    """Hugging Face is down in the tests, so the task's reference fix isn't found."""
    database["runs"][7] = stored_run(7, exit_status="submitted", generated_patch=None)
    database["steps"][7] = failed_commands()

    summary = summary_of(database, 7)

    assert headline_of(summary) == (None, None, None)
    assert [line["text"] for line in summary["evidence"]] == [
        "Failure flag: Steps 1 to 3 failed one after another (3 errors in a row)",
    ]


def test_a_swe_chat_run_has_no_category_and_cites_its_flags(database):
    database["runs"][9] = stored_run(9, source="swe-chat", exit_status=None)
    database["steps"][9] = failed_commands()

    summary = summary_of(database, 9)

    assert headline_of(summary) == (None, None, None)
    assert summary["evidence"] == [
        {"text": "Failure flag: Steps 1 to 3 failed one after another (3 errors in a row)",
         "steps": [0, 1, 2], "hunk": None, "test": None},
    ]
