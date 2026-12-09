"""Rejected edit findings through the detector registry and the flag API."""

import json
from pathlib import Path

import pytest

import db
from conftest import client
from flags import Finding, find_flags, first_edit_error
from parse import get_kind
from result import SYNTAX_ERROR, get_result

FIXTURES = Path(__file__).parent / "fixtures"


def recorded_steps(*records: tuple[str, str | None]) -> list[dict]:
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


def rejected_edits(steps: list[dict]) -> list[Finding]:
    return [flag for flag in find_flags(steps) if flag.detector == "rejected_edits"]


def test_the_first_edit_error_of_row_1001_drops_its_list_dash():
    output = json.loads(
        (FIXTURES / "pygame-menu-357-row-1001-outputs.json").read_text(encoding="utf-8")
    )["outputs"][15]

    assert "ERRORS:\n- E999 SyntaxError" in output
    assert first_edit_error(output) == (
        "E999 SyntaxError: unterminated string literal (detected at line 105)"
    )


def test_nebius_row_1001_flags_twenty_recorded_rejected_edits():
    commands = json.loads(
        (FIXTURES / "pygame-menu-357-commands.json").read_text(encoding="utf-8")
    )["failed_run"]["commands"]
    outputs = json.loads(
        (FIXTURES / "pygame-menu-357-row-1001-outputs.json").read_text(encoding="utf-8")
    )["outputs"]
    steps = recorded_steps(*zip(commands, outputs, strict=True))

    assert all(
        step["kind"] == "edit" and SYNTAX_ERROR in step["output"]
        for step in steps[15:35]
    )
    assert steps[35]["kind"] == "edit" and steps[35]["output"] is None
    assert rejected_edits(steps) == [
        Finding(
            "rejected_edits",
            list(range(15, 35)),
            "The editor rejected 20 edit attempts in "
            "/pygame-menu/pygame_menu/widgets/widget/rangeslider.py, Steps 16 to 35. "
            "First error: E999 SyntaxError: unterminated string literal (detected at line 105)",
        )
    ]


def test_rejected_edits_in_different_line_ranges_form_one_finding():
    steps = recorded_steps(
        ("open old.py", "[File: old.py (10 lines total)]"),
        ("open src/new.py", "[File: src/new.py (20 lines total)]"),
        ("edit 1:1", SYNTAX_ERROR),
        ("edit 5:7", SYNTAX_ERROR),
        ("edit 4:6", SYNTAX_ERROR),
    )

    assert rejected_edits(steps) == [
        Finding(
            "rejected_edits",
            [2, 3, 4],
            "The editor rejected 3 edit attempts in src/new.py, Steps 3 to 5",
        )
    ]


REJECTION = ("edit 1:1", SYNTAX_ERROR)
APPLIED_EDIT = ("edit 1:1", f'1:message = "{SYNTAX_ERROR}"\nFile updated.')
FAILED_TEST = ("python -m pytest", "ERROR: test failed")


@pytest.mark.parametrize(
    "records",
    [
        pytest.param([APPLIED_EDIT] * 3, id="applied-edits"),
        pytest.param([("scroll_down", SYNTAX_ERROR)] * 3, id="scrolling"),
        pytest.param([FAILED_TEST] * 3, id="unrelated-errors"),
        pytest.param(
            [("edit 1:1", "Error: invalid line range")] * 3, id="unrelated-edit-errors"
        ),
        pytest.param([REJECTION, FAILED_TEST] * 2, id="alternating-edits-and-tests"),
        pytest.param(
            [REJECTION, REJECTION, APPLIED_EDIT], id="two-rejections-before-applied"
        ),
    ],
)
def test_steps_without_three_consecutive_rejected_edits_are_not_flagged(records):
    assert rejected_edits(recorded_steps(*records)) == []


def test_a_missing_output_splits_rejected_edits_in_the_same_file():
    steps = recorded_steps(
        ("open a.py", "[File: a.py (10 lines total)]"),
        *([REJECTION] * 3),
        ("edit 1:1", None),
        *([REJECTION] * 3),
    )

    assert [flag.step_positions for flag in rejected_edits(steps)] == [
        [1, 2, 3],
        [5, 6, 7],
    ]


