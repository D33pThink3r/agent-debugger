"""Phases (#58) endpoints: POST /api/runs/{id}/phases starts finding a run's phases with the
Swiss AI model, and GET /api/runs/{id}/phases answers their state. phases.find_phases is
faked, and the database too (conftest's database fixture), so no test sends a request."""

from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import pytest

import llm_answers
import main
import phases
import swiss_ai
from conftest import client, stored_run

RUN_ID = 7
# A run with no steps: the 422 of POST /api/runs/{id}/phases.
EMPTY_RUN_ID = 8
STEP_COUNT = 5
MODEL = "test/model"
# An answer from phases.find_phases: five steps in three phases, and the third phase (verify,
# steps 5) returns to the second phase (verify, steps 4) and is a loop.
FIXED_ANSWER = [
    {
        "kind": "explore",
        "first_step": 1,
        "last_step": 2,
        "summary": "Read the widget code",
        "files": ["src/widget.py"],
        "concern": None,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    },
    {
        "kind": "change",
        "first_step": 3,
        "last_step": 3,
        "summary": "Changed the widget",
        "files": ["src/widget.py"],
        "concern": None,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    },
    {
        "kind": "verify",
        "first_step": 4,
        "last_step": 4,
        "summary": "Ran the tests",
        "files": [],
        "concern": None,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    },
    {
        "kind": "verify",
        "first_step": 5,
        "last_step": 5,
        "summary": "Ran the tests again without a change",
        "files": [],
        "concern": None,
        "returns_to": 2,
        "loop": True,
        "loop_reason": "Nothing changed since the earlier test run",
    },
]
LOOP = {
    "phase": 3,
    "returns_to": 2,
    "loop": True,
    "loop_reason": "Nothing changed since the earlier test run",
}


@pytest.fixture(autouse=True)
def swiss_ai_key(monkeypatch: pytest.MonkeyPatch):
    """Every test has a Swiss AI key, so POST gets past the 503. The tests of no key remove it."""
    monkeypatch.setenv("SWISSAI_API_KEYS", "test-key")
    monkeypatch.setenv("SWISSAI_PHASES_MODEL", MODEL)


@pytest.fixture
def run(database: dict) -> dict:
    """Run 7 is stored with STEP_COUNT steps, and run 8 with none."""
    database["runs"][RUN_ID] = stored_run(RUN_ID)
    database["steps"][RUN_ID] = [
        {"position": i, "kind": "edit", "text": "t", "command": "c", "output": "o",
         "is_error": None}
        for i in range(STEP_COUNT)
    ]
    database["runs"][EMPTY_RUN_ID] = stored_run(EMPTY_RUN_ID)
    return database


def stored_phases(status: str, started_at: datetime, **columns) -> dict:
    """A row of the phases table, as db.get_phases returns it (with stale left out)."""
    return {
        "status": status,
        "answer_state": "reading",
        "progress": 0,
        "phases": None,
        "model": MODEL,
        "error": None,
        "error_status": None,
        "started_at": started_at,
        "finished_at": None,
        **columns,
    }


def answer_with(
    monkeypatch: pytest.MonkeyPatch,
    answer: Callable[[Callable[[str, int], None]], list[dict]],
) -> list[tuple]:
    """Replace phases.find_phases with `answer`, which gets on_progress and returns the phases
    or raises. Returns the list that gets each search's (task, model, step count)."""
    calls = []

    def find_phases(task: str, steps: list[dict], model: str, on_progress) -> list[dict]:
        calls.append((task, model, len(steps)))
        return answer(on_progress)

    monkeypatch.setattr(phases, "find_phases", find_phases)
    return calls


