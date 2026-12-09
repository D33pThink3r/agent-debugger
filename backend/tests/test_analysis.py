"""Analysis (#61): the pure logic of analysis.py, with no network and no database. The model's
answer is fixed, and find_analysis gets a fake chat_stream that yields it in small pieces."""

import json

import pytest

import analysis
from analysis import (
    MAX_CLAIMS,
    MAX_HUNK_CHARS,
    MAX_HUNKS,
    NO_PHASES_MESSAGE,
    SYSTEM_PROMPT,
    BadAnswerError,
    add_off_track_steps,
    build_messages,
    check_analysis,
    claims_written,
    configured_model,
    describe_outcome,
    describe_phases,
    find_analysis,
    step_ranges,
)
from llm_answers import MAX_ANSWER_SECONDS, AnswerTooSlowError
from phases import MAX_TASK_CHARS


def steps(count: int) -> list[dict]:
    """A run of count steps, as db.get_steps returns them (positions from 0)."""
    return [
        {"position": i, "kind": "edit", "text": f"Reason {i}", "command": None, "output": None}
        for i in range(count)
    ]


class FakeStream:
    """A chat_stream that answers from a list, one answer per call, in pieces of 7 characters
    so that the progress is seen growing. It records the messages of every call."""

    def __init__(self, *answers: str) -> None:
        self.answers = list(answers)
        self.calls: list[list[dict]] = []

    def __call__(self, messages: list[dict], model: str | None = None):
        self.calls.append(messages)
        answer = self.answers.pop(0)
        for i in range(0, len(answer), 7):
            yield answer[i : i + 7]


