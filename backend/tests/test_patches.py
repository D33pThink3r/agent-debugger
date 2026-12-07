"""The final patch read as files and hunks (A2, patches.parse_patch). The patches of rows 1000
and 1001 are the real ones, in fixtures/pygame-menu-357-artifacts.json."""

import json
from pathlib import Path

import pytest

from patches import is_scratch, parse_patch

FIXTURES = Path(__file__).parent / "fixtures"
ROWS = json.loads((FIXTURES / "pygame-menu-357-artifacts.json").read_text(encoding="utf-8"))
RANGESLIDER = "pygame_menu/widgets/widget/rangeslider.py"


def test_row_1001_changes_rangeslider_py_and_adds_reproduce_py():
    files = parse_patch(ROWS["1001"]["generated_patch"])

    product, scratch = files
    assert (product["path"], product["new_file"], product["scratch"]) == (
        RANGESLIDER,
        False,
        False,
    )
    [hunk] = product["hunks"]
    assert hunk == {
        "index": 0,
        "old_start": 7,
        "old_lines": 7,
        "new_start": 7,
        "new_lines": 7,
        "context": "Slider bar between one/two numeric ranges.",
        "added": 1,
        "removed": 1,
        "text": (
            " \n"
            " License:\n"
            " " + "-" * 79 + "\n"
            "-The MIT License (MIT)\n"
            '+RangeSlider("Infection Rate", default = 5,increment=0.5, '
            "range_values=(2,10)).draw(menu)\n"
            " Copyright 2017-2021 Pablo Pizarro R. @ppizarror\n"
            " \n"
            " Permission is hereby granted, free of charge, to any person obtaining a\n"
        ),
    }
    assert (scratch["path"], scratch["new_file"], scratch["scratch"]) == (
        "reproduce.py",
        True,
        True,
    )
    [new_hunk] = scratch["hunks"]
    assert (new_hunk["old_start"], new_hunk["new_lines"], new_hunk["added"]) == (0, 12, 12)
    assert new_hunk["context"] is None


def test_row_1000_changes_one_hunk_of_rangeslider_py():
    [file] = parse_patch(ROWS["1000"]["generated_patch"])

    assert (file["path"], file["scratch"]) == (RANGESLIDER, False)
    [hunk] = file["hunks"]
    assert (hunk["index"], hunk["old_start"], hunk["old_lines"]) == (0, 816, 7)
    assert hunk["context"] == "class RangeSlider(Widget):"
    assert (hunk["added"], hunk["removed"]) == (1, 1)


def test_hunks_are_numbered_per_file_and_a_deleted_file_is_marked():
    text = (
        "diff --git a/src/a.py b/src/a.py\n"
        "--- a/src/a.py\n"
        "+++ b/src/a.py\n"
        "@@ -1,2 +1,2 @@\n"
        "-x = 1\n"
        "+x = 2\n"
        " y = 1\n"
        "@@ -10,1 +10,2 @@ def f():\n"
        "     return 1\n"
        "+    # done\n"
        "diff --git a/old.py b/old.py\n"
        "deleted file mode 100644\n"
        "--- a/old.py\n"
        "+++ /dev/null\n"
        "@@ -1 +0,0 @@\n"
        "-print('old')\n"
    )

    changed, deleted = parse_patch(text)

    assert [hunk["index"] for hunk in changed["hunks"]] == [0, 1]
    assert [hunk["context"] for hunk in changed["hunks"]] == [None, "def f():"]
    assert (deleted["path"], deleted["deleted_file"], deleted["scratch"]) == (
        "old.py",
        True,
        False,
    )


@pytest.mark.parametrize("text", ["", " \n\t\n"])
def test_an_empty_patch_changes_no_file(text):
    assert parse_patch(text) == []


@pytest.mark.parametrize(
    "text",
    [
        # A hunk shorter than its header says, as a patch cut short would be.
        "--- a/x.py\n+++ b/x.py\n@@ -1,5 +1,5 @@\n-a\n+b\n",
        # Text that is not a diff at all.
        "Nothing was changed.\n",
    ],
)
def test_a_patch_unidiff_rejects_is_none(text):
    assert parse_patch(text) is None


@pytest.mark.parametrize(
    ("path", "new_file", "scratch"),
    [
        ("reproduce.py", True, True),
        ("reproduce_bug.sh", True, True),
        ("tests/repro_issue.py", True, True),
        ("tools/debug_widget.py", True, True),
        ("scratch.txt", True, True),
        ("tests/test_repro.py", True, True),
        ("tests/issue_42.py", True, True),
        # Any new .py file at the repository's root.
        ("check_fix.py", True, True),
        # Not new: a file the project already had is never a scratch file.
        ("reproduce.py", False, False),
        ("debug.py", False, False),
        # New, but neither named like one nor a .py file at the root.
        ("src/widget_test.py", True, False),
        ("tests/test_widget.py", True, False),
        ("NOTES.md", True, False),
        # The names match as written: a capitalised name is not one.
        ("tests/Issue_42.py", True, False),
    ],
)
def test_scratch_files(path, new_file, scratch):
    assert is_scratch(path, new_file) is scratch
