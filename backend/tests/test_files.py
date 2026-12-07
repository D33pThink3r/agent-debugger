"""Which file each step works on, and SWE-agent's edit command (files.py).

FILE_RULE_CASES are the same cases as in frontend/src/provenance.test.ts, which checks
getProvenance against them: files.py is a backend copy of its rules. Keep the two lists in
sync.
"""

import pytest

from files import StepFile, is_applied, is_same_file, parse_edit, step_files
from result import SYNTAX_ERROR

REPRO = "/repo/reproduce.py"
WIDGET = "/repo/src/widget.py"
TEST_FILE = "/repo/tests/test_widget.py"


def header(path: str, total: int = 10) -> str:
    return f"[File: {path} ({total} lines total)]"


def step(kind: str, command: str | None, output: str | None, result: str = "unknown") -> dict:
    return {"kind": kind, "command": command, "output": output, "result": result}


# Each case: the run's steps, and the file each step works on (path, access), or None.
FILE_RULE_CASES = {
    "the output's file view header names the file": (
        [step("function_call", "open src/widget.py", header(WIDGET) + "\n1:import os", "success")],
        [(WIDGET, "use")],
    ),
    "the first header counts when there are several": (
        [step("function_call", "open src/widget.py", f"{header(WIDGET)}\n{header(REPRO)}")],
        [(WIDGET, "use")],
    ),
    "an applied edit changes its file": (
        [step("edit", "edit 1:1\nx = 1\nend_of_edit", header(WIDGET) + "\nFile updated.", "success")],
        [(WIDGET, "change")],
    ),
    "a rejected edit only uses its file": (
        [step("edit", "edit 1:1\nx = (\nend_of_edit", SYNTAX_ERROR + "\n" + header(WIDGET), "error")],
        [(WIDGET, "use")],
    ),
    "an edit without a header works on the open file, and an unknown one changes it": (
        [
            step("function_call", "open src/widget.py", header(WIDGET), "success"),
            step("command", "ls", "src", "unknown"),
            step("edit", "edit 1:1\nx = 1\nend_of_edit", None, "unknown"),
        ],
        [(WIDGET, "use"), None, (WIDGET, "change")],
    ),
    "an edit before any file is open touches none": (
        [step("edit", "edit 1:1\nx = 1\nend_of_edit", None, "unknown")],
        [None],
    ),
    "create changes the file it makes": (
        [step("function_call", "create reproduce.py", header(REPRO, 1) + "\n1:", "success")],
        [(REPRO, "change")],
    ),
    "a command names a file already seen": (
        [
            step("function_call", "create reproduce.py", header(REPRO, 1), "success"),
            step("command", "python reproduce.py", "Traceback (most recent call last):", "error"),
            step("command", 'python "./reproduce.py"', "ok", "unknown"),
        ],
        [(REPRO, "change"), (REPRO, "use"), (REPRO, "use")],
    ),
    "a pytest id names the file before '::'": (
        [
            step("function_call", "open tests/test_widget.py", header(TEST_FILE), "success"),
            step("command", "pytest tests/test_widget.py::test_draw -x", "1 passed", "unknown"),
        ],
        [(TEST_FILE, "use"), (TEST_FILE, "use")],
    ),
    "a command naming a file not seen yet touches none": (
        [step("command", "python reproduce.py", "ok", "unknown")],
        [None],
    ),
    "a message or a function call without a header touches none": (
        [
            step("message", None, None),
            step("function_call", 'find_file "widget.py"', "Found 1 matches", "success"),
        ],
        [None, None],
    ),
}


@pytest.mark.parametrize(
    "steps, expected", FILE_RULE_CASES.values(), ids=FILE_RULE_CASES.keys()
)
def test_the_file_rules_match_the_frontends_cases(steps, expected):
    assert step_files(steps) == [None if e is None else StepFile(*e) for e in expected]


def test_a_steps_result_is_computed_from_its_output_when_it_has_none():
    applied = {"kind": "edit", "command": "edit 1:1", "output": header(WIDGET) + "\nFile updated."}
    rejected = {"kind": "edit", "command": "edit 1:1", "output": SYNTAX_ERROR}
    opened = {"kind": "function_call", "command": "open src/widget.py", "output": header(WIDGET)}

    assert step_files([applied]) == [StepFile(WIDGET, "change")]
    assert step_files([opened, rejected]) == [StepFile(WIDGET, "use"), StepFile(WIDGET, "use")]


@pytest.mark.parametrize(
    "command, expected",
    [
        ("edit 3:5\n    x = 1\n\n    y = 2\nend_of_edit", (3, 5, ["    x = 1", "", "    y = 2"])),
        ("edit 12:18\nend_of_edit", (12, 18, [])),
        ("edit 1:1 \nx = 1", (1, 1, ["x = 1"])),
        # Only the last end_of_edit line closes the edit.
        ("edit 1:2\nend_of_edit\nx\nend_of_edit", (1, 2, ["end_of_edit", "x"])),
    ],
)
def test_parse_edit_reads_the_range_and_new_lines(command, expected):
    assert parse_edit(command) == expected


@pytest.mark.parametrize(
    "command", [None, "", "edit", "edit 1-2\nx", "edit a:b", "python edit 1:2", "edit 1:2 x"]
)
def test_parse_edit_refuses_other_commands(command):
    assert parse_edit(command) is None


@pytest.mark.parametrize(
    "output, applied",
    [
        (header(WIDGET) + "\nFile updated. Please review the changes.", True),
        (SYNTAX_ERROR + "\nERRORS:\n- E999 SyntaxError", False),
        (None, False),
        ("Usage: edit <start_line>:<end_line>", False),
    ],
)
def test_is_applied(output, applied):
    assert is_applied({"kind": "edit", "command": "edit 1:1", "output": output}) is applied


def test_only_an_edit_is_applied():
    assert not is_applied({"kind": "command", "command": "echo", "output": "File updated"})


@pytest.mark.parametrize(
    "output_path, patch_path, same",
    [
        ("/pygame-menu/pygame_menu/widgets/widget/rangeslider.py",
         "pygame_menu/widgets/widget/rangeslider.py", True),
        ("pygame_menu/widgets/widget/rangeslider.py",
         "pygame_menu/widgets/widget/rangeslider.py", True),
        ("/repo/a/util.py", "b/util.py", False),
        ("/repo/myutil.py", "util.py", False),
    ],
)
def test_is_same_file_matches_by_suffix(output_path, patch_path, same):
    assert is_same_file(output_path, patch_path) is same