class FakeClock:
    """A clock that only moves when a test moves it, in seconds."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def hunk(index: int = 0, **extra) -> dict:
    """One hunk of a patch, as GET /api/runs/{id}/outcome gives it, with a small text."""
    return {
        "index": index,
        "old_start": 7,
        "old_lines": 3,
        "text": "-old\n+new\n",
        "matching_edits": None,
        "rejected_attempts": None,
        **extra,
    }


# A failed run: the outcome as the endpoint answers it, with every kind of evidence.
OUTCOME = {
    "judgement": {"solved": False},
    "exit_status": "submitted (exit_context)",
    "evaluation": {
        "parsed": True,
        "summary_line": "1 failed, 7 passed",
        "counts": {"failed": 1, "passed": 7},
    },
    "patch": {
        "files": [
            {
                "path": "src/widget.py",
                "new_file": False,
                "scratch": False,
                "hunks": [
                    {
                        "index": 0,
                        "old_start": 7,
                        "old_lines": 3,
                        "text": "-old\n+new\n",
                        "matching_edits": [{"position": 12, "match": "exact"}],
                        "rejected_attempts": [
                            {"position": 15, "result": "rejected"},
                            {"position": 16, "result": "rejected"},
                            {"position": 17, "result": "rejected"},
                            {"position": 18, "result": "outcome_unknown"},
                        ],
                    }
                ],
            },
            {"path": "reproduce.py", "new_file": True, "scratch": True, "hunks": []},
        ]
    },
    "reference": {
        "found": True,
        "files": [
            {
                "path": "src/widget.py",
                "ignored": False,
                "hunks": [
                    {"index": 0, "old_start": 816, "old_lines": 2, "text": "-    assert x\n"}
                ],
            },
            {
                "path": "src/version.py",
                "ignored": True,
                "hunks": [{"index": 0, "old_start": 1, "old_lines": 1, "text": "-a\n+b\n"}],
            },
        ],
        "target_results": {"passed": [], "failed": ["t::test_invalid"], "not_reported": []},
        "kept_failed": [],
        "kept_tests_count": 5,
    },
    "reference_comparison": {
        "files": [
            {
                "path": "src/widget.py",
                "in_final_patch": True,
                "in_reference": True,
                "overlaps": False,
                "distance_lines": 803,
            }
        ]
    },
    "summary": {
        "headline": "src/widget.py was changed about 800 lines away",
        "evidence": [
            {"text": "Target test failed", "steps": []},
            {"text": "Edit rejected", "steps": [15, 16, 17]},
        ],
    },
}

# The stored phases of a run of 20 steps, as phases.py gives them with last_step.
PHASES = [
    {
        "kind": "explore",
        "first_step": 1,
        "last_step": 4,
        "summary": "Reads the widget code.",
        "files": [],
        "concern": None,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    },
    {
        "kind": "change",
        "first_step": 5,
        "last_step": 11,
        "summary": "Edits the check.",
        "files": ["src/widget.py"],
        "concern": None,
        "returns_to": None,
        "loop": False,
        "loop_reason": None,
    },
    {
        "kind": "verify",
        "first_step": 12,
        "last_step": 20,
        "summary": "Runs the test again.",
        "files": [],
        "concern": None,
        "returns_to": 1,
        "loop": True,
        "loop_reason": "Same error twice.",
    },
]

TASK = "Fix the widget"


def outcome(**changes) -> dict:
    """OUTCOME with some keys replaced."""
    return {**OUTCOME, **changes}


# step_ranges


@pytest.mark.parametrize(
    "numbers, text",
    [
        ([16, 17, 18, 20], "16-18, 20"),
        ([5], "5"),
        ([], ""),
        ([3, 1, 2, 2], "1-3"),
        ([7, 9], "7, 9"),
    ],
)
def test_step_ranges_writes_consecutive_numbers_as_ranges(numbers, text):
    assert step_ranges(numbers) == text


# claims_written


def test_claims_written_counts_the_claims_whose_steps_have_started():
    partial = '{"off_track_phase": 1, "claims": [{"text": "a", "steps": [3, 4]}, {"text": "b", "steps": ['

    assert claims_written(partial) == 2


def test_claims_written_is_zero_before_any_steps_list():
    assert claims_written('{"claims": [{"text": "a", "ste') == 0


# configured_model


def test_configured_model_is_the_default_without_the_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SWISSAI_ANALYSIS_MODEL", raising=False)

    assert configured_model() == analysis.DEFAULT_MODEL


def test_configured_model_reads_the_env_stripped(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_ANALYSIS_MODEL", "  some/model  ")

    assert configured_model() == "some/model"


def test_configured_model_is_the_default_for_a_blank_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_ANALYSIS_MODEL", "   ")

    assert configured_model() == analysis.DEFAULT_MODEL


# describe_outcome


def test_describe_outcome_gives_the_judgement_and_the_hidden_tests():
    text = describe_outcome(OUTCOME)

    assert text.startswith("Judgement: failed (by the hidden tests).\nExit status: submitted (exit_context)")
    assert "Hidden tests: 1 failed, 7 passed" in text


def test_describe_outcome_says_solved_for_a_solved_run():
    text = describe_outcome(outcome(judgement={"solved": True}))

    assert "Judgement: solved (by the hidden tests)." in text


def test_describe_outcome_says_no_evaluation_log_without_an_evaluation():
    assert "Hidden tests: no evaluation log" in describe_outcome(outcome(evaluation=None))


def test_describe_outcome_says_no_evaluation_log_for_an_unparsed_evaluation():
    evaluation = {"parsed": False, "summary_line": None, "counts": {}}

    assert "Hidden tests: no evaluation log" in describe_outcome(outcome(evaluation=evaluation))


def test_describe_outcome_says_no_summary_line_when_parsed_without_one():
    evaluation = {"parsed": True, "summary_line": None, "counts": {}}

    assert "Hidden tests: no summary line" in describe_outcome(outcome(evaluation=evaluation))


def test_describe_outcome_lists_target_tests_and_kept_tests():
    reference = {
        **OUTCOME["reference"],
        "target_results": {
            "passed": ["t::test_ok"],
            "failed": ["t::test_invalid"],
            "not_reported": ["t::test_gone"],
        },
        "kept_failed": ["t::test_kept"],
    }

    text = describe_outcome(outcome(reference=reference))

    assert "Target tests (the reference fix makes these pass):" in text
    assert "- t::test_ok: passed" in text
    assert "- t::test_invalid: failed" in text
    assert "- t::test_gone: not reported" in text
    assert "Kept tests that broke:\n- t::test_kept" in text


def test_describe_outcome_says_no_kept_test_broke_when_none_did():
    assert "Kept tests that broke: none" in describe_outcome(OUTCOME)


def test_describe_outcome_shows_the_hunks_of_the_final_patch_with_their_edits():
    text = describe_outcome(OUTCOME)

    assert "Final patch:" in text
    assert "- src/widget.py hunk 1 (old lines 7-9):\n-old\n+new" in text
    assert "  Matching edits: step 13 (exact)" in text
    assert "  Rejected attempts: steps 16-18" in text
    assert "  No output recorded: steps 19" in text


def test_describe_outcome_does_not_show_the_text_of_a_scratch_file():
    text = describe_outcome(OUTCOME)

    assert "- reproduce.py: scratch file, not shown" in text


def test_describe_outcome_shows_the_reference_hunks_but_not_ignored_files():
    text = describe_outcome(OUTCOME)

    assert "Reference fix:" in text
    assert "src/widget.py hunk 1 (old lines 816-817):" in text
    assert "src/version.py" not in text


def test_describe_outcome_compares_the_placement():
    text = describe_outcome(OUTCOME)

    assert "Placement against the reference fix:\n- src/widget.py: about 803 lines apart" in text


def test_describe_outcome_gives_the_outcome_summary_with_its_steps():
    text = describe_outcome(OUTCOME)

    assert "Outcome summary: src/widget.py was changed about 800 lines away" in text
    assert "- Target test failed" in text
    assert "- Edit rejected (steps 16-18)" in text


def test_describe_outcome_says_none_without_a_reference_fix():
    text = describe_outcome(outcome(reference=None))

    assert "Reference fix: none" in text
    assert "Target tests" not in text


def test_describe_outcome_says_none_when_the_reference_is_not_found():
    reference = {**OUTCOME["reference"], "found": False}

    assert "Reference fix: none" in describe_outcome(outcome(reference=reference))


def test_describe_outcome_says_none_without_a_patch():
    assert "Final patch: none" in describe_outcome(outcome(patch=None))


def test_describe_outcome_says_an_unreadable_patch_is_not_a_diff():
    text = describe_outcome(outcome(patch={"files": None, "unparsed": True}))

    assert "Final patch: can't be read as a diff" in text


def test_describe_outcome_caps_the_hunks_shown_and_counts_the_rest():
    files = [
        {
            "path": "a.py",
            "new_file": False,
            "scratch": False,
            "hunks": [hunk(i) for i in range(MAX_HUNKS + 2)],
        }
    ]

    text = describe_outcome(outcome(patch={"files": files}))

    assert f"a.py hunk {MAX_HUNKS} (old lines 7-9):" in text
    assert f"a.py hunk {MAX_HUNKS + 1} (" not in text
    assert "… and 2 more hunks" in text


def test_describe_outcome_cuts_a_long_hunk_text():
    long_text = "+" + "x" * MAX_HUNK_CHARS

    files = [{"path": "a.py", "new_file": False, "scratch": False, "hunks": [hunk(0, text=long_text)]}]

    text = describe_outcome(outcome(patch={"files": files}))

    assert "+" + "x" * (MAX_HUNK_CHARS - 1) + " …[cut]" in text
    assert "x" * (MAX_HUNK_CHARS + 1) not in text


# describe_phases


def test_describe_phases_gives_one_line_per_phase_with_its_extras():
    text = describe_phases(PHASES)

    assert text == (
        "Phase 1 [explore] steps 1-4: Reads the widget code.\n"
        "Phase 2 [change] steps 5-11: Edits the check. Files: src/widget.py.\n"
        "Phase 3 [verify] steps 12-20: Runs the test again. Returns to phase 2. "
        "Loop: Same error twice."
    )


def test_describe_phases_shows_a_concern_and_a_single_step_phase():
    phase = {
        **PHASES[0],
        "first_step": 3,
        "last_step": 3,
        "concern": "Ignored the failing assert.",
    }

    assert describe_phases([phase]) == (
        "Phase 1 [explore] step 3: Reads the widget code. Concern: Ignored the failing assert."
    )


def test_describe_phases_starts_at_phase_1_and_counts_a_return_to_from_1():
    phase = {**PHASES[0], "returns_to": 0}

    text = describe_phases([phase])

    assert text.startswith("Phase 1 [")
    assert "Returns to phase 1." in text


# build_messages


def test_build_messages_has_the_system_prompt_and_a_user_message():
    messages = build_messages(TASK, steps(20), PHASES, OUTCOME)

    assert [m["role"] for m in messages] == ["system", "user"]
    assert messages[0]["content"] == SYSTEM_PROMPT


def test_build_messages_lists_the_outcome_phases_and_numbered_steps():
    content = build_messages(TASK, steps(20), PHASES, OUTCOME)[1]["content"]

    assert content.startswith("Task:\nFix the widget\n\nOutcome:\nJudgement: failed")
    assert "Phases (3, numbered from 1):\nPhase 1 [explore] steps 1-4:" in content
    assert "Steps (20):\nStep 1 [kind:" in content


def test_build_messages_ends_with_the_run_and_its_outcome():
    content = build_messages(TASK, steps(20), PHASES, OUTCOME)[1]["content"]

    assert content.endswith(
        "The run has 20 steps and 3 phases; it was failed."
    )


def test_build_messages_says_solved_for_a_solved_run():
    content = build_messages(TASK, steps(20), PHASES, outcome(judgement={"solved": True}))[1]["content"]

    assert content.endswith("it was solved.")


def test_build_messages_cuts_a_long_task():
    content = build_messages("t" * (MAX_TASK_CHARS + 1), steps(1), PHASES, OUTCOME)[1]["content"]

    assert "t" * MAX_TASK_CHARS + " …[cut]" in content
    assert "t" * (MAX_TASK_CHARS + 1) not in content


# check_analysis

VALID = {
    "off_track_phase": 2,
    "conclusion": "  The run went off track in phase 1.  ",
    "claims": [
        {"text": " Edited the wrong file. ", "steps": [7, 3, 3]},
        {"text": "Tests ran late.", "steps": [12]},
    ],
    "differently": " Changes the check. ",
}


def answer(**changes) -> dict:
    """VALID with some keys replaced."""
    return {**VALID, **changes}


def check(value: object, solved: bool = False) -> dict:
    """check_analysis for a run of 20 steps and 3 phases."""
    return analysis.check_analysis(value, 20, 3, solved)


def test_check_analysis_normalizes_a_valid_answer():
    assert check(VALID) == {
        "off_track_phase": 1,
        "conclusion": "The run went off track in phase 1.",
        "claims": [
            {"text": "Edited the wrong file.", "steps": [3, 7]},
            {"text": "Tests ran late.", "steps": [12]},
        ],
        "differently": "Changes the check.",
        "dropped_claims": 0,
    }


def test_check_analysis_drops_a_claim_outside_the_run_and_counts_it():
    claims = [
        {"text": "Good one.", "steps": [3]},
        {"text": "Bad one.", "steps": [999]},
        {"text": "Another good one.", "steps": [12]},
    ]

    result = check(answer(claims=claims))

    assert [claim["text"] for claim in result["claims"]] == ["Good one.", "Another good one."]
    assert result["dropped_claims"] == 1


def test_check_analysis_rejects_too_few_usable_claims_with_the_reasons():
    claims = [{"text": "Good one.", "steps": [3]}, {"text": "Bad one.", "steps": [999]}]

    with pytest.raises(BadAnswerError) as caught:
        check(answer(claims=claims))

    assert str(caught.value) == (
        "Only 1 claims are usable, at least 2 are needed: "
        "claim 2 cites step 999, outside the run's steps 1 to 20"
    )


def test_check_analysis_rejects_an_empty_claims_list():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(claims=[]))

    assert str(caught.value) == "Only 0 claims are usable, at least 2 are needed"


def test_check_analysis_drops_a_claim_without_steps():
    claims = [
        {"text": "Good one.", "steps": [3]},
        {"text": "No steps.", "steps": []},
        {"text": "Another good one.", "steps": [12]},
    ]

    result = check(answer(claims=claims))

    assert len(result["claims"]) == 2
    assert result["dropped_claims"] == 1


def test_check_analysis_gives_the_reason_for_a_claim_without_steps():
    claims = [{"text": "Good one.", "steps": [3]}, {"text": "No steps.", "steps": []}]

    with pytest.raises(BadAnswerError, match="claim 2 cites no step"):
        check(answer(claims=claims))


def test_check_analysis_drops_a_claim_without_text():
    claims = [
        {"text": "Good one.", "steps": [3]},
        {"text": "   ", "steps": [4]},
        {"text": "Another good one.", "steps": [12]},
    ]

    result = check(answer(claims=claims))

    assert result["dropped_claims"] == 1


def test_check_analysis_gives_the_reason_for_a_claim_that_is_not_an_object():
    claims = [{"text": "Good one.", "steps": [3]}, "a claim"]

    with pytest.raises(BadAnswerError, match="claim 2 has no text"):
        check(answer(claims=claims))


def test_check_analysis_rejects_a_bool_as_a_step():
    claims = [{"text": "Good one.", "steps": [True]}, {"text": "Good too.", "steps": [3]}]

    with pytest.raises(BadAnswerError, match="claim 1 cites no step"):
        check(answer(claims=claims))


def test_check_analysis_keeps_the_first_four_of_five_valid_claims():
    claims = [{"text": f"Claim {n}.", "steps": [n]} for n in range(1, 6)]

    result = check(answer(claims=claims))

    assert len(result["claims"]) == MAX_CLAIMS == 4
    assert result["claims"][-1]["text"] == "Claim 4."
    assert result["dropped_claims"] == 0


def test_check_analysis_accepts_an_off_track_phase_null_for_a_solved_run():
    result = check(answer(off_track_phase=None), solved=True)

    assert result["off_track_phase"] is None


def test_check_analysis_stores_none_for_a_solved_run_even_with_a_phase_index():
    result = check(answer(off_track_phase=2), solved=True)

    assert result["off_track_phase"] is None


def test_check_analysis_ignores_an_out_of_range_off_track_phase_for_a_solved_run():
    result = check(answer(off_track_phase=99), solved=True)

    assert result["off_track_phase"] is None
    assert result["dropped_claims"] == 0


def test_check_analysis_rejects_a_missing_off_track_phase_for_a_failed_run():
    without = {key: value for key, value in VALID.items() if key != "off_track_phase"}

    with pytest.raises(BadAnswerError) as caught:
        check(without)

    assert str(caught.value) == (
        "off_track_phase is missing: a failed run went off track in one of its phases"
    )


def test_check_analysis_rejects_a_null_off_track_phase_for_a_failed_run():
    with pytest.raises(BadAnswerError, match="off_track_phase is missing"):
        check(answer(off_track_phase=None))


def test_check_analysis_stores_the_phase_number_minus_one_as_the_index():
    assert check(answer(off_track_phase=1))["off_track_phase"] == 0
    assert check(answer(off_track_phase=3))["off_track_phase"] == 2


def test_check_analysis_rejects_phase_0_since_phases_are_numbered_from_1():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(off_track_phase=0))

    assert str(caught.value) == "off_track_phase is 0, but the run's phases are numbered 1 to 3"


def test_check_analysis_rejects_a_phase_number_past_the_last_phase():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(off_track_phase=4))

    assert str(caught.value) == "off_track_phase is 4, but the run's phases are numbered 1 to 3"


def test_check_analysis_rejects_a_phase_number_far_past_the_last_phase():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(off_track_phase=7))

    assert str(caught.value) == "off_track_phase is 7, but the run's phases are numbered 1 to 3"


def test_check_analysis_rejects_a_bool_as_a_phase_number():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(off_track_phase=True))

    assert str(caught.value) == "off_track_phase is not a phase number"


def test_check_analysis_rejects_a_blank_conclusion():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(conclusion="  "))

    assert str(caught.value) == "The answer has no conclusion"


def test_check_analysis_rejects_claims_that_are_not_a_list():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(claims="many"))

    assert str(caught.value) == "The answer has no claims"


def test_check_analysis_rejects_a_blank_differently():
    with pytest.raises(BadAnswerError) as caught:
        check(answer(differently=""))

    assert str(caught.value) == (
        "The answer has no differently: what the reference fix does that the run didn't"
    )


def test_check_analysis_rejects_an_answer_that_is_not_an_object():
    with pytest.raises(BadAnswerError) as caught:
        check([VALID])

    assert str(caught.value) == "The answer is not a JSON object"


# add_off_track_steps


def test_add_off_track_steps_gives_the_steps_of_the_off_track_phase():
    checked = check(VALID)

    result = add_off_track_steps(checked, PHASES)

    assert result["off_track_steps"] == [5, 11]
    assert result["conclusion"] == checked["conclusion"]


def test_add_off_track_steps_is_none_for_a_solved_run():
    checked = check(answer(off_track_phase=None), solved=True)

    assert add_off_track_steps(checked, PHASES)["off_track_steps"] is None


# find_analysis

GOOD_ANSWER = json.dumps(
    {
        "off_track_phase": 2,
        "conclusion": "The run went off track in phase 2, where it edited the check.",
        "claims": [
            {"text": "The agent edited the wrong check.", "steps": [6, 7]},
            {"text": "The test was run before the edit.", "steps": [12]},
        ],
        "differently": "The reference fix changes the assert in src/widget.py.",
    }
)


def slow_stream(clock: FakeClock, seconds_per_piece: float, pieces: int):
    """A chat_stream that takes seconds_per_piece on the fake clock for each piece."""

    def chat_stream(messages: list[dict], model: str | None = None):
        for _ in range(pieces):
            clock.now += seconds_per_piece
            yield "x"

    return chat_stream


def test_find_analysis_returns_the_checked_analysis_with_its_steps():
    fake = FakeStream(GOOD_ANSWER)

    result = find_analysis(
        TASK, steps(20), PHASES, OUTCOME, "m", lambda s, p: None, chat_stream=fake, clock=FakeClock()
    )

    assert result["off_track_phase"] == 1
    assert result["off_track_steps"] == [5, 11]
    assert [claim["steps"] for claim in result["claims"]] == [[6, 7], [12]]
    assert result["dropped_claims"] == 0
    assert len(fake.calls) == 1


def test_find_analysis_reports_reading_then_writing_with_the_claims_written():
    fake = FakeStream(GOOD_ANSWER)
    events: list[tuple[str, int]] = []

    find_analysis(
        TASK,
        steps(20),
        PHASES,
        OUTCOME,
        "m",
        lambda s, p: events.append((s, p)),
        chat_stream=fake,
        clock=FakeClock(),
    )

    assert events[0] == ("reading", 0)
    assert ("writing", 2) in events
    assert {state for state, _ in events[1:]} == {"writing"}


def test_find_analysis_retries_once_with_the_rejection():
    bad = json.dumps(
        {
            "off_track_phase": 1,
            "conclusion": "Short.",
            "claims": [{"text": "One claim.", "steps": [3]}],
            "differently": "Something.",
        }
    )
    fake = FakeStream(bad, GOOD_ANSWER)

    result = find_analysis(
        TASK, steps(20), PHASES, OUTCOME, "m", lambda s, p: None, chat_stream=fake, clock=FakeClock()
    )

    assert result["off_track_steps"] == [5, 11]
    assert len(fake.calls) == 2
    retry = fake.calls[1]
    assert retry[-2] == {"role": "assistant", "content": bad}
    assert retry[-1]["role"] == "user"
    assert retry[-1]["content"].startswith("That answer was rejected: Only")
    assert retry[-1]["content"].endswith(". Answer again with only the corrected JSON.")


def test_find_analysis_gives_up_after_the_second_bad_answer():
    bad = json.dumps({"off_track_phase": 1, "conclusion": "x", "claims": [], "differently": "y"})
    fake = FakeStream(bad, bad)

    with pytest.raises(BadAnswerError, match="The AI's answer was not usable twice"):
        find_analysis(
            TASK, steps(20), PHASES, OUTCOME, "m", lambda s, p: None, chat_stream=fake, clock=FakeClock()
        )

    assert len(fake.calls) == 2


def test_find_analysis_refuses_a_run_without_phases_before_any_call():
    fake = FakeStream()

    with pytest.raises(BadAnswerError) as caught:
        find_analysis(
            TASK, steps(20), [], OUTCOME, "m", lambda s, p: None, chat_stream=fake, clock=FakeClock()
        )

    assert str(caught.value) == NO_PHASES_MESSAGE
    assert fake.calls == []


def test_find_analysis_stops_an_attempt_that_runs_past_the_limit():
    clock = FakeClock()

    with pytest.raises(AnswerTooSlowError):
        find_analysis(
            TASK,
            steps(20),
            PHASES,
            OUTCOME,
            "m",
            lambda s, p: None,
            chat_stream=slow_stream(clock, MAX_ANSWER_SECONDS + 1, pieces=10),
            clock=clock,
        )
