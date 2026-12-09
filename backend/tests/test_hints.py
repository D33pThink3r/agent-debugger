"""Hints (#65): the pure logic of hints.py, with no network and no database. The model's answer
is fixed, and find_hint gets a fake chat_stream that yields it in small pieces."""

import json

import pytest

import hints
from hints import (
    KEEP_LINES,
    MAX_SENTENCE_CHARS,
    SHORT_MAX_CHARS,
    SHORT_MAX_LINES,
    build_messages,
    can_hint,
    check_hint,
    configured_model,
    find_hint,
    get_reason,
    is_long_output,
    output_lines,
    phase_of,
    shown_output,
)
from llm_answers import AnswerTooSlowError, BadAnswerError


def step(output: str | None, text: str = "Reason.", command: str | None = "run it", **extra) -> dict:
    """One step as db.get_steps returns it, with its result (main.add_results), when given."""
    return {
        "position": 0,
        "kind": "function_call",
        "text": text,
        "command": command,
        "output": output,
        **extra,
    }


def phase(**extra) -> dict:
    """A phase as the phases table stores it, with last_step."""
    return {
        "kind": "verify",
        "first_step": 1,
        "last_step": 2,
        "summary": "Runs the tests.",
        "concern": None,
        **extra,
    }


GOOD_ANSWER = json.dumps(
    {"why": "The agent runs the tests.", "look": "Line 3 shows the failure.", "line": 3}
)
# Ten lines, so GOOD_ANSWER's line 3 exists and line 11 is past the end.
TEN_LINES = "\n".join(f"line {n}" for n in range(1, 11))
BAD_ANSWER = json.dumps({"why": "Runs.", "look": "Line 11 shows it.", "line": 11})


class FakeStream:
    """A chat_stream that answers from a list, one answer per call, in pieces of 7 characters.
    It records the messages of every call."""

    def __init__(self, *answers: str) -> None:
        self.answers = list(answers)
        self.calls: list[list[dict]] = []

    def __call__(self, messages: list[dict], model: str | None = None):
        self.calls.append(messages)
        answer = self.answers.pop(0)
        for i in range(0, len(answer), 7):
            yield answer[i : i + 7]


# shown_output and is_long_output


def test_four_lines_are_short_and_five_are_long():
    assert is_long_output("a\nb\nc\nd", None) is False
    assert is_long_output("a\nb\nc\nd\ne", None) is True
    assert SHORT_MAX_LINES == 4


def test_200_characters_are_short_and_201_are_long():
    assert is_long_output("x" * SHORT_MAX_CHARS, None) is False
    assert is_long_output("x" * (SHORT_MAX_CHARS + 1), None) is True


def test_200_emoji_are_short_and_201_are_long():
    # The frontend counts code points ([...text].length), as Python's len() does, so an emoji
    # is one character, not two.
    assert is_long_output("😀" * SHORT_MAX_CHARS, None) is False
    assert is_long_output("😀" * (SHORT_MAX_CHARS + 1), None) is True


def test_a_line_of_only_a_no_break_space_is_not_blank_so_it_counts():
    # A blank line is ASCII whitespace only, as in the frontend. Python's strip() would also take
    # the no-break space, so the backend keeps it, as the frontend does.
    no_break_space = " "

    assert shown_output(f"{no_break_space}\nfirst", None) == f"{no_break_space}\nfirst"
    assert is_long_output("\n".join([no_break_space] * 5), None) is True


def test_blank_lines_at_the_start_and_the_end_are_not_shown():
    assert shown_output("\n\n first \n\n", None) == " first "
    assert shown_output("  \n\nfirst\n   ", None) == "first"


def test_inner_blank_lines_count_as_lines():
    assert shown_output("a\n\nb\n\nc", None) == "a\n\nb\n\nc"
    assert is_long_output("a\n\nb\n\nc", None) is True


def test_stderr_counts_after_the_output():
    assert shown_output("out", "err") == "out\nerr"
    assert shown_output(None, "err") == "err"
    assert is_long_output("a", "b\nc\nd\ne") is True


def test_empty_output_is_not_long():
    assert is_long_output(None, None) is False
    assert is_long_output("", "") is False
    assert is_long_output("\n\n   \n", None) is False


def test_a_blank_text_is_left_out_of_the_shown_output():
    assert shown_output("   ", "err") == "err"


# can_hint


def test_an_edit_cannot_be_asked_about():
    assert can_hint(step("x" * 300, kind="edit")) is False


def test_an_error_cannot_be_asked_about():
    assert can_hint(step("x" * 300, result="error")) is False


def test_a_message_cannot_be_asked_about():
    # A message has no output, so it is short too.
    assert can_hint(step(None, kind="message", command=None)) is False


