"""Analysis (#61) endpoints: POST /api/runs/{id}/analysis starts analysing a run with the Swiss AI
model (analysis.find_analysis), and GET /api/runs/{id}/analysis answers its state. The model is
faked, and the database too (conftest's database fixture), so no test sends a request."""

from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import pytest

import analysis
import llm_answers
import main
import swiss_ai
from conftest import PATCH, client, stored_run

RUN_ID = 7
# A SWE-chat run: it has no reference fix, so the analysis is refused with 404.
SWE_CHAT_RUN_ID = 8
# A dataset run whose task the dataset has no row for: 404 as well.
NOT_IN_DATASET_RUN_ID = 9
# A dataset run whose task has no stored reference fix, and Hugging Face can't be reached:
# POST answers 502, GET answers with no analysis yet.
NO_REFERENCE_RUN_ID = 10
# A run with a reference fix but no phases: POST answers 409.
NO_PHASES_RUN_ID = 11
STEP_COUNT = 5
MODEL = "test/model"
# The phases of run 7 (its phase search is done): two phases over the five steps.
PHASES = [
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
        "last_step": 5,
        "summary": "Changed the widget and ran no test",
        "files": ["src/widget.py"],
        "concern": "The change was never tested",
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    },
]
# An analysis from analysis.find_analysis, with the off-track steps it adds.
FIXED_ANALYSIS = {
    "off_track_phase": 1,
    "conclusion": "The run changed the widget and never checked the change.",
    "claims": [
        {"text": "The widget was changed without a test run", "steps": [3]},
        {"text": "The run stopped after the change", "steps": [5]},
    ],
    "differently": "The reference fix also changes the widget's default value.",
    "dropped_claims": 0,
    "off_track_steps": [3, 5],
}


@pytest.fixture(autouse=True)
def swiss_ai_key(monkeypatch: pytest.MonkeyPatch):
    """Every test has a Swiss AI key and an analysis model, so POST gets past the 503. The
    tests of no key remove it."""
    monkeypatch.setenv("SWISSAI_API_KEYS", "test-key")
    monkeypatch.setenv("SWISSAI_ANALYSIS_MODEL", MODEL)


def reference_row(instance_id: str) -> dict:
    """A task's stored reference fix, as db.get_task returns it, found in the dataset."""
    return {
        "instance_id": instance_id,
        "found": True,
        "reference_patch": PATCH,
        "test_patch": None,
        "fail_to_pass": ["tests/test_widget.py::test_fix"],
        "pass_to_pass": ["tests/test_widget.py::test_other"],
    }


@pytest.fixture
def run(database: dict) -> dict:
    """Run 7 has STEP_COUNT steps, a reference fix and done phases. The other runs are for the
    refusals: a SWE-chat run, a task not in the dataset, a task with no stored reference fix,
    and a run with a reference fix but no phases."""
    database["runs"][RUN_ID] = stored_run(RUN_ID)
    database["steps"][RUN_ID] = [
        {"position": i, "kind": "edit", "text": "t", "command": "c", "output": "o",
         "is_error": None}
        for i in range(STEP_COUNT)
    ]
    database["tasks"]["task-7"] = reference_row("task-7")
    database["phases"][RUN_ID] = {
        "status": "done",
        "answer_state": None,
        "progress": STEP_COUNT,
        "phases": PHASES,
        "model": "test/phases",
        "error": None,
        "error_status": None,
        "started_at": datetime.now(timezone.utc),
        "finished_at": datetime.now(timezone.utc),
    }
    database["runs"][SWE_CHAT_RUN_ID] = stored_run(SWE_CHAT_RUN_ID, source="swe-chat")
    database["runs"][NOT_IN_DATASET_RUN_ID] = stored_run(NOT_IN_DATASET_RUN_ID)
    database["tasks"]["task-9"] = {
        "instance_id": "task-9",
        "found": False,
        "reference_patch": None,
        "test_patch": None,
        "fail_to_pass": None,
        "pass_to_pass": None,
    }
    database["runs"][NO_REFERENCE_RUN_ID] = stored_run(NO_REFERENCE_RUN_ID)
    database["runs"][NO_PHASES_RUN_ID] = stored_run(NO_PHASES_RUN_ID)
    database["tasks"]["task-11"] = reference_row("task-11")
    return database


