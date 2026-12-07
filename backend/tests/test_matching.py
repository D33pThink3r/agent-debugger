"""Matching edits and the distance to the reference fix (A4, matching.py), and how GET
/api/runs/{id}/outcome shows them.

The steps of nebius rows 1000, 1001, 0, 1 and 2 are the real ones, with their outputs cut
to the lines the file rules read (fixtures/nebius-edit-steps.json), as are their final
patches and the tasks' reference fixes (see test_reference.py).
"""

import json
from pathlib import Path

import pytest

from conftest import client, stored_run
from matching import add_matching_edits, compare_with_reference
from patches import parse_patch
from result import SYNTAX_ERROR

FIXTURES = Path(__file__).parent / "fixtures"
RUNS = json.loads((FIXTURES / "nebius-edit-steps.json").read_text(encoding="utf-8"))["runs"]
TASKS = json.loads((FIXTURES / "swe-bench-extra-tasks.json").read_text(encoding="utf-8"))
ARTIFACTS = {
    **json.loads((FIXTURES / "pygame-menu-357-artifacts.json").read_text(encoding="utf-8")),
    **json.loads((FIXTURES / "lexicon-336-artifacts.json").read_text(encoding="utf-8")),
}
RANGESLIDER = "pygame_menu/widgets/widget/rangeslider.py"
MEMSET = "lexicon/providers/memset.py"
CLI = "lexicon/cli.py"
UPDATED = "File updated. Please review the changes and make sure they are correct."


# --- Hand-made runs ------------------------------------------------------------------------


def header(path: str) -> str:
    return f"[File: {path} (100 lines total)]"


def edit(path: str | None, new_lines: list[str], output: str | None = UPDATED) -> dict:
    """An edit step on `path` (shown in its output's header; None: the open file)."""
    shown = header(path) + "\n" if path is not None and output is not None else ""
    return {
        "kind": "edit",
        "command": "\n".join(["edit 1:2", *new_lines, "end_of_edit"]),
        "output": None if output is None else shown + output,
    }


def command(text: str, output: str = "") -> dict:
    return {"kind": "command", "command": text, "output": output}


def positioned(*steps: dict) -> list[dict]:
    return [{"position": i, **s, "is_error": None} for i, s in enumerate(steps)]


def diff(path: str, *hunks: str, new: bool = False) -> str:
    old = "/dev/null" if new else f"a/{path}"
    mode = "new file mode 100644\n" if new else ""
    return f"diff --git a/{path} b/{path}\n{mode}--- {old}\n+++ b/{path}\n" + "".join(hunks)


def matched(patch: str, steps: list[dict]) -> list[dict]:
    files = parse_patch(patch)
    add_matching_edits(files, steps)
    return files


def positions_and_matches(hunk: dict) -> list[tuple[int, str]]:
    return [(c["position"], c["match"]) for c in hunk["matching_edits"]]


HUNK = (
    "@@ -10,3 +10,6 @@ def draw(self):\n"
    "     a = 1\n"
    "-    b = 2\n"
    "+    b = clamp(2)\n"
    "+    c = 3\n"
    "+\n"
    "+    )\n"
    "     return a\n"
)


def test_the_same_snippet_written_by_two_edits_lists_both_latest_first():
    steps = positioned(
        edit("/repo/src/widget.py", ["    b = clamp(2)", "    c = 3"]),
        command("python reproduce.py"),
        edit("/repo/src/widget.py", ["  b = clamp(2)  ", "    x = 0", "    c = 3"]),
    )
    [file] = matched(diff("src/widget.py", HUNK), steps)
    [hunk] = file["hunks"]

    assert positions_and_matches(hunk) == [(2, "exact"), (0, "exact")]
    assert hunk["matching_edits"][0]["reason"] == (
        "All 2 added lines of the hunk appear in this edit, in order"
    )
    assert hunk["rejected_attempts"] == []


def test_blank_and_punctuation_lines_are_not_needed_for_a_match():
    steps = positioned(edit("/repo/src/widget.py", ["b = clamp(2)", "c = 3"]))
    [file] = matched(diff("src/widget.py", HUNK), steps)

    assert positions_and_matches(file["hunks"][0]) == [(0, "exact")]


