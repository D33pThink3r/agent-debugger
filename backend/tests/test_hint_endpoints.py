"""Hints (#65) endpoints: POST /api/runs/{id}/steps/{position}/hint starts asking the Swiss AI
model where to look in a step's output, and GET answers the step's hint and its state.
hints.find_hint is faked, and the database too (conftest's database fixture), so no test sends
a request."""

from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import pytest

import db
import hints
import llm_answers
import main
import swiss_ai
from conftest import client, stored_run

RUN_ID = 7
MODEL = "test/model"
# Ten lines of output, so a step with it is long and has a line 10.
LONG_OUTPUT = "\n".join(f"line {n}" for n in range(1, 11))
# The steps of run 7. Position 0 and 4 can be asked about; 1 is an edit, 2 has short output and
# 3 is an error.
STEPS = [
    {"position": 0, "kind": "function_call", "text": "Let me run it.\n```bash\npytest\n```",
     "command": "pytest", "output": LONG_OUTPUT, "is_error": None},
    {"position": 1, "kind": "edit", "text": "Edit.", "command": "edit f",
     "output": LONG_OUTPUT, "is_error": None},
    {"position": 2, "kind": "function_call", "text": "Look.", "command": "ls",
     "output": "short", "is_error": None},
    {"position": 3, "kind": "function_call", "text": "Run.", "command": "pytest",
     "output": LONG_OUTPUT, "is_error": True},
    {"position": 4, "kind": "command", "text": "Check.", "command": "make",
     "output": LONG_OUTPUT, "is_error": None},
]
# A hint from hints.find_hint, checked.
HINT = {"why": "The agent runs the tests.", "look": "Line 10 shows the last result.", "line": 10}
# Phases of run 7: steps 1 to 3 are explore, steps 4 and 5 are verify.
PHASES = [
    {"kind": "explore", "first_step": 1, "last_step": 3, "summary": "Reads the code",
     "files": [], "concern": None, "returns_to": None, "loop": False, "loop_reason": None},
    {"kind": "verify", "first_step": 4, "last_step": 5, "summary": "Runs the tests",
     "files": [], "concern": None, "returns_to": None, "loop": False, "loop_reason": None},
]


@pytest.fixture(autouse=True)
def swiss_ai_key(monkeypatch: pytest.MonkeyPatch):
    """Every test has a Swiss AI key, so POST gets past the 503. The tests of no key remove it."""
    monkeypatch.setenv("SWISSAI_API_KEYS", "test-key")
    monkeypatch.setenv("SWISSAI_HINTS_MODEL", MODEL)


@pytest.fixture
def run(database: dict) -> dict:
    """Run 7 is stored with the STEPS above."""
    database["runs"][RUN_ID] = stored_run(RUN_ID)
    database["steps"][RUN_ID] = [dict(s) for s in STEPS]
    return database


def answer_with(
    monkeypatch: pytest.MonkeyPatch, answer: Callable[[], dict]
) -> list[tuple]:
    """Replace hints.find_hint with `answer`, which returns the hint or raises. Returns the list
    that gets each ask's (position, phase, model)."""
    calls = []

    def find_hint(step: dict, phase: dict | None, model: str) -> dict:
        calls.append((step["position"], phase, model))
        return answer()

    monkeypatch.setattr(hints, "find_hint", find_hint)
    return calls


def stored_hint(status: str, started_at: datetime, **columns) -> dict:
    """A row of the step_hints table, as db.get_hint returns it (with stale left out)."""
    return {
        "status": status,
        "hint": None,
        "model": MODEL,
        "error": None,
        "error_status": None,
        "started_at": started_at,
        "finished_at": None,
        **columns,
    }


def test_post_then_get_answers_the_done_hint(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda: HINT)

    posted = client.post(f"/api/runs/{RUN_ID}/steps/0/hint")
    got = client.get(f"/api/runs/{RUN_ID}/steps/0/hint")

    assert posted.status_code == 202
    assert posted.json()["status"] == "running"
    assert calls == [(0, None, MODEL)]
    assert got.status_code == 200
    body = got.json()
    assert body["status"] == "done"
    assert body["model"] == MODEL
    assert body["error"] is None
    assert body["hint"] == HINT


def test_get_before_any_ask_has_no_hint(run):
    body = client.get(f"/api/runs/{RUN_ID}/steps/0/hint").json()

    assert body == {
        "status": None,
        "model": None,
        "error": None,
        "error_status": None,
        "started_at": None,
        "finished_at": None,
        "hint": None,
    }


def test_a_second_post_while_one_runs_starts_no_call(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda: HINT)
    run["hints"][(RUN_ID, 0)] = stored_hint("running", datetime.now(timezone.utc))

    response = client.post(f"/api/runs/{RUN_ID}/steps/0/hint")

    assert response.status_code == 200
    assert response.json()["status"] == "running"
    assert calls == []


def test_a_stale_running_row_is_reported_as_stopped_and_can_start_again(
    run, monkeypatch: pytest.MonkeyPatch
):
    calls = answer_with(monkeypatch, lambda: HINT)
    started = datetime.now(timezone.utc) - timedelta(minutes=13)
    run["hints"][(RUN_ID, 0)] = stored_hint("running", started)

    before = client.get(f"/api/runs/{RUN_ID}/steps/0/hint").json()
    posted = client.post(f"/api/runs/{RUN_ID}/steps/0/hint")

    assert before["status"] == "failed"
    assert before["error"] == main.HINT_STOPPED_MESSAGE
    assert before["error_status"] == main.STOPPED_STATUS
    assert posted.status_code == 202
    assert calls == [(0, None, MODEL)]