def test_post_then_get_answers_the_done_phases(run, monkeypatch: pytest.MonkeyPatch):
    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        on_progress("writing", STEP_COUNT)
        return FIXED_ANSWER

    calls = answer_with(monkeypatch, answer)

    posted = client.post(f"/api/runs/{RUN_ID}/phases")
    got = client.get(f"/api/runs/{RUN_ID}/phases")

    assert posted.status_code == 202
    assert posted.json()["status"] == "running"
    assert calls == [("Fix the bug", MODEL, STEP_COUNT)]
    assert got.status_code == 200
    body = got.json()
    assert body["status"] == "done"
    assert body["answer_state"] is None
    assert body["progress"] == STEP_COUNT
    assert body["step_count"] == STEP_COUNT
    assert body["model"] == MODEL
    assert body["error"] is None
    assert body["phases"] == FIXED_ANSWER
    assert body["clusters"] == [[0], [1], [2, 3]]
    assert body["returns"] == [LOOP]
    assert body["loops"] == [LOOP]


def test_answer_state_is_reading_then_writing_while_the_search_runs(
    run, monkeypatch: pytest.MonkeyPatch
):
    seen = []

    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        seen.append(main.get_run_phases(RUN_ID))
        on_progress("writing", 2)
        seen.append(main.get_run_phases(RUN_ID))
        on_progress("writing", 4)
        seen.append(main.get_run_phases(RUN_ID))
        return FIXED_ANSWER

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/phases")

    assert [(s["status"], s["answer_state"], s["progress"]) for s in seen] == [
        ("running", "reading", 0),
        ("running", "writing", 2),
        ("running", "writing", 4),
    ]


def test_a_second_post_while_one_runs_starts_no_call(run, monkeypatch: pytest.MonkeyPatch):
    run["phases"][RUN_ID] = stored_phases(
        "running", datetime.now(timezone.utc), answer_state="writing", progress=3
    )
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)

    response = client.post(f"/api/runs/{RUN_ID}/phases")

    assert response.status_code == 200
    assert response.json()["status"] == "running"
    assert response.json()["answer_state"] == "writing"
    assert response.json()["progress"] == 3
    assert calls == []


def test_a_stale_running_row_is_reported_as_stopped_and_can_start_again(
    run, monkeypatch: pytest.MonkeyPatch
):
    an_hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    run["phases"][RUN_ID] = stored_phases(
        "running", an_hour_ago, answer_state="writing", progress=2
    )
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)

    stopped = client.get(f"/api/runs/{RUN_ID}/phases").json()
    restarted = client.post(f"/api/runs/{RUN_ID}/phases")

    assert stopped["status"] == "failed"
    assert stopped["answer_state"] is None
    assert stopped["error"] == main.STOPPED_MESSAGE
    assert stopped["error_status"] == 504
    assert restarted.status_code == 202
    assert len(calls) == 1
    assert client.get(f"/api/runs/{RUN_ID}/phases").json()["status"] == "done"


def test_a_rerun_after_done_replaces_the_phases(run, monkeypatch: pytest.MonkeyPatch):
    answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")
    new_answer = [{**FIXED_ANSWER[0], "last_step": STEP_COUNT, "returns_to": None}]
    answer_with(monkeypatch, lambda on_progress: new_answer)

    response = client.post(f"/api/runs/{RUN_ID}/phases")
    body = client.get(f"/api/runs/{RUN_ID}/phases").json()

    assert response.status_code == 202
    assert body["status"] == "done"
    assert body["phases"] == new_answer
    assert body["clusters"] == [[0]]
    assert body["loops"] == []


def test_a_rerun_in_progress_still_shows_the_last_phases(run, monkeypatch: pytest.MonkeyPatch):
    answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")
    seen = []

    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        seen.append(main.get_run_phases(RUN_ID))
        return [{**FIXED_ANSWER[0], "last_step": STEP_COUNT, "returns_to": None}]

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/phases")

    assert seen[0]["status"] == "running"
    assert seen[0]["answer_state"] == "reading"
    assert seen[0]["phases"] == FIXED_ANSWER
    assert seen[0]["clusters"] == [[0], [1], [2, 3]]


def test_a_failed_rerun_keeps_the_last_phases_next_to_its_error(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)
    client.post(f"/api/runs/{RUN_ID}/phases")

    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        raise swiss_ai.SwissAiRateLimitedError()

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/phases")
    body = client.get(f"/api/runs/{RUN_ID}/phases").json()

    assert body["status"] == "failed"
    assert body["error"] == swiss_ai.RATE_LIMITED_MESSAGE
    assert body["error_status"] == 429
    assert body["phases"] == FIXED_ANSWER
    assert body["clusters"] == [[0], [1], [2, 3]]
    assert body["loops"] == [LOOP]