def test_matches_are_sorted_exact_then_partial_then_other_applied():
    steps = positioned(
        edit("/repo/src/widget.py", ["    c = 3", "    b = clamp(2)"]),  # out of order
        edit("/repo/src/widget.py", ["    b = clamp(2)", "    c = 3"]),
        edit("/repo/src/widget.py", ["    c = 3"]),  # half
        edit("/repo/src/widget.py", ["    z = 9"]),
    )
    [file] = matched(diff("src/widget.py", HUNK), steps)
    candidates = file["hunks"][0]["matching_edits"]

    assert [(c["position"], c["match"]) for c in candidates] == [
        (1, "exact"),
        (2, "partial"),
        (0, "partial"),
        (3, "other_applied"),
    ]
    assert candidates[1]["reason"] == "1 of 2 added lines appears in this edit"
    assert candidates[3]["reason"] == (
        "This edit changed the same file, but none of the hunk's 2 added lines appear in it"
    )


def test_rejected_and_unknown_edits_are_rejected_attempts_not_candidates():
    steps = positioned(
        {"kind": "function_call", "command": "open src/widget.py", "output": header("/repo/src/widget.py")},
        edit(None, ["    b = clamp(2)", "    c = 3"], output=SYNTAX_ERROR),
        edit(None, ["    b = clamp(2)", "    c = 3"], output=None),
        edit(None, ["    b = clamp(2)", "    c = 3"]),
    )
    [file] = matched(diff("src/widget.py", HUNK), steps)
    [hunk] = file["hunks"]

    assert positions_and_matches(hunk) == [(3, "exact")]
    assert hunk["rejected_attempts"] == [
        {"position": 1, "result": "rejected"},
        {"position": 2, "result": "outcome_unknown"},
    ]


def test_two_files_sharing_a_name_in_different_folders_are_told_apart():
    added = "@@ -1,1 +1,1 @@\n-x = 0\n+x = {}\n"
    patch = diff("a/util.py", added.format(1)) + diff("b/util.py", added.format(2))
    steps = positioned(
        edit("/repo/a/util.py", ["x = 1"]),
        edit("/repo/b/util.py", ["x = 2"]),
        edit("/repo/b/util.py", ["x = 1"]),
    )
    a, b = matched(patch, steps)

    assert positions_and_matches(a["hunks"][0]) == [(0, "exact")]
    assert positions_and_matches(b["hunks"][0]) == [(1, "exact"), (2, "other_applied")]


def test_a_file_at_the_root_and_one_in_a_folder_with_the_same_name():
    added = "@@ -1,1 +1,1 @@\n-x = 0\n+x = {}\n"
    patch = diff("util.py", added.format(1)) + diff("src/util.py", added.format(2))
    steps = positioned(edit("/repo/util.py", ["x = 1"]), edit("/repo/src/util.py", ["x = 2"]))
    root, nested = matched(patch, steps)

    assert positions_and_matches(root["hunks"][0]) == [(0, "exact")]
    assert positions_and_matches(nested["hunks"][0]) == [(1, "exact")]


def test_a_hunk_that_only_removes_lines_is_matched_by_file_only():
    removed = "@@ -5,3 +5,2 @@\n a = 1\n-assert 0 <= d <= 1\n b = 2\n"
    steps = positioned(edit("/repo/src/widget.py", ["a = 1"]), edit("/repo/src/widget.py", ["c"]))
    [file] = matched(diff("src/widget.py", removed), steps)

    assert file["hunks"][0]["matching_edits"] == [
        {
            "position": position,
            "match": "other_applied",
            "reason": "This hunk only removes lines; matched by file only",
        }
        for position in (1, 0)
    ]


def test_an_applied_edit_whose_command_cant_be_read_is_matched_by_file_only():
    unreadable = {**edit("/repo/src/widget.py", []), "command": "edit 1:2 extra\n    b = clamp(2)"}
    [file] = matched(diff("src/widget.py", HUNK), positioned(unreadable))

    assert file["hunks"][0]["matching_edits"] == [
        {
            "position": 0,
            "match": "other_applied",
            "reason": "This edit's command couldn't be read; matched by file only",
        }
    ]


