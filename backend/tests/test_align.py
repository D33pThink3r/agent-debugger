"""Step labels, and the alignment of two runs' steps (align.py)."""

import json
from pathlib import Path

import pytest

from align import MAX_STEP_LABEL_LENGTH, compare_steps, get_step_label
from conftest import pair, steps

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.mark.parametrize(
    ("command", "label"),
    [
        ("edit 1:1", "edit"),
        ("edit 819:820", "edit"),
        ("create reproduce.py", "create reproduce.py"),
        (
            "open pygame_menu/widgets/widget/rangeslider.py 120",
            "open pygame_menu/widgets/widget/rangeslider.py",
        ),
        ('find_file "rangeslider.py" .', "find_file rangeslider.py"),
        ("goto 300", "goto"),
        ("scroll_down", "scroll_down"),
        ("python reproduce.py", "python reproduce.py"),
        ("grep -n foo bar.py", "grep foo"),
        ("submit", "submit"),
    ],
)
def test_step_label_is_the_command_word_and_its_first_argument(command, label):
    assert get_step_label(command) == label


def test_step_label_uses_only_the_first_line():
    command = "edit 1:4\nimport pygame_menu\nprint('done')\nend_of_edit"
    assert get_step_label(command) == "edit"


def test_step_without_a_command_is_labelled_message():
    assert get_step_label(None) == "message"


def test_unclosed_quote_still_gives_a_label_without_quotes():
    assert get_step_label('search_dir "def get_value') == "search_dir def"


def test_long_step_label_is_cut():
    command = "python " + "a" * (2 * MAX_STEP_LABEL_LENGTH)
    assert len(get_step_label(command)) == MAX_STEP_LABEL_LENGTH


def test_identical_runs_have_no_first_divergence():
    run = steps("create reproduce.py", "edit 1:1", None, "submit")

    assert compare_steps(run, run) == {
        "pairs": [
            pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
            pair(1, 1, "edit", "edit", "same"),
            pair(2, 2, "message", "message", "same"),
            pair(3, 3, "submit", "submit", "same"),
        ],
        "first_divergence": None,
    }


def test_extra_step_in_run_a_is_only_a():
    a = steps("create reproduce.py", "rm reproduce.py", "submit")
    b = steps("create reproduce.py", "submit")

    assert compare_steps(a, b) == {
        "pairs": [
            pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
            pair(1, None, "rm reproduce.py", None, "only_a"),
            pair(2, 1, "submit", "submit", "same"),
        ],
        "first_divergence": 1,
    }


def test_extra_step_in_run_b_is_only_b():
    a = steps("create reproduce.py", "submit")
    b = steps("create reproduce.py", "python reproduce.py", "submit")

    assert compare_steps(a, b) == {
        "pairs": [
            pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
            pair(None, 1, None, "python reproduce.py", "only_b"),
            pair(1, 2, "submit", "submit", "same"),
        ],
        "first_divergence": 1,
    }


def test_replaced_step_is_different():
    a = steps("create reproduce.py", "goto 300", "submit")
    b = steps("create reproduce.py", "scroll_down", "submit")

    assert compare_steps(a, b)["pairs"] == [
        pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
        pair(1, 1, "goto", "scroll_down", "different"),
        pair(2, 2, "submit", "submit", "same"),
    ]


def test_replaced_steps_pair_up_and_the_rest_of_run_a_is_only_a():
    a = steps("create reproduce.py", "goto 300", "scroll_up", "submit")
    b = steps("create reproduce.py", "scroll_down", "submit")

    assert compare_steps(a, b)["pairs"] == [
        pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
        pair(1, 1, "goto", "scroll_down", "different"),
        pair(2, None, "scroll_up", None, "only_a"),
        pair(3, 2, "submit", "submit", "same"),
    ]


def test_replaced_steps_pair_up_and_the_rest_of_run_b_is_only_b():
    a = steps("create reproduce.py", "goto 300", "submit")
    b = steps("create reproduce.py", "scroll_down", "scroll_up", "submit")

    assert compare_steps(a, b)["pairs"] == [
        pair(0, 0, "create reproduce.py", "create reproduce.py", "same"),
        pair(1, 1, "goto", "scroll_down", "different"),
        pair(None, 2, None, "scroll_up", "only_b"),
        pair(2, 3, "submit", "submit", "same"),
    ]


def test_steps_both_runs_start_with_are_same_even_if_repeated_later():
    # difflib alone would pair b's "ls" with a's second "ls", the start of the longest
    # shared stretch, and mark a's first "ls" as only_a: a first divergence at 0.
    a = steps("ls", "find_file x", "ls", "open a.py", "edit 1:2", "submit")
    b = steps("ls", "open a.py", "edit 3:4", "submit")

    result = compare_steps(a, b)

    assert result["pairs"][0] == pair(0, 0, "ls", "ls", "same")
    assert result["first_divergence"] == 1


def test_runs_without_steps():
    assert compare_steps([], []) == {"pairs": [], "first_divergence": None}
    assert compare_steps([], steps("submit")) == {
        "pairs": [pair(None, 0, None, "submit", "only_b")],
        "first_divergence": 0,
    }


def test_long_runs_with_a_repeated_step_label_still_align():
    # difflib's autojunk ignores a label that fills over 1% of a run of 200 or more steps,
    # so these edits would be "different" instead of "same". The steps around them differ,
    # so no other match can be stretched over them either.
    edits = 250
    a = steps("create reproduce.py", *["edit 68:69"] * edits, "rm reproduce.py", "submit")
    b = steps("create reproduce.py", "python reproduce.py", *["edit 68:69"] * edits, "submit")

    matches = [p["match"] for p in compare_steps(a, b)["pairs"]]

    assert matches == ["same", "only_b", *["same"] * edits, "only_a", "same"]


def test_solved_and_failed_run_of_a_real_task():
    # Dataset rows 1000 (solved) and 1001 (failed) of ppizarror__pygame-menu-357.
    with open(FIXTURES / "pygame-menu-357-commands.json", encoding="utf-8") as f:
        fixture = json.load(f)
    solved = steps(*fixture["solved_run"]["commands"])
    failed = steps(*fixture["failed_run"]["commands"])

    result = compare_steps(solved, failed)
    pairs = result["pairs"]

    # Both runs start with the same 6 steps. Then the failed run edits and runs
    # reproduce.py twice more before it looks for rangeslider.py, as the solved run does next.
    assert [p["match"] for p in pairs[:6]] == ["same"] * 6
    assert result["first_divergence"] == 6
    assert pairs[6:10] == [
        pair(None, 6, None, "edit", "only_b"),
        pair(None, 7, None, "python reproduce.py", "only_b"),
        pair(None, 8, None, "edit", "only_b"),
        pair(None, 9, None, "python reproduce.py", "only_b"),
    ]
    assert pairs[10] == pair(6, 10, "find_file rangeslider.py", "find_file rangeslider.py", "same")
    assert pairs[11] == pair(
        7,
        11,
        "open pygame_menu/widgets/widget/rangeslider.py",
        "open pygame_menu/widgets/widget/rangeslider.py",
        "same",
    )
    # Every step of both runs is in exactly one pair, in order.
    assert [p["a"] for p in pairs if p["a"] is not None] == list(range(len(solved)))
    assert [p["b"] for p in pairs if p["b"] is not None] == list(range(len(failed)))
