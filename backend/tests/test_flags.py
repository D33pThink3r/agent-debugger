"""Failure flags (#22): the error streak detector (flags.py), and GET /api/runs/{id}/flags
and PUT /api/flags/{id}/verdict with the database faked."""

import pytest

import db
import main
from conftest import client
from flags import AI_PHASES, ERROR_STREAK, Finding, concern_findings, detect_error_streaks


def results(*values: str) -> list[dict]:
    """Steps with these results, as the detectors get them (other fields left out)."""
    return [{"position": i, "result": r} for i, r in enumerate(values)]


def test_three_errors_in_a_row_are_one_streak():
    found = detect_error_streaks(results("success", "error", "error", "error", "unknown"))

    assert found == [
        Finding(
            ERROR_STREAK,
            [1, 2, 3],
            "Steps 2 to 4 failed one after another (3 errors in a row)",
        )
    ]


def test_two_errors_in_a_row_are_not_a_streak():
    assert detect_error_streaks(results("error", "error", "success", "error")) == []


@pytest.mark.parametrize("breaker", ["success", "unknown"])
def test_any_other_result_ends_a_streak(breaker):
    found = detect_error_streaks(results("error", "error", breaker, "error", "error"))

    assert found == []


def test_a_streak_at_the_end_and_two_streaks_are_both_found():
    found = detect_error_streaks(
        results("error", "error", "error", "success", "error", "error", "error", "error")
    )

    assert [f.step_positions for f in found] == [[0, 1, 2], [4, 5, 6, 7]]


def phase(first_step: int, last_step: int, concern: str | None) -> dict:
    """A phase as the AI model's answer gives it (other fields left out)."""
    return {"first_step": first_step, "last_step": last_step, "concern": concern}


def test_a_concern_is_a_flag_on_its_phases_steps_with_the_text_stripped():
    found = concern_findings([phase(2, 4, "  Never ran the tests \n")])

    assert found == [Finding(AI_PHASES, [1, 2, 3], "Never ran the tests")]


def test_phases_without_a_concern_or_with_a_blank_one_give_no_flag():
    found = concern_findings(
        [phase(1, 1, None), phase(2, 2, ""), phase(3, 3, "  \n"), phase(4, 5, "Looped")]
    )

    assert found == [Finding(AI_PHASES, [3, 4], "Looped")]


def test_no_stored_phases_give_no_flags():
    assert concern_findings(None) == []


# A stored run as db.get_run returns it: two error commands and an edit rejected for a
# syntax error, in a row, so the error streak detector flags steps 0 to 2.
RUN = {
    "id": 7,
    "instance_id": "task",
    "task": "Fix the bug",
    "model_name": "m",
    "solved": False,
    "exit_status": None,
    "imported_at": "2026-12-06T10:00:00+00:00",
    "score": None,
    "nebius_row": 1,
    "swe_chat_session": None,
    "steps": [
        {
            "position": 0,
            "kind": "command",
            "text": "",
            "command": "python a.py",
            "output": "Traceback (most recent call last):",
            "is_error": None,
        },
        {
            "position": 1,
            "kind": "command",
            "text": "",
            "command": "python a.py",
            "output": "Traceback (most recent call last):",
            "is_error": None,
        },
        {
            "position": 2,
            "kind": "edit",
            "text": "",
            "command": "edit 1:1",
            "output": "Your proposed edit has introduced new syntax error(s)",
            "is_error": None,
        },
    ],
}

STORED_FLAG = {
    "id": 3,
    "detector": ERROR_STREAK,
    "step_positions": [0, 1, 2],
    "summary": "Steps 1 to 3 failed one after another (3 errors in a row)",
    "verdict": None,
}


@pytest.fixture
def stored(monkeypatch: pytest.MonkeyPatch) -> list:
    """Fake the run and the flag tables; return the findings save_flags was given."""
    saved: list = []
    monkeypatch.setattr(
        db,
        "get_run",
        lambda run_id: (
            dict(RUN, steps=[dict(s) for s in RUN["steps"]]) if run_id == 7 else None
        ),
    )
    monkeypatch.setattr(
        db, "save_flags", lambda run_id, findings: saved.append((run_id, findings))
    )
    monkeypatch.setattr(db, "list_flags", lambda run_id: [STORED_FLAG])
    monkeypatch.setattr(db, "get_phases", lambda run_id, stale_after: None)
    return saved


def test_listing_flags_runs_the_detectors_and_saves_their_findings(stored):
    response = client.get("/api/runs/7/flags")

    assert response.status_code == 200
    assert response.json() == [STORED_FLAG]
    run_id, findings = stored[0]
    assert run_id == 7
    assert [f.step_positions for f in findings] == [[0, 1, 2]]


def test_flags_of_a_run_that_does_not_exist_are_a_404(stored):
    assert client.get("/api/runs/8/flags").status_code == 404


def test_listing_flags_needs_no_login(stored):
    main.app.dependency_overrides.clear()

    assert client.get("/api/runs/7/flags").status_code == 200


@pytest.mark.parametrize("verdict", ["confirmed", "rejected", None])
def test_setting_a_verdict_answers_the_flag(monkeypatch, verdict):
    calls = []

    def fake_set(flag_id, value):
        calls.append((flag_id, value))
        return dict(STORED_FLAG, verdict=value)

    monkeypatch.setattr(db, "set_flag_verdict", fake_set)

    response = client.put("/api/flags/3/verdict", json={"verdict": verdict})

    assert response.status_code == 200
    assert response.json()["verdict"] == verdict
    assert calls == [(3, verdict)]


def test_an_unknown_verdict_is_refused(monkeypatch):
    monkeypatch.setattr(db, "set_flag_verdict", lambda *a: pytest.fail("stored"))

    assert client.put("/api/flags/3/verdict", json={"verdict": "maybe"}).status_code == 422


def test_a_verdict_on_a_missing_flag_is_a_404(monkeypatch):
    monkeypatch.setattr(db, "set_flag_verdict", lambda *a: None)

    assert (
        client.put("/api/flags/99/verdict", json={"verdict": "confirmed"}).status_code
        == 404
    )


def test_setting_a_verdict_needs_a_login(monkeypatch):
    main.app.dependency_overrides.clear()
    monkeypatch.setattr(db, "set_flag_verdict", lambda *a: pytest.fail("stored"))

    assert (
        client.put("/api/flags/3/verdict", json={"verdict": "confirmed"}).status_code == 401
    )


def test_a_stored_flag_the_detectors_no_longer_find_is_not_listed(stored, monkeypatch):
    # A flag from an older rule, on steps the error streak detector doesn't flag today.
    old = dict(STORED_FLAG, id=4, step_positions=[1, 2], verdict="rejected")
    monkeypatch.setattr(db, "list_flags", lambda run_id: [STORED_FLAG, old])

    listed = client.get("/api/runs/7/flags").json()

    assert [f["id"] for f in listed] == [3]