def test_a_file_changed_only_by_a_shell_command_has_no_candidates():
    steps = positioned(
        command("sed -i 's/b = 2/b = clamp(2)/' src/widget.py"),
        command("cat src/widget.py", "    b = clamp(2)"),
    )
    [file] = matched(diff("src/widget.py", HUNK), steps)

    assert file["hunks"][0]["matching_edits"] == []
    assert file["hunks"][0]["rejected_attempts"] == []


def test_a_scratch_files_hunks_are_not_matched():
    patch = diff("reproduce.py", "@@ -0,0 +1,1 @@\n+print(1)\n", new=True)
    steps = positioned(edit("/repo/reproduce.py", ["print(1)"]))
    [file] = matched(patch, steps)

    assert file["scratch"]
    assert file["hunks"][0]["matching_edits"] is None
    assert file["hunks"][0]["rejected_attempts"] is None


# --- Distance to the reference fix -----------------------------------------------------------


def patch_file(path: str, *ranges: tuple[int, int], scratch=False, ignored=False) -> dict:
    """A parsed patch file whose hunks cover these (old_start, old_lines)."""
    return {
        "path": path,
        "scratch": scratch,
        "ignored": ignored,
        "hunks": [{"old_start": start, "old_lines": lines} for start, lines in ranges],
    }


def test_files_in_both_patches_are_measured_by_their_closest_hunks():
    final = [patch_file("src/a.py", (7, 7), (300, 5)), patch_file("src/b.py", (10, 4))]
    reference = [patch_file("src/a.py", (290, 7)), patch_file("src/b.py", (13, 3))]

    assert compare_with_reference(final, reference)["files"] == [
        # 300–304 against 290–296: 4 lines apart.
        {"path": "src/a.py", "in_final_patch": True, "in_reference": True,
         "overlaps": False, "distance_lines": 4},
        # 10–13 against 13–15: line 13 is in both.
        {"path": "src/b.py", "in_final_patch": True, "in_reference": True,
         "overlaps": True, "distance_lines": 0},
    ]


def test_a_hunk_that_only_inserts_lines_covers_the_line_it_starts_at():
    final = [patch_file("a.py", (20, 0))]

    assert compare_with_reference(final, [patch_file("a.py", (18, 3))])["files"][0][
        "overlaps"
    ]
    assert compare_with_reference(final, [patch_file("a.py", (21, 3))])["files"][0][
        "distance_lines"
    ] == 1


def test_scratch_and_ignored_files_are_left_out():
    final = [
        patch_file("lib/core.py", (5, 3)),
        patch_file("reproduce.py", (0, 0), scratch=True),
        patch_file("lib/version.py", (1, 1)),
    ]
    reference = [patch_file("lib/version.py", (1, 1), ignored=True), patch_file("lib/cli.py", (14, 12))]

    assert compare_with_reference(final, reference)["files"] == [
        {"path": "lib/core.py", "in_final_patch": True, "in_reference": False,
         "overlaps": False, "distance_lines": None},
        {"path": "lib/cli.py", "in_final_patch": False, "in_reference": True,
         "overlaps": False, "distance_lines": None},
    ]


# --- Rows 1000, 1001, 0, 1 and 2 through GET /api/runs/{id}/outcome ------------------------


def store(database: dict, row: str) -> int:
    """Store a fixture row as a run with its steps and its task's reference fix, and return
    its id (run ids start at 1, so row 0 can't be its own id)."""
    run_id = 5000 + int(row)
    instance_id = RUNS[row]["instance_id"]
    task = TASKS[instance_id]
    database["runs"][run_id] = stored_run(
        run_id,
        nebius_row=int(row),
        instance_id=instance_id,
        generated_patch=ARTIFACTS[row]["generated_patch"],
        eval_logs=ARTIFACTS[row]["eval_logs"],
    )
    database["steps"][run_id] = positioned(*RUNS[row]["steps"])
    database["tasks"][instance_id] = {
        "instance_id": instance_id,
        "found": True,
        "reference_patch": task["patch"],
        "test_patch": task["test_patch"],
        "fail_to_pass": task["FAIL_TO_PASS"],
        "pass_to_pass": task["PASS_TO_PASS"],
    }
    return run_id


def outcome_of(database: dict, row: str) -> dict:
    response = client.get(f"/api/runs/{store(database, row)}/outcome")
    assert response.status_code == 200
    return response.json()