def test_an_unknown_command_with_long_output_can_be_asked_about():
    assert can_hint(step("x" * 300, kind="command", result="unknown")) is True


def test_a_stored_step_without_a_result_or_stderr_is_read_with_get():
    assert can_hint(step("x" * 300)) is True


def test_a_step_with_short_output_cannot_be_asked_about():
    assert can_hint(step("short", result="unknown")) is False


# output_lines


def test_output_lines_keeps_a_leading_blank_line_and_drops_one_final_newline():
    assert output_lines("\nfirst\nsecond\n") == ["", "first", "second"]
    assert output_lines("a\n\n") == ["a", ""]
    assert output_lines("a") == ["a"]


# build_messages


def test_the_prompt_numbers_the_lines_from_one():
    messages = build_messages(step("a\nb\nc\nd\ne\n"), None)

    content = messages[1]["content"]
    assert messages[0]["role"] == "system"
    assert "Output (5 lines, numbered from 1):\n1: a\n2: b\n3: c\n4: d\n5: e\n" in content
    assert content.endswith("Answer for a line from 1 to 5.")


def test_a_long_output_shows_its_first_and_last_hundred_lines():
    count = 2 * KEEP_LINES + 180
    output = "\n".join(f"line {n}" for n in range(1, count + 1))

    content = build_messages(step(output), None)[1]["content"]

    assert f"Output ({count} lines, numbered from 1):" in content
    assert f"100: line 100\n… lines 101-{count - KEEP_LINES} not shown …\n" in content
    assert f"{count - KEEP_LINES + 1}: line {count - KEEP_LINES + 1}\n" in content
    assert f"{count}: line {count}" in content
    assert "101: line 101" not in content
    assert content.endswith(f"Answer for a line from 1 to {count}.")


def test_an_output_of_two_hundred_lines_is_shown_whole():
    output = "\n".join(f"line {n}" for n in range(1, 2 * KEEP_LINES + 1))

    content = build_messages(step(output), None)[1]["content"]

    assert "not shown" not in content
    assert f"{2 * KEEP_LINES}: line {2 * KEEP_LINES}" in content


def test_a_long_line_is_cut():
    output = "x" * (hints.MAX_LINE_CHARS + 50) + "\nshort"

    content = build_messages(step(output), None)[1]["content"]

    assert f"1: {'x' * hints.MAX_LINE_CHARS} …[cut]" in content
    assert "2: short" in content


def test_the_prompt_has_the_command_the_reason_and_the_phase():
    text = "Let me check the tests.\n```bash\npytest\n```"
    content = build_messages(
        step("x" * 300, text=text, command="pytest"), phase(concern="Ignored the error.")
    )[1]["content"]

    assert "Command:\npytest\n" in content
    assert "Agent's reason:\nLet me check the tests.\n" in content
    assert "Phase: verify: Runs the tests. Concern: Ignored the error.\n" in content


def test_the_prompt_says_when_no_reason_or_phase_is_known():
    content = build_messages(step("x" * 300, text="```\nonly a block\n```"), None)[1]["content"]

    assert "Agent's reason: none recorded" in content
    assert "Phase: none found yet" in content


def test_a_blank_concern_is_not_shown():
    content = build_messages(step("x" * 300), phase(concern="  "))[1]["content"]

    assert "Phase: verify: Runs the tests.\n" in content
    assert "Concern:" not in content


# get_reason


def test_the_reason_is_the_text_without_its_last_code_block():
    assert get_reason("Let me look.\n```bash\nls\n```") == "Let me look."


def test_only_the_last_code_block_is_removed():
    text = "A\n```\nx\n```\nB\n```\ny\n```\nC"

    assert get_reason(text) == "A\n```\nx\n```\nB\n\nC"


def test_no_reason_without_a_code_block_or_with_nothing_left():
    assert get_reason("Just text.") is None
    assert get_reason("```\nonly a block\n```") is None
    assert get_reason(None) is None


# phase_of


def test_phase_of_finds_the_phase_that_holds_the_step():
    phases = [
        {"first_step": 1, "last_step": 2, "kind": "explore"},
        {"first_step": 3, "last_step": 5, "kind": "verify"},
    ]

    assert phase_of(0, phases)["kind"] == "explore"
    assert phase_of(1, phases)["kind"] == "explore"
    assert phase_of(2, phases)["kind"] == "verify"
    assert phase_of(4, phases)["kind"] == "verify"
    assert phase_of(5, phases) is None


def test_phase_of_is_none_without_phases():
    assert phase_of(0, None) is None
    assert phase_of(0, []) is None


# check_hint


def test_check_hint_returns_the_checked_hint_with_the_sentences_trimmed():
    answer = {"why": " Runs the tests. ", "look": "Line 3 shows it.", "line": 3}

    assert check_hint(answer, 5) == {
        "why": "Runs the tests.",
        "look": "Line 3 shows it.",
        "line": 3,
    }


