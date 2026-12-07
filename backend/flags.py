"""Failure flags (#22): detectors, and the findings they return.

A detector is a plain function: it gets a run's steps, in order, and returns its findings.
Steps carry their "position" (from 0), "result" (from result.get_result), and recorded
fields such as "kind" and "output". Detectors read nothing else, so they can be tested
without a database and run again on any stored run.
"""

import re
from collections.abc import Callable
from typing import Literal, NamedTuple

import cascade
from result import SYNTAX_ERROR

# A user's verdict on a flag, as the flags table's CHECK allows it.
Verdict = Literal["confirmed", "rejected"]


class Finding(NamedTuple):
    detector: str  # the detector's fixed id, stored with the flag
    step_positions: list[int]  # the evidence: the steps' positions, in order
    summary: str  # what looks wrong


Detector = Callable[[list[dict]], list[Finding]]

# The least number of error steps in a row that error_streak flags. Two errors in a row are
# common while an agent explores; three in a row mean it keeps failing.
ERROR_STREAK_MIN = 3
ERROR_STREAK = "error_streak"


def describe_steps(positions: list[int]) -> str:
    """'Steps 12 to 14': the first and last of a run of consecutive steps, numbered as the
    app shows them (positions start at 0, people count from 1)."""
    first, last = positions[0] + 1, positions[-1] + 1
    return f"Steps {first} to {last}"


def detect_error_streaks(steps: list[dict]) -> list[Finding]:
    """Flag every run of ERROR_STREAK_MIN or more consecutive steps whose result is "error".
    Any other step, unknown included, ends a streak. A starter detector: the rule-based
    baseline that the error cascade detector (#26) can be measured against."""
    findings: list[Finding] = []
    streak: list[int] = []

    def close_streak() -> None:
        if len(streak) >= ERROR_STREAK_MIN:
            findings.append(
                Finding(
                    ERROR_STREAK,
                    list(streak),
                    f"{describe_steps(streak)} failed one after another "
                    f"({len(streak)} errors in a row)",
                )
            )
        streak.clear()

    for step in steps:
        if step["result"] == "error":
            streak.append(step["position"])
        else:
            close_streak()
    close_streak()
    return findings


REJECTED_EDITS = "rejected_edits"
REJECTED_EDITS_MIN = 3
FILE_HEADER = re.compile(r"^\[File: (.+) \(\d+ lines total\)\][ \t]*\r?$", re.MULTILINE)
ERRORS_HEADER = re.compile(r"^ERRORS:[ \t]*\r?$", re.MULTILINE)
FILE_UPDATED = re.compile(r"^File updated(?:\.|[ \t]*\r?$)", re.MULTILINE)


def first_edit_error(output: str) -> str:
    """The first diagnostic in the editor's errors section, shortened for a summary."""
    header = ERRORS_HEADER.search(output)
    if header is None:
        return ""
    line = output[header.end():].lstrip().partition("\n")[0].rstrip()
    # A file preview begins a separate section, even when no diagnostic was printed.
    if line.startswith(("This is how your edit", "This is the original code", "[File: ")):
        return ""
    return line if len(line) <= 100 else line[:99] + "…"


def detect_rejected_edits(steps: list[dict]) -> list[Finding]:
    """Flag stretches of syntax-error rejections in the same open file."""
    findings: list[Finding] = []
    stretch: list[int] = []
    open_file = stretch_file = None
    first_rejection = ""

    def close_stretch() -> None:
        if len(stretch) >= REJECTED_EDITS_MIN:
            summary = (
                f"The editor rejected {len(stretch)} edit attempts in "
                f"{stretch_file or 'the open file'}, {describe_steps(stretch)}."
            )
            error = first_edit_error(first_rejection)
            if error:
                summary += " First error: " + error
            findings.append(Finding(REJECTED_EDITS, list(stretch), summary))
        stretch.clear()

    for step in steps:
        output = step.get("output") or ""
        # An applied edit can show the rejection text in a numbered source line.
        rejected = (
            step.get("kind") == "edit"
            and SYNTAX_ERROR in output
            and not FILE_UPDATED.search(output)
        )
        if not rejected or open_file != stretch_file:
            close_stretch()
        if rejected:
            if not stretch:
                stretch_file = open_file
                first_rejection = output
            stretch.append(step["position"])

        # This output can identify the open file for the next step.
        for header in FILE_HEADER.finditer(output):
            open_file = header[1]

    close_stretch()
    return findings


ERROR_CASCADE = "error_cascade"


def detect_error_cascades(steps: list[dict]) -> list[Finding]:
    """Flag a failure and the later failures that repeat it, matched by NLP (cascade.py)."""
    return [
        Finding(ERROR_CASCADE, found.step_positions, found.summary)
        for found in cascade.find_cascades(steps)
    ]


DETECTORS: list[Detector] = [
    detect_error_streaks,
    detect_rejected_edits,
    detect_error_cascades,
]


def find_flags(steps: list[dict]) -> list[Finding]:
    """Every detector's findings on these steps."""
    return [finding for detector in DETECTORS for finding in detector(steps)]


def keep_current(stored: list[dict], findings: list[Finding]) -> list[dict]:
    """The stored flags that today's detectors still find. A flag a changed rule no longer
    finds stays in the database with its verdict, as labelled data for measuring the
    detectors, but isn't shown: it no longer matches what the run's steps say."""
    current = {(f.detector, tuple(f.step_positions)) for f in findings}
    return [f for f in stored if (f["detector"], tuple(f["step_positions"])) in current]