def stored_analysis(status: str, started_at: datetime, **columns) -> dict:
    """A row of the analyses table, as db.get_analysis returns it (with stale left out)."""
    return {
        "status": status,
        "answer_state": "reading",
        "progress": 0,
        "analysis": None,
        "model": MODEL,
        "error": None,
        "error_status": None,
        "started_at": started_at,
        "finished_at": None,
        **columns,
    }


def answer_with(
    monkeypatch: pytest.MonkeyPatch,
    answer: Callable[[Callable[[str, int], None]], dict],
) -> list[tuple]:
    """Replace analysis.find_analysis with `answer`, which gets on_progress and returns the
    analysis or raises. Returns the list that gets each call's (task, model, step count, phase
    count, solved)."""
    calls = []

    def find_analysis(
        task: str, steps: list[dict], phases: list[dict], outcome: dict, model: str, on_progress
    ) -> dict:
        calls.append(
            (task, model, len(steps), len(phases), outcome["judgement"]["solved"])
        )
        return answer(on_progress)

    monkeypatch.setattr(analysis, "find_analysis", find_analysis)
    return calls


def test_post_then_get_answers_the_done_analysis(run, monkeypatch: pytest.MonkeyPatch):
    def answer(on_progress: Callable[[str, int], None]) -> dict:
        on_progress("writing", 2)
        return FIXED_ANALYSIS

    calls = answer_with(monkeypatch, answer)

    posted = client.post(f"/api/runs/{RUN_ID}/analysis")
    got = client.get(f"/api/runs/{RUN_ID}/analysis")

    assert posted.status_code == 202
    assert posted.json()["status"] == "running"
    assert calls == [("Fix the bug", MODEL, STEP_COUNT, 2, False)]
    assert got.status_code == 200
    body = got.json()
    assert body["status"] == "done"
    assert body["answer_state"] is None
    assert body["model"] == MODEL
    assert body["error"] is None
    assert body["analysis"] == FIXED_ANALYSIS


def test_answer_state_is_reading_then_writing_while_the_analysis_runs(
    run, monkeypatch: pytest.MonkeyPatch
):
    seen = []

    def answer(on_progress: Callable[[str, int], None]) -> dict:
        seen.append(main.get_run_analysis(RUN_ID))
        on_progress("writing", 2)
        seen.append(main.get_run_analysis(RUN_ID))
        on_progress("writing", 4)
        seen.append(main.get_run_analysis(RUN_ID))
        return FIXED_ANALYSIS

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/analysis")

    assert [(s["status"], s["answer_state"], s["progress"]) for s in seen] == [
        ("running", "reading", 0),
        ("running", "writing", 2),
        ("running", "writing", 4),
    ]


def test_a_second_post_while_one_runs_starts_no_call(run, monkeypatch: pytest.MonkeyPatch):
    run["analyses"][RUN_ID] = stored_analysis(
        "running", datetime.now(timezone.utc), answer_state="writing", progress=3
    )
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)

    response = client.post(f"/api/runs/{RUN_ID}/analysis")

    assert response.status_code == 200
    assert response.json()["status"] == "running"
    assert response.json()["answer_state"] == "writing"
    assert response.json()["progress"] == 3
    assert calls == []