def hunks_of(body: dict, path: str) -> list[dict]:
    [file] = [f for f in body["patch"]["files"] if f["path"] == path]
    return file["hunks"]


def test_row_1001_step_13_wrote_the_hunk_far_from_the_reference_fix(database):
    body = outcome_of(database, "1001")
    [hunk] = hunks_of(body, RANGESLIDER)

    assert hunk["matching_edits"] == [
        {"position": 12, "match": "exact", "reason": "The hunk's 1 added line appears in this edit"}
    ]
    assert hunk["rejected_attempts"] == [
        *({"position": p, "result": "rejected"} for p in range(15, 35)),
        {"position": 35, "result": "outcome_unknown"},
    ]
    assert body["reference_comparison"] == {
        "files": [
            {"path": RANGESLIDER, "in_final_patch": True, "in_reference": True,
             "overlaps": False, "distance_lines": 803},
        ]
    }
    # reproduce.py is a scratch file: neither matched nor compared.
    [scratch] = hunks_of(body, "reproduce.py")
    assert scratch["matching_edits"] is None


def test_row_1000_step_9_wrote_the_hunk_where_the_reference_fix_is(database):
    body = outcome_of(database, "1000")
    [hunk] = hunks_of(body, RANGESLIDER)

    assert [(c["position"], c["match"]) for c in hunk["matching_edits"]] == [(8, "exact")]
    assert hunk["rejected_attempts"] == []
    # The reference's version bump (pygame_menu/version.py) is ignored, so it isn't listed.
    assert body["reference_comparison"] == {
        "files": [
            {"path": RANGESLIDER, "in_final_patch": True, "in_reference": True,
             "overlaps": True, "distance_lines": 0},
        ]
    }


@pytest.mark.parametrize("row", ["0", "1", "2"])
def test_rows_0_to_2_change_memset_py_and_the_reference_fix_changes_cli_py(database, row):
    body = outcome_of(database, row)

    assert body["reference_comparison"] == {
        "files": [
            {"path": MEMSET, "in_final_patch": True, "in_reference": False,
             "overlaps": False, "distance_lines": None},
            {"path": CLI, "in_final_patch": False, "in_reference": True,
             "overlaps": False, "distance_lines": None},
        ]
    }


def test_row_1_step_8_wrote_its_hunk(database):
    [hunk] = hunks_of(outcome_of(database, "1"), MEMSET)

    assert [(c["position"], c["match"]) for c in hunk["matching_edits"]] == [(7, "exact")]


# --- When there is nothing to match or compare ---------------------------------------------


def test_without_a_reference_fix_nothing_is_compared_but_edits_are_matched(database):
    """Hugging Face is down in the tests, so the task's reference fix isn't found."""
    database["runs"][7] = stored_run(
        7, generated_patch=diff("src/widget.py", HUNK), eval_logs=None
    )
    database["steps"][7] = positioned(edit("/repo/src/widget.py", ["b = clamp(2)", "c = 3"]))
    body = client.get("/api/runs/7/outcome").json()

    assert body["reference"] is None
    assert body["reference_comparison"] is None
    assert [c["position"] for c in body["patch"]["files"][0]["hunks"][0]["matching_edits"]] == [0]


def test_a_reference_fix_not_found_is_not_compared(database):
    database["runs"][8] = stored_run(8)
    database["tasks"]["task-8"] = {
        "instance_id": "task-8", "found": False, "reference_patch": None,
        "test_patch": None, "fail_to_pass": None, "pass_to_pass": None,
    }

    assert client.get("/api/runs/8/outcome").json()["reference_comparison"] is None


def test_an_empty_final_patch_leaves_every_reference_file_only_in_the_reference(database):
    run_id = store(database, "1001")
    database["runs"][run_id]["generated_patch"] = "  \n"
    body = client.get(f"/api/runs/{run_id}/outcome").json()

    assert body["patch"] == {"files": []}
    assert body["reference_comparison"]["files"] == [
        {"path": RANGESLIDER, "in_final_patch": False, "in_reference": True,
         "overlaps": False, "distance_lines": None},
    ]


def test_a_swe_chat_run_has_no_matching_or_comparison(database):
    database["runs"][9] = stored_run(9, source="swe-chat")
    body = client.get("/api/runs/9/outcome").json()

    assert (body["patch"], body["reference_comparison"]) == (None, None)

