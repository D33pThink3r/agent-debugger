"""Phases (#58): the pure logic of phases.py, with no network and no database. The model's
answer is fixed, and find_phases gets a fake chat_stream that yields it in small pieces."""

import json

import pytest

import phases
from llm_answers import (
    MAX_ANSWER_SECONDS,
    AnswerTooSlowError,
    BadAnswerError,
    extract_json,
    shorten,
    stream_answer,
)
from phases import (
    MAX_COMMAND_CHARS,
    MAX_OUTPUT_CHARS,
    MAX_TASK_CHARS,
    NO_STEPS_MESSAGE,
    add_last_steps,
    build_messages,
    check_phases,
    configured_model,
    find_clusters,
    find_phases,
    find_returns,
    format_step,
    highest_first_step,
    max_phases,
)


def phase(kind: str = "explore", first_step: int = 1, **extra) -> dict:
    """One phase as the model writes it, with a summary. Extra keys override or add to it."""
    return {"kind": kind, "first_step": first_step, "summary": "Does one thing.", **extra}


def steps(count: int) -> list[dict]:
    """A run of count steps, as db.get_steps returns them (positions from 0)."""
    return [
        {"position": i, "kind": "edit", "text": f"Reason {i}", "command": None, "output": None}
        for i in range(count)
    ]


def full_phase(first_step: int, returns_to: int | None = None, loop: bool = False) -> dict:
    """A phase in the normalized shape that check_phases returns, for the clustering tests."""
    return {
        "kind": "verify",
        "first_step": first_step,
        "summary": "Does one thing.",
        "files": [],
        "concern": None,
        "returns_to": returns_to,
        "loop": loop,
        "loop_reason": "Nothing changed." if loop else None,
    }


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


# check_phases


def test_check_phases_accepts_an_object_and_fills_the_defaults():
    answer = {"phases": [phase("explore", 1, files=["a.py"]), phase("change", 3)]}

    assert check_phases(answer, 5) == [
        {
            "kind": "explore",
            "first_step": 1,
            "summary": "Does one thing.",
            "files": ["a.py"],
            "concern": None,
            "returns_to": None,
            "loop": False,
            "loop_reason": None,
        },
        {
            "kind": "change",
            "first_step": 3,
            "summary": "Does one thing.",
            "files": [],
            "concern": None,
            "returns_to": None,
            "loop": False,
            "loop_reason": None,
        },
    ]


def test_check_phases_accepts_a_bare_list():
    checked = check_phases([phase("explore", 1), phase("verify", 2)], 4)

    assert [p["first_step"] for p in checked] == [1, 2]


def test_check_phases_keeps_a_valid_return_and_its_loop_reason():
    answer = [
        phase("explore", 1),
        phase("verify", 2),
        phase("verify", 4, returns_to=1, loop=True, loop_reason="Same test, no edit."),
    ]

    checked = check_phases(answer, 9)

    assert checked[2]["returns_to"] == 1
    assert checked[2]["loop"] is True
    assert checked[2]["loop_reason"] == "Same test, no edit."


@pytest.mark.parametrize(
    "answer, step_count, reason",
    [
        ([], 5, "The answer has no phases"),
        ([phase("explore", 2)], 5, "The first phase starts at step 2, not at step 1"),
        (
            [phase("explore", 1), phase("change", 3), phase("verify", 3)],
            9,
            "Phase 3 starts at step 3, which is not after phase 2's first step (3)",
        ),
        (
            [phase("explore", 1), phase("change", 4), phase("verify", 2)],
            9,
            "Phase 3 starts at step 2, which is not after phase 2's first step (4)",
        ),
        ([phase("explore", 1), phase("change", 9)], 5, "Phase 2 starts at step 9, past the run's last step (5)"),
        ([phase("dance", 1)], 5, "Phase 1 has the kind 'dance', which is not one of the kinds"),
        ([phase("explore", True)], 5, "Phase 1 has no step number"),
        ([phase("explore", 1, summary="")], 5, "Phase 1 has no summary"),
        ([phase("explore", 1, files="a.py")], 5, "Phase 1's files are not a list of file paths"),
        ([phase("explore", 1, concern=3)], 5, "Phase 1's concern is not text"),
        ([phase("explore", 1)], 0, NO_STEPS_MESSAGE),
    ],
)
def test_check_phases_rejects_bad_phases_with_a_reason(answer, step_count, reason):
    with pytest.raises(BadAnswerError) as caught:
        check_phases(answer, step_count)

    assert str(caught.value) == reason