def test_check_hint_rejects_an_answer_that_is_not_an_object():
    with pytest.raises(BadAnswerError, match="not a JSON object"):
        check_hint(["why"], 5)


@pytest.mark.parametrize(
    "answer, reason",
    [
        ({"look": "Line 1.", "line": 1}, "The answer has no why"),
        ({"why": "  ", "look": "Line 1.", "line": 1}, "The answer has no why"),
        ({"why": "Runs.", "line": 1}, "The answer has no look"),
        ({"why": "Runs.", "look": 5, "line": 1}, "The answer has no look"),
        ({"why": "Runs.", "look": "Line 1."}, "line is not a line number"),
        ({"why": "Runs.", "look": "Line 1.", "line": "1"}, "line is not a line number"),
        ({"why": "Runs.", "look": "Line 1.", "line": True}, "line is not a line number"),
        ({"why": "Runs.", "look": "Line 1.", "line": 0}, "line is 0, but the output's lines"),
        ({"why": "Runs.", "look": "Line 1.", "line": 6}, "line is 6, but the output's lines are numbered 1 to 5"),
    ],
)
def test_check_hint_rejects_a_bad_answer_with_a_reason(answer, reason):
    with pytest.raises(BadAnswerError, match=reason):
        check_hint(answer, 5)


def test_a_sentence_longer_than_250_characters_is_cut_with_an_ellipsis():
    cut = check_hint({"why": "w" * 300, "look": "l", "line": 1}, 1)["why"]

    assert len(cut) == MAX_SENTENCE_CHARS
    assert cut == "w" * 249 + "…"


def test_a_sentence_of_250_characters_is_kept_whole():
    text = "w" * MAX_SENTENCE_CHARS

    assert check_hint({"why": text, "look": "l", "line": 1}, 1)["why"] == text


# find_hint


def test_find_hint_returns_the_checked_hint_from_one_call():
    fake = FakeStream(GOOD_ANSWER)

    result = find_hint(step(TEN_LINES), None, "m", chat_stream=fake)

    assert result == {"why": "The agent runs the tests.", "look": "Line 3 shows the failure.", "line": 3}
    assert len(fake.calls) == 1


def test_find_hint_sends_the_phase_in_the_prompt():
    fake = FakeStream(GOOD_ANSWER)

    find_hint(step(TEN_LINES), phase(), "m", chat_stream=fake)

    assert "Phase: verify: Runs the tests.\n" in fake.calls[0][1]["content"]


def test_find_hint_retries_once_with_the_rejection_and_then_succeeds():
    fake = FakeStream(BAD_ANSWER, GOOD_ANSWER)

    result = find_hint(step(TEN_LINES), None, "m", chat_stream=fake)

    assert result["line"] == 3
    assert len(fake.calls) == 2
    retry = fake.calls[1]
    assert retry[-2] == {"role": "assistant", "content": BAD_ANSWER}
    assert retry[-1]["role"] == "user"
    assert retry[-1]["content"].startswith(
        "That answer was rejected: line is 11, but the output's lines are numbered 1 to 10."
    )
    assert retry[-1]["content"].endswith(". Answer again with only the corrected JSON.")


def test_find_hint_retries_an_answer_without_json():
    fake = FakeStream("I cannot say.", GOOD_ANSWER)

    result = find_hint(step(TEN_LINES), None, "m", chat_stream=fake)

    assert result["line"] == 3
    assert "The answer has no JSON" in fake.calls[1][-1]["content"]


def test_find_hint_gives_up_after_the_second_bad_answer():
    fake = FakeStream(BAD_ANSWER, BAD_ANSWER)

    with pytest.raises(BadAnswerError, match="not usable twice. Last problem: line is 11"):
        find_hint(step(TEN_LINES), None, "m", chat_stream=fake)

    assert len(fake.calls) == 2


def test_find_hint_does_not_retry_a_slow_answer():
    times = iter([0.0, 1000.0])
    fake = FakeStream(GOOD_ANSWER)

    with pytest.raises(AnswerTooSlowError):
        find_hint(step(TEN_LINES), None, "m", chat_stream=fake, clock=lambda: next(times))

    assert len(fake.calls) == 1


# configured_model


def test_configured_model_is_the_default_without_the_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SWISSAI_HINTS_MODEL", raising=False)

    assert configured_model() == hints.DEFAULT_MODEL


def test_configured_model_reads_the_env_stripped(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_HINTS_MODEL", "  test/model  ")

    assert configured_model() == "test/model"


def test_configured_model_is_the_default_for_an_empty_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_HINTS_MODEL", "   ")

    assert configured_model() == hints.DEFAULT_MODEL
