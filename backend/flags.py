"""Failure flags (#22): detectors, and the findings they return.

A detector is a plain function: it gets a run's steps, in order, each with its "position"
(from 0) and "result" ("success", "error" or "unknown", from result.get_result), and returns
the findings it sees. It reads nothing else, so it can be tested without a database and run
again on any stored run. The detectors of #23 to #26 join DETECTORS.
"""

from collections.abc import Callable
from typing import Literal, NamedTuple

# A user's verdict on a flag, as the flags table's CHECK allows it.
Verdict = Literal["confirmed", "rejected"]


class Finding(NamedTuple):
    detector: str  # the detector's fixed id, stored with the flag
    step_positions: list[int]  # the evidence: the steps' positions, in order
    summary: str  # what looks wrong, in one sentence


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


DETECTORS: list[Detector] = [detect_error_streaks]


def find_flags(steps: list[dict]) -> list[Finding]:
    """Every detector's findings on these steps."""
    return [finding for detector in DETECTORS for finding in detector(steps)]


def keep_current(stored: list[dict], findings: list[Finding]) -> list[dict]:
    """The stored flags that today's detectors still find. A flag a changed rule no longer
    finds stays in the database with its verdict, as labelled data for measuring the
    detectors, but isn't shown: it no longer matches what the run's steps say."""
    current = {(f.detector, tuple(f.step_positions)) for f in findings}
    return [f for f in stored if (f["detector"], tuple(f["step_positions"])) in current]