def test_a_new_file_in_the_latest_earlier_output_starts_a_new_stretch():
    steps = recorded_steps(
        ("open a.py", "[File: a.py (10 lines total)]"),
        REJECTION,
        REJECTION,
        (
            "edit 1:1",
            f"{SYNTAX_ERROR}\n[File: a.py (11 lines total)]\n[File: b.py (2 lines total)]",
        ),
        REJECTION,
        REJECTION,
        REJECTION,
    )

    assert rejected_edits(steps) == [
        Finding(
            "rejected_edits",
            [1, 2, 3],
            "The editor rejected 3 edit attempts in a.py, Steps 2 to 4",
        ),
        Finding(
            "rejected_edits",
            [4, 5, 6],
            "The editor rejected 3 edit attempts in b.py, Steps 5 to 7",
        ),
    ]


@pytest.mark.parametrize(
    ("error_section", "suffix"),
    [
        ("", ""),
        ("\r\nThis is how your edit would have looked if applied", ""),
        ("\r\n  - E999 SyntaxError\r\nAnother error", ". First error: E999 SyntaxError"),
        ("-   E999 a - b", ". First error: E999 a - b"),
        ("x" * 120, ". First error: " + "x" * 99 + "…"),
    ],
)
def test_unknown_file_summary_appends_only_the_first_error_line(error_section, suffix):
    steps = recorded_steps(
        ("edit 1:1", f"{SYNTAX_ERROR}\r\n\r\nERRORS:\r\n{error_section}\r\n"),
        ("edit 2:2", f"{SYNTAX_ERROR}\nERRORS:\nA later rejection's error"),
        REJECTION,
    )
    assert rejected_edits(steps) == [
        Finding(
            "rejected_edits",
            [0, 1, 2],
            "The editor rejected 3 edit attempts in the open file, Steps 1 to 3" + suffix,
        )
    ]


@pytest.mark.usefixtures("streak_rule")  # the stand-in error streak rule (conftest)
def test_rejected_edit_flag_and_existing_error_streak_keep_separate_verdicts(monkeypatch):
    steps = recorded_steps(REJECTION, REJECTION, REJECTION)
    existing_streak = {
        "id": 1,
        "detector": "error_streak",
        "step_positions": [0, 1, 2],
        "summary": "Steps 1 to 3 failed one after another (3 errors in a row)",
        "verdict": "rejected",
    }
    stored = {("error_streak", (0, 1, 2)): existing_streak.copy()}

    def save_flags(run_id, findings):
        for finding in findings:
            key = (finding.detector, tuple(finding.step_positions))
            flag = stored.setdefault(
                key,
                {
                    "id": len(stored) + 1,
                    "detector": finding.detector,
                    "step_positions": finding.step_positions,
                    "verdict": None,
                },
            )
            flag["summary"] = finding.summary

    def set_verdict(flag_id, verdict):
        flag = next(flag for flag in stored.values() if flag["id"] == flag_id)
        flag["verdict"] = verdict
        return flag

    monkeypatch.setattr(
        db, "get_run", lambda run_id: {"steps": [step.copy() for step in steps]}
    )
    monkeypatch.setattr(db, "save_flags", save_flags)
    monkeypatch.setattr(db, "list_flags", lambda run_id: list(stored.values()))
    monkeypatch.setattr(db, "get_phases", lambda run_id, stale_after: None)
    monkeypatch.setattr(db, "set_flag_verdict", set_verdict)

    first = client.get("/api/runs/7/flags")
    assert first.status_code == 200
    streak, rejected = first.json()
    assert streak == existing_streak
    assert rejected == {
        "id": 2,
        "detector": "rejected_edits",
        "step_positions": [0, 1, 2],
        "summary": "The editor rejected 3 edit attempts in the open file, Steps 1 to 3",
        "verdict": None,
    }

    saved = client.put(
        f"/api/flags/{rejected['id']}/verdict", json={"verdict": "confirmed"}
    )
    assert saved.status_code == 200
    assert saved.json() == dict(rejected, verdict="confirmed")

    again = client.get("/api/runs/7/flags")
    assert again.status_code == 200
    assert again.json() == [existing_streak, saved.json()]