def test_check_phases_rejects_a_phase_that_is_not_an_object():
    with pytest.raises(BadAnswerError, match="Phase 2 is not an object"):
        check_phases([phase("explore", 1), "change"], 5)


def test_check_phases_rejects_a_return_to_a_later_phase():
    answer = [phase("explore", 1), phase("change", 3, returns_to=2)]

    with pytest.raises(BadAnswerError, match="points to phase index 2"):
        check_phases(answer, 5)


def test_check_phases_rejects_a_return_to_itself():
    answer = [phase("explore", 1), phase("verify", 3, returns_to=1)]

    with pytest.raises(BadAnswerError, match="points to phase index 1"):
        check_phases(answer, 5)


def test_check_phases_rejects_a_negative_return():
    answer = [phase("explore", 1), phase("verify", 3, returns_to=-1)]

    with pytest.raises(BadAnswerError, match="points to phase index -1"):
        check_phases(answer, 5)


def test_check_phases_rejects_a_loop_without_a_return():
    answer = [phase("explore", 1), phase("verify", 3, loop=True, loop_reason="Circles.")]

    with pytest.raises(BadAnswerError, match="loop without returns_to"):
        check_phases(answer, 5)


def test_check_phases_rejects_a_loop_that_is_not_a_bool():
    answer = [phase("explore", 1), phase("verify", 3, returns_to=0, loop="yes")]

    with pytest.raises(BadAnswerError):
        check_phases(answer, 5)


def test_check_phases_rejects_a_bool_as_first_step():
    with pytest.raises(BadAnswerError):
        check_phases([phase("explore", True)], 5)


def test_check_phases_rejects_a_loop_without_a_loop_reason():
    answer = [phase("explore", 1), phase("verify", 3, returns_to=0, loop=True)]

    with pytest.raises(BadAnswerError) as caught:
        check_phases(answer, 5)

    assert str(caught.value) == "Phase 2 is a loop without a loop_reason"


def test_check_phases_rejects_a_loop_with_a_blank_loop_reason():
    answer = [
        phase("explore", 1),
        phase("verify", 3, returns_to=0, loop=True, loop_reason="  "),
    ]

    with pytest.raises(BadAnswerError, match="Phase 2 is a loop without a loop_reason"):
        check_phases(answer, 5)


def test_check_phases_rejects_a_loop_reason_on_a_phase_that_is_not_a_loop():
    answer = [
        phase("explore", 1),
        phase("verify", 3, returns_to=0, loop=False, loop_reason="Same test again."),
    ]

    with pytest.raises(BadAnswerError) as caught:
        check_phases(answer, 5)

    assert str(caught.value) == "Phase 2 has a loop_reason but is not a loop"


def test_check_phases_accepts_a_blank_loop_reason_on_a_phase_that_is_not_a_loop():
    answer = [phase("explore", 1), phase("verify", 3, returns_to=0, loop_reason="")]

    assert check_phases(answer, 5)[1]["loop"] is False


# The caps on the number of phases and of concerns


def test_max_phases_is_a_third_of_the_steps_rounded_up():
    assert max_phases(10) == 4
    assert max_phases(9) == 3
    assert max_phases(3) == 1
    assert max_phases(1) == 1


def test_check_phases_allows_a_phase_per_three_steps():
    answer = [phase("explore", 1), phase("change", 3), phase("verify", 5), phase("verify", 7)]

    assert len(check_phases(answer, 10)) == 4


