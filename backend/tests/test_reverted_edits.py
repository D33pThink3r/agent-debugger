"""The reverted edit detector (#25), through the detector registry."""

import pytest

from file_views import applied_edits
from flags import Finding, find_flags
from parse import get_kind
from result import SYNTAX_ERROR, get_result

PATH = "/repo/app.py"


def view(lines: list[str], total: int | None = None, start: int = 1, path: str = PATH) -> str:
    """A file view as SWE-agent prints it, lines `start` onwards."""
    total = len(lines) if total is None else total
    numbered = [f"{start + i}:{line}" for i, line in enumerate(lines)]
    return "\n".join([f"[File: {path} ({total} lines total)]", *numbered])


def edit(range_: str, new_lines: list[str]) -> str:
    return "\n".join([f"edit {range_}", *new_lines, "end_of_edit"])


def applied(file_lines: list[str], path: str = PATH) -> str:
    """An applied edit's output: the file after the edit, then "File updated"."""
    return view(file_lines, path=path) + "\nFile updated. Please review the changes."


def steps(*records: tuple[str, str | None]) -> list[dict]:
    return [
        {
            "position": position,
            "kind": get_kind(command),
            "text": "",
            "command": command,
            "output": output,
            "is_error": None,
            "result": get_result(get_kind(command), output),
        }
        for position, (command, output) in enumerate(records)
    ]


def reverted(run: list[dict]) -> list[Finding]:
    return [flag for flag in find_flags(run) if flag.detector == "reverted_edit"]


def test_an_edit_that_puts_back_the_replaced_lines_is_flagged_with_both_steps():
    run = steps(
        (f"open {PATH}", view(["a", "x = 1", "b"])),
        (edit("2:2", ["x = 2"]), applied(["a", "x = 2", "b"])),
        ("python app.py", "2"),
        (edit("2:2", ["x = 1"]), applied(["a", "x = 1", "b"])),
    )
    assert reverted(run) == [
        Finding("reverted_edit", [1, 3], f"Step 4 put back the lines Step 2 replaced in {PATH}")
    ]


def test_lines_moved_by_an_edit_in_between_still_count():
    # Step 3 inserts two lines above, so the revert works on line 4, not line 2.
    run = steps(
        (f"open {PATH}", view(["a", "x = 1", "b"])),
        (edit("2:2", ["x = 2"]), applied(["a", "x = 2", "b"])),
        (edit("1:1", ["a", "c", "d"]), applied(["a", "c", "d", "x = 2", "b"])),
        (edit("4:4", ["x = 1"]), applied(["a", "c", "d", "x = 1", "b"])),
    )
    assert [f.step_positions for f in reverted(run)] == [[1, 3]]


def test_an_edit_that_writes_something_else_is_not_a_revert():
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        (edit("1:1", ["x = 3"]), applied(["x = 3"])),
    )
    assert reverted(run) == []


def test_unknown_old_lines_give_no_flag():
    # The file was never printed before the first edit, so its old lines are unknown.
    run = steps(
        (edit("2:2", ["x = 2"]), applied(["a", "x = 2", "b"])),
        (edit("2:2", ["x = 1"]), applied(["a", "x = 1", "b"])),
    )
    assert reverted(run) == []


def test_lines_outside_the_printed_window_are_unknown():
    run = steps(
        (f"open {PATH}", view(["a"], total=200)),
        (edit("150:150", ["x = 2"]), applied(["a"], path=PATH)),
        (edit("150:150", ["x = 1"]), applied(["a"], path=PATH)),
    )
    assert reverted(run) == []


def test_a_command_that_may_change_the_file_makes_its_lines_unknown():
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        ("sed -i 's/2/3/' app.py", ""),
        (edit("1:1", ["x = 1"]), "File updated. Please review the changes."),
    )
    assert reverted(run) == []


@pytest.mark.parametrize(
    "between", ["python app.py", "pytest tests -k app", "cat app.py", "git status"]
)
def test_a_command_that_changes_no_file_keeps_the_lines_known(between: str):
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), "File updated. Please review the changes."),
        (between, ""),
        (edit("1:1", ["x = 1"]), "File updated. Please review the changes."),
    )
    assert [f.step_positions for f in reverted(run)] == [[1, 3]]


def test_a_revert_of_a_revert_is_a_flag_of_its_own():
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        (edit("1:1", ["x = 1"]), applied(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
    )
    assert [f.step_positions for f in reverted(run)] == [[1, 2], [2, 3]]


def test_trailing_spaces_dont_count_but_indentation_does():
    trailing = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        (edit("1:1", ["x = 1   "]), applied(["x = 1   "])),
    )
    assert len(reverted(trailing)) == 1

    indented = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        (edit("1:1", ["    x = 1"]), applied(["    x = 1"])),
    )
    assert reverted(indented) == []


def test_rejected_edits_and_edits_with_no_output_are_not_reverts():
    rejected_output = "\n".join(
        [
            SYNTAX_ERROR,
            view(["x = 1"]),
            "This is the original code before your edit",
            view(["x = 2"]),
        ]
    )
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        (edit("1:1", ["x = 1"]), rejected_output),
        (edit("1:1", ["x = 1"]), None),
    )
    assert reverted(run) == []


def test_an_edit_that_changed_nothing_has_nothing_to_put_back():
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 1"]), applied(["x = 1"])),
        (edit("1:1", ["x = 1"]), applied(["x = 1"])),
    )
    assert reverted(run) == []


def test_edits_on_different_files_are_not_paired():
    other = "/repo/other.py"
    run = steps(
        (f"open {PATH}", view(["x = 1"])),
        (edit("1:1", ["x = 2"]), applied(["x = 2"])),
        (f"open {other}", view(["x = 2"], path=other)),
        (edit("1:1", ["x = 1"]), applied(["x = 1"], path=other)),
    )
    assert reverted(run) == []


def test_applied_edits_replays_an_edit_that_printed_no_view():
    run = steps(
        (f"open {PATH}", view(["a", "b", "c"])),
        (edit("1:1", ["x", "y"]), "File updated. Please review the changes."),
        (edit("3:3", ["B"]), "File updated. Please review the changes."),
    )
    # After the first edit, "b" moved from line 2 to line 3.
    assert [e.old_lines for e in applied_edits(run)] == [["a"], ["b"]]