def test_a_stale_running_row_is_reported_as_stopped_and_can_start_again(
    run, monkeypatch: pytest.MonkeyPatch
):
    an_hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    run["analyses"][RUN_ID] = stored_analysis(
        "running", an_hour_ago, answer_state="writing", progress=2
    )
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)

    stopped = client.get(f"/api/runs/{RUN_ID}/analysis").json()
    restarted = client.post(f"/api/runs/{RUN_ID}/analysis")

    assert stopped["status"] == "failed"
    assert stopped["answer_state"] is None
    assert stopped["error"] == main.ANALYSIS_STOPPED_MESSAGE
    assert stopped["error_status"] == 504
    assert restarted.status_code == 202
    assert len(calls) == 1
    assert client.get(f"/api/runs/{RUN_ID}/analysis").json()["status"] == "done"


def test_a_rerun_after_done_replaces_the_analysis(run, monkeypatch: pytest.MonkeyPatch):
    answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)
    client.post(f"/api/runs/{RUN_ID}/analysis")
    new_analysis = {**FIXED_ANALYSIS, "conclusion": "A new reading of the run."}
    answer_with(monkeypatch, lambda on_progress: new_analysis)

    response = client.post(f"/api/runs/{RUN_ID}/analysis")
    body = client.get(f"/api/runs/{RUN_ID}/analysis").json()

    assert response.status_code == 202
    assert body["status"] == "done"
    assert body["analysis"] == new_analysis


def test_a_rerun_in_progress_still_shows_the_last_analysis(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)
    client.post(f"/api/runs/{RUN_ID}/analysis")
    seen = []

    def answer(on_progress: Callable[[str, int], None]) -> dict:
        seen.append(main.get_run_analysis(RUN_ID))
        return {**FIXED_ANALYSIS, "conclusion": "A new reading of the run."}

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/analysis")

    assert seen[0]["status"] == "running"
    assert seen[0]["answer_state"] == "reading"
    assert seen[0]["analysis"] == FIXED_ANALYSIS


def test_a_failed_rerun_keeps_the_last_analysis_next_to_its_error(
    run, monkeypatch: pytest.MonkeyPatch
):
    answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)
    client.post(f"/api/runs/{RUN_ID}/analysis")

    def answer(on_progress: Callable[[str, int], None]) -> dict:
        raise swiss_ai.SwissAiRateLimitedError()

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/analysis")
    body = client.get(f"/api/runs/{RUN_ID}/analysis").json()

    assert body["status"] == "failed"
    assert body["error"] == swiss_ai.RATE_LIMITED_MESSAGE
    assert body["error_status"] == 429
    assert body["analysis"] == FIXED_ANALYSIS


@pytest.mark.parametrize("fails", [False, True], ids=["finish", "fail"])
def test_an_old_analysis_cannot_change_a_newer_one(
    run, monkeypatch: pytest.MonkeyPatch, fails: bool
):
    newer = datetime.now(timezone.utc)
    run["analyses"][RUN_ID] = stored_analysis(
        "running", newer, answer_state="writing", progress=3
    )
    before = dict(run["analyses"][RUN_ID])

    def answer(on_progress: Callable[[str, int], None]) -> dict:
        on_progress("writing", 5)
        if fails:
            raise analysis.BadAnswerError("The answer has no conclusion")
        return FIXED_ANALYSIS

    answer_with(monkeypatch, answer)
    # The analysis that started before `newer`, as if a restart had started a new one since.
    main.find_and_store_analysis(
        RUN_ID,
        newer - timedelta(minutes=1),
        "Fix the bug",
        run["steps"][RUN_ID],
        PHASES,
        main.get_run_outcome(RUN_ID),
        MODEL,
    )

    assert run["analyses"][RUN_ID] == before


def test_logged_out_post_is_refused_and_get_still_answers(run):
    main.app.dependency_overrides.clear()

    posted = client.post(f"/api/runs/{RUN_ID}/analysis")
    got = client.get(f"/api/runs/{RUN_ID}/analysis")

    assert posted.status_code == 401
    assert got.status_code == 200
    assert got.json()["status"] is None