def test_check_phases_rejects_more_phases_than_a_third_of_the_steps():
    answer = [phase("explore", n) for n in (1, 3, 5, 7, 9)]

    with pytest.raises(BadAnswerError) as caught:
        check_phases(answer, 10)

    assert str(caught.value) == (
        "The answer has 5 phases, but a run of 10 steps may have at most 4. "
        "Merge consecutive phases that work toward the same goal."
    )


def test_check_phases_allows_one_phase_for_three_steps():
    assert len(check_phases([phase("explore", 1)], 3)) == 1

    with pytest.raises(BadAnswerError, match="a run of 3 steps may have at most 1."):
        check_phases([phase("explore", 1), phase("change", 2)], 3)


def test_check_phases_checks_the_phase_cap_before_the_phases():
    answer = [phase("dance", n) for n in (1, 2, 3, 4, 5)]

    with pytest.raises(BadAnswerError, match="The answer has 5 phases"):
        check_phases(answer, 10)


def test_check_phases_allows_concerns_on_half_the_phases():
    answer = [
        phase("explore", 1, concern="Ignored an error."),
        phase("change", 3),
        phase("verify", 5, concern="Tests skipped."),
        phase("verify", 7),
    ]

    assert len(check_phases(answer, 10)) == 4


def test_check_phases_rejects_concerns_on_more_than_half_the_phases():
    answer = [
        phase("explore", 1, concern="Ignored an error."),
        phase("change", 3),
        phase("verify", 5, concern="Tests skipped."),
        phase("verify", 7, concern="Edited the wrong file."),
    ]

    with pytest.raises(BadAnswerError) as caught:
        check_phases(answer, 10)

    assert str(caught.value) == (
        "3 phases have a concern, but at most 2 of 4 may. "
        "Keep a concern only where the steps show something went wrong."
    )


def test_check_phases_rounds_the_concern_cap_up_for_odd_counts():
    answer = [
        phase("explore", 1, concern="Ignored an error."),
        phase("change", 3),
        phase("verify", 5, concern="Tests skipped."),
    ]

    assert len(check_phases(answer, 9)) == 3


def test_check_phases_does_not_count_a_blank_concern():
    answer = [
        phase("explore", 1, concern="Ignored an error."),
        phase("change", 3, concern="  "),
        phase("verify", 5, concern=""),
        phase("verify", 7, concern="   "),
    ]

    assert len(check_phases(answer, 10)) == 4


def test_check_phases_checks_the_concern_cap_after_the_phases():
    answer = [
        phase("explore", 1, concern="Ignored an error."),
        phase("change", 3, concern="Wrong file."),
        phase("verify", 5, concern="Tests skipped.", summary=""),
    ]

    with pytest.raises(BadAnswerError, match="Phase 3 has no summary"):
        check_phases(answer, 9)


# extract_json


def test_extract_json_reads_plain_json():
    assert extract_json('{"phases": []}', key="phases") == {"phases": []}


def test_extract_json_reads_a_fenced_block():
    answer = '```json\n{"phases": [{"kind": "explore"}]}\n```'

    assert extract_json(answer, key="phases") == {"phases": [{"kind": "explore"}]}


def test_extract_json_reads_json_with_text_before_and_after():
    answer = 'Here are the phases:\n{"phases": [1, 2]}\nI hope this helps.'

    assert extract_json(answer, key="phases") == {"phases": [1, 2]}


def test_extract_json_reads_a_bare_list_in_text():
    assert extract_json("Answer: [1, 2, 3] done", key="phases") == [1, 2, 3]


def test_extract_json_skips_braces_in_reasoning_before_the_json():
    answer = 'I think {maybe} the phases are: {"phases": [{"kind": "explore"}]}'

    assert extract_json(answer, key="phases") == {"phases": [{"kind": "explore"}]}


def test_extract_json_prefers_the_phases_object_after_small_braces():
    answer = 'Note {"a": 1} then {"phases": [{"kind": "explore"}]}'

    assert extract_json(answer, key="phases") == {"phases": [{"kind": "explore"}]}