def test_a_done_hint_is_not_asked_again(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda: HINT)
    old = {"why": "Old.", "look": "Old.", "line": 1}
    run["hints"][(RUN_ID, 0)] = stored_hint("done", datetime.now(timezone.utc), hint=old)

    response = client.post(f"/api/runs/{RUN_ID}/steps/0/hint")

    assert response.status_code == 200
    assert calls == []
    assert response.json()["hint"] == old


def test_a_failed_hint_can_be_asked_again(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda: HINT)
    run["hints"][(RUN_ID, 0)] = stored_hint(
        "failed", datetime.now(timezone.utc), error="Rate limit", error_status=429
    )

    client.post(f"/api/runs/{RUN_ID}/steps/0/hint")
    body = client.get(f"/api/runs/{RUN_ID}/steps/0/hint").json()

    assert len(calls) == 1
    assert body["status"] == "done"
    assert body["hint"] == HINT


def test_logged_out_post_is_refused_and_get_still_answers(run):
    main.app.dependency_overrides.clear()

    posted = client.post(f"/api/runs/{RUN_ID}/steps/0/hint")
    got = client.get(f"/api/runs/{RUN_ID}/steps/0/hint")

    assert posted.status_code == 401
    assert got.status_code == 200
    assert got.json()["status"] is None


def test_post_without_keys_is_503_and_stores_nothing(run, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SWISSAI_API_KEYS")
    calls = answer_with(monkeypatch, lambda: HINT)

    response = client.post(f"/api/runs/{RUN_ID}/steps/0/hint")

    assert response.status_code == 503
    assert response.json() == {"detail": swiss_ai.NOT_CONFIGURED_MESSAGE}
    assert run["hints"] == {}
    assert calls == []


def test_an_unknown_run_is_404(run):
    assert client.get("/api/runs/999/steps/0/hint").status_code == 404
    assert client.post("/api/runs/999/steps/0/hint").status_code == 404


def test_get_for_an_unknown_run_says_the_run_is_not_found(run):
    response = client.get("/api/runs/999/steps/0/hint")

    assert response.json() == {"detail": main.RUN_NOT_FOUND_MESSAGE}


def test_get_for_an_unknown_position_says_the_step_is_not_found(run):
    response = client.get(f"/api/runs/{RUN_ID}/steps/99/hint")

    assert response.json() == {"detail": main.NO_STEP_MESSAGE}


def test_an_unknown_position_is_404(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda: HINT)

    posted = client.post(f"/api/runs/{RUN_ID}/steps/99/hint")
    got = client.get(f"/api/runs/{RUN_ID}/steps/99/hint")

    assert posted.status_code == 404
    assert posted.json() == {"detail": main.NO_STEP_MESSAGE}
    assert got.status_code == 404
    assert calls == []


@pytest.mark.parametrize("position", [1, 2, 3])
def test_a_step_that_cannot_be_asked_about_is_422(
    run, monkeypatch: pytest.MonkeyPatch, position: int
):
    calls = answer_with(monkeypatch, lambda: HINT)

    response = client.post(f"/api/runs/{RUN_ID}/steps/{position}/hint")

    assert response.status_code == 422
    assert response.json() == {"detail": main.NOT_HINTABLE_MESSAGE}
    assert run["hints"] == {}
    assert calls == []


@pytest.mark.parametrize(
    "error, error_status, message",
    [
        (swiss_ai.SwissAiRateLimitedError(), 429, swiss_ai.RATE_LIMITED_MESSAGE),
        (llm_answers.BadAnswerError("The AI's answer was not usable twice."), 502,
         "The AI's answer was not usable twice."),
        (
            llm_answers.AnswerTooSlowError(llm_answers.TOO_SLOW_MESSAGE),
            504,
            llm_answers.TOO_SLOW_MESSAGE,
        ),
        (RuntimeError("boom"), 500, main.HINT_FAILED_MESSAGE),
    ],
)
def test_a_failed_call_is_stored_with_its_reason_and_status(
    run, monkeypatch: pytest.MonkeyPatch, error: Exception, error_status: int, message: str
):
    def answer() -> dict:
        raise error

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/steps/0/hint")
    body = client.get(f"/api/runs/{RUN_ID}/steps/0/hint").json()

    assert body["status"] == "failed"
    assert body["error"] == message
    assert body["error_status"] == error_status
    assert body["hint"] is None


def test_the_phase_the_step_is_in_is_passed_when_phases_are_stored(
    run, monkeypatch: pytest.MonkeyPatch
):
    calls = answer_with(monkeypatch, lambda: HINT)
    run["phases"][RUN_ID] = {
        "status": "done",
        "answer_state": None,
        "progress": 5,
        "phases": PHASES,
        "model": MODEL,
        "error": None,
        "error_status": None,
        "started_at": datetime.now(timezone.utc),
        "finished_at": datetime.now(timezone.utc),
    }

    client.post(f"/api/runs/{RUN_ID}/steps/4/hint")

    assert calls == [(4, PHASES[1], MODEL)]


def test_no_phase_is_passed_when_none_are_stored(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda: HINT)

    client.post(f"/api/runs/{RUN_ID}/steps/4/hint")

    assert calls == [(4, None, MODEL)]


def test_a_finished_phase_search_deletes_the_run_hints(run):
    run["hints"][(RUN_ID, 0)] = stored_hint(
        "done", datetime.now(timezone.utc), hint=HINT
    )
    run["hints"][(8, 0)] = stored_hint("done", datetime.now(timezone.utc), hint=HINT)
    started_at = db.start_phases(RUN_ID, MODEL, timedelta(minutes=12))

    db.finish_phases(RUN_ID, started_at, PHASES)

    assert (RUN_ID, 0) not in run["hints"]
    assert (8, 0) in run["hints"]