def test_post_without_keys_is_503_and_stores_nothing(run, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SWISSAI_API_KEYS")
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)

    response = client.post(f"/api/runs/{RUN_ID}/analysis")

    assert response.status_code == 503
    assert response.json() == {"detail": swiss_ai.NOT_CONFIGURED_MESSAGE}
    assert run["analyses"] == {}
    assert calls == []


def test_an_unknown_run_is_404(run):
    assert client.get("/api/runs/999/analysis").status_code == 404
    assert client.post("/api/runs/999/analysis").status_code == 404


@pytest.mark.parametrize("run_id", [SWE_CHAT_RUN_ID, NOT_IN_DATASET_RUN_ID])
def test_a_run_without_a_reference_fix_is_404(
    run, monkeypatch: pytest.MonkeyPatch, run_id: int
):
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)

    posted = client.post(f"/api/runs/{run_id}/analysis")
    got = client.get(f"/api/runs/{run_id}/analysis")

    assert posted.status_code == 404
    assert posted.json() == {"detail": analysis.NO_REFERENCE_MESSAGE}
    assert got.status_code == 404
    assert got.json() == {"detail": analysis.NO_REFERENCE_MESSAGE}
    assert calls == []


def test_a_reference_fix_that_cannot_be_fetched_is_502_for_post(
    run, monkeypatch: pytest.MonkeyPatch
):
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)

    posted = client.post(f"/api/runs/{NO_REFERENCE_RUN_ID}/analysis")
    got = client.get(f"/api/runs/{NO_REFERENCE_RUN_ID}/analysis")

    assert posted.status_code == 502
    assert posted.json() == {"detail": main.REFERENCE_UNAVAILABLE_MESSAGE}
    assert got.status_code == 200
    assert got.json()["status"] is None
    assert calls == []


def test_a_run_without_phases_is_409(run, monkeypatch: pytest.MonkeyPatch):
    calls = answer_with(monkeypatch, lambda on_progress: FIXED_ANALYSIS)

    response = client.post(f"/api/runs/{NO_PHASES_RUN_ID}/analysis")

    assert response.status_code == 409
    assert response.json() == {"detail": analysis.NO_PHASES_MESSAGE}
    assert run["analyses"] == {}
    assert calls == []


@pytest.mark.parametrize(
    ("error", "error_status", "message"),
    [
        (swiss_ai.SwissAiRateLimitedError(), 429, swiss_ai.RATE_LIMITED_MESSAGE),
        (swiss_ai.SwissAiAccessError(), 502, swiss_ai.ACCESS_MESSAGE),
        (
            analysis.BadAnswerError("The answer has no conclusion"),
            502,
            "The answer has no conclusion",
        ),
        (
            llm_answers.AnswerTooSlowError(llm_answers.TOO_SLOW_MESSAGE),
            504,
            llm_answers.TOO_SLOW_MESSAGE,
        ),
        (RuntimeError("boom"), 500, main.ANALYSIS_FAILED_MESSAGE),
    ],
)
def test_a_failed_call_is_stored_with_its_reason_and_status(
    run, monkeypatch: pytest.MonkeyPatch, error: Exception, error_status: int, message: str
):
    def answer(on_progress: Callable[[str, int], None]) -> dict:
        raise error

    answer_with(monkeypatch, answer)

    client.post(f"/api/runs/{RUN_ID}/analysis")
    body = client.get(f"/api/runs/{RUN_ID}/analysis").json()

    assert body["status"] == "failed"
    assert body["error"] == message
    assert body["error_status"] == error_status
    assert body["analysis"] is None


def test_a_run_never_started_has_no_analysis_yet(run):
    body = client.get(f"/api/runs/{RUN_ID}/analysis").json()

    assert body == {
        "status": None,
        "answer_state": None,
        "progress": 0,
        "model": None,
        "error": None,
        "error_status": None,
        "started_at": None,
        "finished_at": None,
        "analysis": None,
    }