def test_extract_json_prefers_a_list_over_an_earlier_object_without_phases():
    assert extract_json('Note {"a": 1} then [1, 2]', key="phases") == [1, 2]


def test_extract_json_falls_back_to_the_first_object():
    assert extract_json('Note {"a": 1} and {"b": 2}', key="phases") == {"a": 1}


def test_extract_json_prefers_the_object_with_the_given_key():
    answer = 'Note {"a": 1} then {"claims": []}'

    assert extract_json(answer, key="claims") == {"claims": []}


def test_extract_json_looks_only_for_the_given_key():
    assert extract_json('Note {"a": 1} then {"claims": 2}', key="phases") == {"a": 1}


def test_extract_json_rejects_text_without_json():
    with pytest.raises(BadAnswerError, match="The answer has no JSON"):
        extract_json("I cannot split this run.", key="phases")


def test_extract_json_rejects_broken_json():
    with pytest.raises(BadAnswerError, match="can't be read"):
        extract_json('{"phases": [1, 2', key="phases")


def test_extract_json_rejects_braces_that_are_not_json():
    with pytest.raises(BadAnswerError, match="can't be read"):
        extract_json("I think {maybe} is it.", key="phases")


# add_last_steps


def test_add_last_steps_covers_every_step_without_gaps_or_overlaps():
    checked = [full_phase(1), full_phase(4), full_phase(9)]

    result = add_last_steps(checked, 12)

    assert [(p["first_step"], p["last_step"]) for p in result] == [(1, 3), (4, 8), (9, 12)]


def test_add_last_steps_returns_copies():
    checked = [full_phase(1)]

    add_last_steps(checked, 3)

    assert "last_step" not in checked[0]


# find_clusters


def test_a_phase_returning_to_phase_zero_joins_its_cluster():
    phases_ = [full_phase(1), full_phase(3), full_phase(5, returns_to=0)]

    assert find_clusters(phases_) == [[0, 2], [1]]


def test_returns_chain_into_one_cluster():
    phases_ = [
        full_phase(1),
        full_phase(3),
        full_phase(5, returns_to=0),
        full_phase(7, returns_to=2),
    ]

    assert find_clusters(phases_) == [[0, 2, 3], [1]]


def test_independent_phases_stay_single_clusters():
    phases_ = [full_phase(1), full_phase(2), full_phase(3)]

    assert find_clusters(phases_) == [[0], [1], [2]]


# find_returns


def test_find_returns_lists_returns_and_loops():
    phases_ = [
        full_phase(1),
        full_phase(3),
        {**full_phase(5, returns_to=0), "loop_reason": None},
        full_phase(7, returns_to=1, loop=True),
    ]

    assert find_returns(phases_) == [
        {"phase": 2, "returns_to": 0, "loop": False, "loop_reason": None},
        {"phase": 3, "returns_to": 1, "loop": True, "loop_reason": "Nothing changed."},
    ]


def test_find_returns_is_empty_without_returns():
    assert find_returns([full_phase(1), full_phase(2)]) == []


# highest_first_step


def test_highest_first_step_is_the_highest_first_step_so_far():
    partial = '{"phases": [{"kind": "explore", "first_step": 1, "summary": "a"}, {"first_step": 5, "x": 1}, {"first_step": 12, "kind": "ch'

    assert highest_first_step(partial) == 12


def test_highest_first_step_does_not_count_a_number_that_may_still_grow():
    assert highest_first_step('[{"first_step": 1, "kind": "explore"}, {"first_step": 1') == 1


def test_highest_first_step_is_zero_without_matches():
    assert highest_first_step('{"phases": [{"kind": "exp') == 0


# configured_model


def test_configured_model_is_the_default_without_the_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SWISSAI_PHASES_MODEL", raising=False)

    assert configured_model() == phases.DEFAULT_MODEL


