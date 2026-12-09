"""AI phase concerns as failure flags (#60): each concern of a run's phases is an "ai_phases"
flag on the phase's steps, listed by GET /api/runs/{id}/flags next to the rule flags. A rerun
of the phase search replaces the AI flags and their verdicts, and leaves the rule flags and
their verdicts alone. phases.find_phases is faked (answer_with, from test_phase_endpoints),
and so is the database (conftest's database fixture), so no test sends a request."""

from collections.abc import Callable

import pytest

import swiss_ai
from conftest import client, stored_run
from flags import AI_PHASES, ERROR_STREAK
from test_phase_endpoints import answer_with

# The rule flag next to the AI flags is the stand-in error streak rule (conftest).
pytestmark = pytest.mark.usefixtures("streak_rule")

RUN_ID = 7
STEP_COUNT = 6
# The first three steps are commands that fail in a row, so error_streak flags steps 0 to 2.
FAILING_STEPS = 3
MODEL = "test/model"


@pytest.fixture(autouse=True)
def swiss_ai_key(monkeypatch: pytest.MonkeyPatch):
    """Every test has a Swiss AI key, so POST gets past the 503."""
    monkeypatch.setenv("SWISSAI_API_KEYS", "test-key")
    monkeypatch.setenv("SWISSAI_PHASES_MODEL", MODEL)


@pytest.fixture
def run(database: dict) -> dict:
    """Run 7 is stored with STEP_COUNT steps, the first FAILING_STEPS of them failing."""
    database["runs"][RUN_ID] = stored_run(RUN_ID)
    database["steps"][RUN_ID] = [
        {
            "position": i,
            "kind": "command",
            "text": "t",
            "command": "python a.py",
            "output": "Traceback (most recent call last):" if i < FAILING_STEPS else "ok",
            "is_error": None,
        }
        for i in range(STEP_COUNT)
    ]
    return database


def phase(first_step: int, last_step: int, concern: str | None) -> dict:
    """A phase of the AI model's answer, with the fields phases.find_phases gives (no loop)."""
    return {
        "kind": "verify",
        "first_step": first_step,
        "last_step": last_step,
        "summary": "Ran the tests",
        "files": [],
        "concern": concern,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    }


# Steps 4 to 6 (positions 3 to 5) have a concern.
ANSWER = [phase(1, 3, None), phase(4, 6, "Never ran the tests")]


def listed() -> list[dict]:
    """The run's flags as GET /api/runs/{id}/flags lists them."""
    response = client.get(f"/api/runs/{RUN_ID}/flags")
    assert response.status_code == 200
    return response.json()


def ai_flags(flags: list[dict]) -> list[tuple[list[int], str, str | None]]:
    """The AI flags as (step positions, summary, verdict), in the order they are listed."""
    return [
        (f["step_positions"], f["summary"], f["verdict"])
        for f in flags
        if f["detector"] == AI_PHASES
    ]


def set_verdicts(database: dict, verdicts: dict[str, str]) -> None:
    """Set the verdict of each stored flag of these detectors, as PUT /api/flags/{id}/verdict
    would. The flags must be stored already, so list them first."""
    for stored in database["flags"][RUN_ID]:
        if stored["detector"] in verdicts:
            stored["verdict"] = verdicts[stored["detector"]]


def test_a_concern_is_listed_as_a_flag_next_to_the_rule_flags(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: ANSWER)

    client.post(f"/api/runs/{RUN_ID}/phases")
    flags = listed()

    assert ai_flags(flags) == [([3, 4, 5], "Never ran the tests", None)]
    assert [f["detector"] for f in flags if f["detector"] == ERROR_STREAK] == [ERROR_STREAK]
    assert [f["step_positions"] for f in flags if f["detector"] == ERROR_STREAK] == [[0, 1, 2]]


def test_a_rerun_with_the_same_concern_drops_the_ai_verdict_and_keeps_the_rule_verdict(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")
    listed()
    set_verdicts(run, {AI_PHASES: "confirmed", ERROR_STREAK: "rejected"})

    client.post(f"/api/runs/{RUN_ID}/phases")
    flags = listed()

    assert ai_flags(flags) == [([3, 4, 5], "Never ran the tests", None)]
    assert [f["verdict"] for f in flags if f["detector"] == ERROR_STREAK] == ["rejected"]


def test_a_rerun_with_another_concern_lists_only_the_new_ai_flag(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")
    listed()
    new_answer = [phase(1, 3, "Read the wrong file"), phase(4, 6, None)]
    answer_with(monkeypatch, lambda on_progress: new_answer)

    client.post(f"/api/runs/{RUN_ID}/phases")

    assert ai_flags(listed()) == [([0, 1, 2], "Read the wrong file", None)]


def test_a_failed_rerun_keeps_the_ai_flags_and_their_verdicts(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")
    listed()
    set_verdicts(run, {AI_PHASES: "confirmed"})

    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        raise swiss_ai.SwissAiRateLimitedError()

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/phases")

    assert client.get(f"/api/runs/{RUN_ID}/phases").json()["status"] == "failed"
    assert ai_flags(listed()) == [([3, 4, 5], "Never ran the tests", "confirmed")]


def test_the_ai_flags_stay_listed_while_a_rerun_runs(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")
    listed()
    seen = []

    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        seen.append(ai_flags(listed()))
        return ANSWER

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/phases")

    assert seen == [[([3, 4, 5], "Never ran the tests", None)]]


def test_a_run_with_no_phases_lists_only_its_rule_flags(run):
    flags = listed()

    assert [f["detector"] for f in flags] == [ERROR_STREAK]