@pytest.mark.parametrize("fails", [False, True], ids=["finish", "fail"])
def test_an_old_search_cannot_change_a_newer_one(
    run, monkeypatch: pytest.MonkeyPatch, fails: bool
):
    newer = datetime.now(timezone.utc)
    run["phases"][RUN_ID] = stored_phases(
        "running", newer, answer_state="writing", progress=3
    )
    before = dict(run["phases"][RUN_ID])

    def answer(on_progress: Callable[[str, int], None]) -> list[dict]:
        on_progress("writing", 5)
        if fails:
            raise llm_answers.BadAnswerError("Phase 2 has no summary")
        return FIXED_ANSWER

    answer_with(monkeypatch, answer)
    # The search that started before `newer`, as if a restart had started a new one since.
    main.find_and_store_phases(
        RUN_ID, newer - timedelta(minutes=1), "Fix the bug", run["steps"][RUN_ID], MODEL
    )

    assert run["phases"][RUN_ID] == before


def test_logged_out_post_is_refused_and_get_still_answers(run):
    main.app.dependency_overrides.clear()

    posted = client.post(f"/api/runs/{RUN_ID}/phases")
    got = client.get(f"/api/runs/{RUN_ID}/phases")

    assert posted.status_code == 401
    assert got.status_code == 200
    assert got.json()["status"] is None


def test_post_without_keys_is_503_and_stores_nothing(run, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SWISSAI_API_KEYS")
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)

    response = client.post(f"/api/runs/{RUN_ID}/phases")

    assert response.status_code == 503
    assert response.json() == {"detail": swiss_ai.NOT_CONFIGURED_MESSAGE}
    assert run["phases"] == {}
    assert calls == []


def test_an_unknown_run_is_404(run):
    assert client.get("/api/runs/999/phases").status_code == 404
    assert client.post("/api/runs/999/phases").status_code == 404


def test_a_run_without_steps_is_422(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANSWER)

    response = client.post(f"/api/runs/{EMPTY_RUN_ID}/phases")

    assert response.status_code == 422
    assert response.json() == {"detail": phases.NO_STEPS_MESSAGE}
    assert calls == []


@pytest.mark.parametrize(
    ("error", "error_status", "message"),
    [
        (swiss_ai.SwissAiRateLimitedError(), 429, swiss_ai.RATE_LIMITED_MESSAGE),
        (swiss_ai.SwissAiAccessError(), 502, swiss_ai.ACCESS_MESSAGE),
        (
            llm_answers.BadAnswerError("Phase 2 has no summary"),
            502,
            "Phase 2 has no summary",
        ),
        (
            llm_answers.AnswerTooSlowError(
                "The AI took more than 5 minutes to answer. Try again"
            ),
            504,
            "The AI took more than 5 minutes to answer. Try again",
        ),
        (RuntimeError("boom"), 500, main.PHASES_FAILED_MESSAGE),
    ],
)
def test_a_failed_call_is_stored_with_its_reason_and_status(
    run, monkeypatch: pytest.MonkeyPatch, error: Exception, error_status: int, message: str
):
    def answer(on_progress: Callable[[int], None]) -> list[dict]:
        raise error

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/phases")
    body = client.get(f"/api/runs/{RUN_ID}/phases").json()

    assert body["status"] == "failed"
    assert body["error"] == message
    assert body["error_status"] == error_status
    assert body["phases"] is None
    assert body["clusters"] is None


def test_a_run_never_started_has_no_phases_yet(run):
    body = client.get(f"/api/runs/{RUN_ID}/phases").json()

    assert body == {
        "status": None,
        "answer_state": None,
        "progress": 0,
        "step_count": STEP_COUNT,
        "model": None,
        "error": None,
        "error_status": None,
        "started_at": None,
        "finished_at": None,
        "phases": None,
        "clusters": None,
        "returns": None,
        "loops": None,
    }