def test_configured_model_reads_the_env_stripped(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_PHASES_MODEL", "  some/model  ")

    assert configured_model() == "some/model"


def test_configured_model_is_the_default_for_an_empty_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_PHASES_MODEL", "   ")

    assert configured_model() == phases.DEFAULT_MODEL


# build_messages


def test_build_messages_has_a_system_and_a_user_message():
    messages = build_messages("Fix the bug", steps(2))

    assert [m["role"] for m in messages] == ["system", "user"]
    assert "phases" in messages[0]["content"]


def test_build_messages_lists_the_task_and_numbers_steps_from_one():
    content = build_messages("Fix the bug", steps(2))[1]["content"]

    assert content.startswith("Task:\nFix the bug\n\nSteps (2):\n")
    assert "Step 1 [kind: edit]\nReason: Reason 0\n" in content
    assert "Step 2 [kind: edit]\nReason: Reason 1\n" in content


def test_build_messages_ends_with_the_phase_cap_for_the_steps():
    content = build_messages("Fix the bug", steps(10))[1]["content"]

    assert content.endswith("Use at most 4 phases for these 10 steps.")


def test_build_messages_cuts_a_long_task():
    content = build_messages("t" * (MAX_TASK_CHARS + 1), steps(1))[1]["content"]

    assert "t" * MAX_TASK_CHARS + " …[cut]" in content
    assert "t" * (MAX_TASK_CHARS + 1) not in content


def test_build_messages_cuts_a_long_command_and_output():
    run = [
        {
            "position": 0,
            "kind": "command",
            "text": "Look",
            "command": "c" * (MAX_COMMAND_CHARS + 50),
            "output": "o" * (MAX_OUTPUT_CHARS + 50),
        }
    ]

    content = build_messages("Task", run)[1]["content"]

    assert "Command: " + "c" * MAX_COMMAND_CHARS + " …[cut]\n" in content
    assert "Output: " + "o" * MAX_OUTPUT_CHARS + " …[cut]\n" in content
    assert "c" * (MAX_COMMAND_CHARS + 1) not in content


def test_build_messages_leaves_out_missing_command_and_output_lines():
    content = build_messages("Task", steps(1))[1]["content"]

    assert "Command:" not in content
    assert "Output:" not in content


def test_format_step_is_the_block_the_prompt_shows():
    step = {"position": 4, "kind": "command", "text": "why", "command": "ls", "output": "a.py"}

    assert format_step(step) == "Step 5 [kind: command]\nReason: why\nCommand: ls\nOutput: a.py"


def test_format_step_leaves_out_missing_command_and_output():
    step = {"position": 0, "kind": "edit", "text": "why", "command": None, "output": None}

    assert format_step(step) == "Step 1 [kind: edit]\nReason: why"


def test_shorten_keeps_short_text_and_marks_a_cut():
    assert shorten(None, 5) == ""
    assert shorten("abcde", 5) == "abcde"
    assert shorten("abcdef", 5) == "abcde …[cut]"


# find_phases


GOOD_ANSWER = json.dumps({"phases": [phase("explore", 1), phase("change", 5), phase("verify", 12)]})


class FakeClock:
    """A clock that only moves when a test moves it, in seconds."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def test_find_phases_reports_rising_progress_and_returns_last_steps():
    fake = FakeStream(GOOD_ANSWER)
    events: list[tuple[str, int]] = []

    result = find_phases("Fix it", steps(15), "m", lambda s, p: events.append((s, p)), chat_stream=fake)

    assert events[0] == ("reading", 0)
    assert events[1] == ("writing", 0)
    values = [value for _, value in events[1:]]
    assert {answer_state for answer_state, _ in events[1:]} == {"writing"}
    assert values == sorted(set(values))
    assert values[-1] == 12
    assert [(p["first_step"], p["last_step"]) for p in result] == [(1, 4), (5, 11), (12, 15)]
    assert len(fake.calls) == 1


def test_find_phases_retries_once_with_the_rejection():
    bad = json.dumps({"phases": [phase("explore", 2)]})
    fake = FakeStream(bad, GOOD_ANSWER)
    events: list[tuple[str, int]] = []

    result = find_phases("Fix it", steps(15), "m", lambda s, p: events.append((s, p)), chat_stream=fake)

    assert len(result) == 3
    assert len(fake.calls) == 2
    # The retry starts again from reading, so the progress goes back to 0 before it.
    retry_start = events.index(("reading", 0), 1)
    assert events[0] == ("reading", 0)
    assert all(answer_state == "writing" for answer_state, _ in events[1:retry_start])
    assert events[retry_start + 1] == ("writing", 0)
    retry = fake.calls[1]
    assert retry[-2] == {"role": "assistant", "content": bad}
    assert retry[-1]["role"] == "user"
    assert retry[-1]["content"].startswith("That answer was rejected: ")
    assert "step 1" in retry[-1]["content"]
    assert retry[-1]["content"].endswith(". Answer again with only the corrected JSON.")


def test_find_phases_gives_up_after_the_second_bad_answer():
    bad = json.dumps({"phases": [phase("explore", 2)]})
    fake = FakeStream(bad, bad)

    with pytest.raises(BadAnswerError, match="not usable twice"):
        find_phases("Fix it", steps(15), "m", lambda s, p: None, chat_stream=fake)

    assert len(fake.calls) == 2


# The time limit per attempt


def slow_stream(clock: FakeClock, seconds_per_piece: float, pieces: int, calls: list):
    """A chat_stream that takes seconds_per_piece on the fake clock for each piece, and
    records each call in calls."""

    def chat_stream(messages: list[dict], model: str | None = None):
        calls.append(messages)
        for _ in range(pieces):
            clock.now += seconds_per_piece
            yield "x"

    return chat_stream


def test_stream_answer_stops_when_an_attempt_runs_past_the_limit():
    clock = FakeClock()
    stream = slow_stream(clock, MAX_ANSWER_SECONDS / 2 + 1, pieces=10, calls=[])

    with pytest.raises(AnswerTooSlowError) as caught:
        stream_answer([], "m", stream, clock)

    assert str(caught.value) == "The AI took more than 5 minutes to answer. Try again"


def test_stream_answer_keeps_an_attempt_within_the_limit():
    clock = FakeClock()
    stream = slow_stream(clock, MAX_ANSWER_SECONDS / 10, pieces=10, calls=[])

    assert stream_answer([], "m", stream, clock) == "x" * 10


def test_find_phases_does_not_retry_a_slow_attempt():
    clock = FakeClock()
    calls: list = []
    stream = slow_stream(clock, MAX_ANSWER_SECONDS + 1, pieces=10, calls=calls)

    with pytest.raises(AnswerTooSlowError):
        find_phases("Fix it", steps(15), "m", lambda s, p: None, chat_stream=stream, clock=clock)

    assert len(calls) == 1


def test_find_phases_gives_the_retry_its_own_time_limit():
    clock = FakeClock()
    bad = json.dumps({"phases": [phase("explore", 2)]})
    fake = FakeStream(bad, GOOD_ANSWER)

    def stream(messages: list[dict], model: str | None = None):
        # The first attempt takes almost the whole limit, the second only a little.
        clock.now += MAX_ANSWER_SECONDS - 1
        yield from fake(messages, model)

    result = find_phases(
        "Fix it", steps(15), "m", lambda s, p: None, chat_stream=stream, clock=clock
    )

    assert len(result) == 3


# stream_answer and its measure


def test_stream_answer_reports_each_rise_of_the_measure():
    events: list[tuple[str, int]] = []

    text = stream_answer(
        [],
        "m",
        FakeStream("a" * 15),
        clock=lambda: 0.0,
        on_progress=lambda s, p: events.append((s, p)),
        measure=lambda text: len(text) // 7,
    )

    assert text == "a" * 15
    assert events == [("writing", 1), ("writing", 2)]


def test_stream_answer_without_on_progress_reports_nothing_and_skips_the_measure():
    def measure(text: str) -> int:
        raise AssertionError("the measure runs only when something is reported")

    text = stream_answer([], "m", FakeStream("a" * 15), clock=lambda: 0.0, measure=measure)

    assert text == "a" * 15
