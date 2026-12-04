"""The SWE-chat parser: a Claude Code transcript turned into a task and steps, and the score
rule. The transcript fixture is small and hand-written, with what real transcripts hold:
two parallel tool calls whose results arrive in the other order, an is_error result,
thinking, a second prompt, sub-agent (sidechain) lines, the summary that continues a
compacted session, lines that aren't messages, a slash command Claude Code ran itself
(/model) and one the agent answered (/commit). Smaller cases are built in the tests."""

import json
from pathlib import Path

import pytest

import swe_chat
from result import get_result

TRANSCRIPT = (Path(__file__).parent / "fixtures" / "claude-code-transcript.jsonl").read_bytes()


@pytest.fixture
def parsed() -> swe_chat.Transcript:
    return swe_chat.parse_transcript(TRANSCRIPT)


def test_the_first_prompt_is_the_task_without_claude_codes_tags(parsed):
    assert parsed.task == "Fix the failing test in parse.py\nIt fails since yesterday."


def test_the_model_is_the_first_assistant_lines(parsed):
    # Not the sub-agent's model, "claude-test-2".
    assert parsed.model_name == "claude-test-1"


def test_the_steps_in_order(parsed):
    assert [(s["position"], s["kind"]) for s in parsed.steps] == [
        (0, "function_call"),  # Read
        (1, "command"),  # Bash
        (2, "message"),  # the agent's text without a tool call
        (3, "message"),  # the second prompt
        (4, "function_call"),  # Edit
        (5, "message"),  # the agent's last text
        (6, "message"),  # the /commit slash command
        (7, "command"),  # the commit it led to
    ]


def test_parallel_calls_get_their_own_results_by_id(parsed):
    read, bash = parsed.steps[0], parsed.steps[1]
    # The Bash result came first, the Read result second.
    assert read["output"] == "     1→def split(s):\n     2→    return s.split(\",\")"
    assert read["is_error"] is False
    assert bash["output"] == "Exit code 1\nFAILED tests/test_parse.py::test_split"
    assert bash["is_error"] is True


def test_a_bash_call_is_a_command(parsed):
    bash = parsed.steps[1]
    assert bash["command"] == "pytest tests"
    assert bash["text"] == "```\npytest tests\n```"


def test_another_tool_call_is_a_function_call_with_its_json_arguments(parsed):
    read = parsed.steps[0]
    first_line, as_json = read["command"].split("\n", 1)
    assert first_line == 'Read "/repo/parse.py"'
    assert json.loads(as_json) == {"file_path": "/repo/parse.py"}
    # The agent's text before the calls is the first call's reason, then its call line.
    assert read["text"] == (
        "I'll read the file and run the tests.\n\n```\nRead \"/repo/parse.py\"\n```"
    )


def test_a_function_calls_first_line_takes_its_first_one_line_argument(parsed):
    edit = parsed.steps[4]
    first_line, as_json = edit["command"].split("\n", 1)
    # old_string and new_string have several lines, so the file path is the one shown.
    assert first_line == 'Edit "/repo/tests/test_parse.py"'
    assert json.loads(as_json)["new_string"].startswith("def test_split():\n")


def test_text_without_a_tool_call_and_later_prompts_are_messages(parsed):
    assert parsed.steps[2]["text"] == "The split function ignores spaces after commas."
    assert parsed.steps[3]["text"] == "User: Please also add a test."
    assert parsed.steps[5]["text"] == "Done: split now strips spaces, and the test covers it."
    assert parsed.steps[6]["text"] == "User: /commit only the tests"
    for i in (2, 3, 5, 6):
        assert parsed.steps[i]["command"] is None
        assert parsed.steps[i]["output"] is None
        assert parsed.steps[i]["is_error"] is None


def test_thinking_sidechains_and_other_lines_leave_no_trace(parsed):
    everything = json.dumps(parsed)
    assert "I should read the file first" not in everything  # thinking
    assert "Grep" not in everything  # the sub-agent's call
    assert "a sub-agent's result" not in everything  # its result for a main call's id
    assert "Caveat" not in everything  # an isMeta line
    assert "being continued" not in everything  # a compacted session's summary (isCompactSummary)
    assert "Request interrupted" not in everything
    assert "/model" not in everything  # a slash command Claude Code ran itself
    assert "Set model" not in everything  # its output
    assert "Create a git commit" not in everything  # the prompt /commit expands to (isMeta)


def test_is_error_decides_the_result(parsed):
    read, bash, edit = parsed.steps[0], parsed.steps[1], parsed.steps[4]
    assert get_result(bash["kind"], bash["output"], bash["is_error"]) == "error"
    assert get_result(read["kind"], read["output"], read["is_error"]) == "success"
    assert get_result(edit["kind"], edit["output"], edit["is_error"]) == "success"


def test_a_function_call_not_marked_as_an_error_is_a_success_whatever_it_returned():
    # A file it read can hold a line that nebius's rules count as an error.
    assert get_result("function_call", "Error: not found", False) == "success"
    # Without is_error (nebius), the rules are unchanged.
    assert get_result("function_call", "Error: not found", None) == "error"
    # A command still goes through the rules: it can print an error and exit with 0.
    assert get_result("command", "Traceback (most recent call last):", False) == "error"
    assert get_result("command", "ok", False) == "unknown"


def test_a_call_without_a_result_has_no_output():
    line = {
        "type": "assistant",
        "uuid": "a",
        "message": {"content": [{"type": "tool_use", "id": "t", "name": "Glob", "input": {}}]},
    }
    prompt = {"type": "user", "uuid": "u", "message": {"content": "Find the files"}}
    data = "\n".join(json.dumps(x) for x in (prompt, line)).encode()

    (step,) = swe_chat.parse_transcript(data).steps

    # A call without a one-line string argument shows the tool alone on its first line.
    assert step["command"] == "Glob\n{}"
    assert step["output"] is None
    assert step["is_error"] is None


def transcript(*lines: dict | str) -> bytes:
    """A transcript of these lines: a dict as a JSON line, a str as it is."""
    return "\n".join(x if isinstance(x, str) else json.dumps(x) for x in lines).encode()


def prompt_line(uuid: str, text: str) -> dict:
    return {"type": "user", "uuid": uuid, "message": {"content": text}}


def call_line(uuid: str, call_id: str, command: str) -> dict:
    block = {"type": "tool_use", "id": call_id, "name": "Bash", "input": {"command": command}}
    return {"type": "assistant", "uuid": uuid, "message": {"content": [block]}}


def result_line(uuid: str, call_id: str, output: str) -> dict:
    block = {"type": "tool_result", "tool_use_id": call_id, "content": output}
    return {"type": "user", "uuid": uuid, "message": {"content": [block]}}


def test_a_repeated_line_and_a_repeated_call_are_kept_once():
    # A resumed session can write a line again (same uuid), or the same call in a new line.
    first_call = call_line("a1", "toolu_1", "ls")
    data = transcript(
        prompt_line("u1", "List the files"),
        first_call,
        first_call,
        result_line("u2", "toolu_1", "README.md"),
        call_line("a2", "toolu_1", "ls"),
        prompt_line("u3", "Thanks"),
        prompt_line("u3", "Thanks"),
    )

    steps = swe_chat.parse_transcript(data).steps

    assert [(s["kind"], s["command"], s["output"]) for s in steps] == [
        ("command", "ls", "README.md"),
        ("message", None, None),
    ]
    assert steps[1]["text"] == "User: Thanks"


def test_a_repeated_call_with_text_under_a_new_uuid_keeps_its_text_once():
    def text_and_call(uuid: str, call_id: str, command: str) -> dict:
        line = call_line(uuid, call_id, command)
        line["message"]["content"].insert(0, {"type": "text", "text": "Let me look."})
        return line

    data = transcript(
        prompt_line("u1", "List the files"),
        text_and_call("a1", "toolu_1", "ls"),
        result_line("u2", "toolu_1", "README.md"),
        text_and_call("a2", "toolu_1", "ls"),  # the same call again, under a new uuid
        call_line("a3", "toolu_2", "pwd"),
        prompt_line("u3", "Thanks"),
    )

    steps = swe_chat.parse_transcript(data).steps

    assert [s["text"] for s in steps] == [
        "Let me look.\n\n```\nls\n```",
        "```\npwd\n```",  # not "Let me look." a second time as its reason
        "User: Thanks",  # and no "Let me look." message before it
    ]


def test_a_broken_line_in_the_middle_is_skipped_and_the_rest_is_read():
    data = transcript(
        prompt_line("u1", "Run the tests"),
        call_line("a1", "toolu_1", "pytest"),
        '{"type": "user", "uuid": "u2", "message": {"content": [{"type": "tool_res',
        call_line("a2", "toolu_2", "pytest -x"),
        result_line("u3", "toolu_2", "1 passed"),
    )

    parsed = swe_chat.parse_transcript(data)

    assert parsed.task == "Run the tests"
    assert [(s["command"], s["output"]) for s in parsed.steps] == [
        ("pytest", None),  # its result was on the broken line
        ("pytest -x", "1 passed"),
    ]


def test_clean_replaces_half_utf16_pairs():
    assert swe_chat.clean("a\ud800b\udfffc") == "a?b?c"
    assert swe_chat.clean("ok ✓ \U0001f600") == "ok ✓ \U0001f600"  # whole ones stay
    # As a transcript holds one: an escaped half pair in the JSON.
    data = b'{"type": "user", "uuid": "u1", "message": {"content": "Fix \\ud800 this"}}'
    assert swe_chat.parse_transcript(data).task == "Fix ? this"


def test_a_transcript_without_a_prompt_is_not_importable():
    with pytest.raises(swe_chat.NotImportableError):
        swe_chat.parse_transcript(b'{"type": "summary"}\nnot json\n')


@pytest.mark.parametrize(
    ("value", "score", "solved"),
    [
        ("72.0", 72.0, True),
        ("70", 70.0, True),
        ("69.9", 69.9, False),
        ("15", 15.0, False),
        (None, None, False),
        ("", None, False),
        ("n/a", None, False),
        ("nan", None, False),
        # The column can also hold numbers.
        (72, 72.0, True),
        (69.5, 69.5, False),
        (float("nan"), None, False),
        (float("inf"), None, False),
        (True, None, False),  # a bool is no score
        ([72], None, False),
    ],
)
def test_the_score_and_the_solved_rule(value, score, solved):
    assert swe_chat.get_score(value) == score
    assert swe_chat.is_solved(swe_chat.get_score(value)) is solved


@pytest.mark.parametrize(
    ("text", "prompt"),
    [
        # A command with its arguments, as Claude Code writes a custom command or skill.
        (
            "<command-message>gsd:discuss-phase</command-message>\n"
            "<command-name>/gsd:discuss-phase</command-name>\n<command-args>19</command-args>",
            "/gsd:discuss-phase 19",
        ),
        # Without arguments, in the order and indentation of a built-in command.
        (
            "<command-name>/clear</command-name>\n            <command-message>clear"
            "</command-message>\n            <command-args></command-args>",
            "/clear",
        ),
        ("<command-name>init</command-name>", "/init"),  # the slash added if missing
        # Not only a command's tags: not a command.
        ("<command-name>/x</command-name> and some words", None),
        ("<command-args>19</command-args>", None),
        ("<local-command-stdout>ok</local-command-stdout>", None),
        ("Run /commit please", None),
    ],
)
def test_a_slash_commands_prompt(text, prompt):
    assert swe_chat.get_command_prompt(text) == prompt


def command_line(uuid: str, name: str, args: str = "") -> dict:
    """A slash command's user line, as Claude Code writes a custom command or skill."""
    text = f"<command-message>{name}</command-message>\n<command-name>/{name}</command-name>"
    if args:
        text += f"\n<command-args>{args}</command-args>"
    return {"type": "user", "uuid": uuid, "message": {"content": text}}


def expansion_line(uuid: str) -> dict:
    """The prompt a command expands to, which Claude Code marks isMeta."""
    return {"type": "user", "uuid": uuid, "isMeta": True, "message": {"content": "# Discuss"}}


def text_line(uuid: str, text: str) -> dict:
    return {"type": "assistant", "uuid": uuid, "message": {"content": text}}


def test_a_session_that_starts_with_a_slash_command_has_it_as_its_task():
    # Its only prompt is the command, so without it the session had no prompt (422).
    data = transcript(
        command_line("u1", "gsd:discuss-phase", "19"),
        expansion_line("u2"),
        call_line("a1", "toolu_1", "cat PLAN.md"),
        result_line("u3", "toolu_1", "# Plan"),
        command_line("u4", "commit"),
        expansion_line("u5"),
        text_line("a2", "Committed."),
    )

    parsed = swe_chat.parse_transcript(data)

    assert parsed.task == "/gsd:discuss-phase 19"
    assert [s["text"] for s in parsed.steps[1:]] == ["User: /commit", "Committed."]


def test_a_command_the_agent_never_answers_leaves_no_trace():
    local_clear = prompt_line(
        "u1",
        "<command-name>/clear</command-name>\n            <command-message>clear"
        "</command-message>\n            <command-args></command-args>",
    )
    data = transcript(
        # /clear, then the person's prompt: the agent never saw /clear.
        local_clear,
        prompt_line("u2", "Fix the bug"),
        text_line("a1", "Fixed."),
        # /compact and its output: Claude Code ran it itself, and the agent answers later.
        command_line("u3", "compact"),
        prompt_line("u4", "<local-command-stderr>Error during compaction</local-command-stderr>"),
        text_line("a2", "Anything else?"),
        # /exit at the end, which nothing answers.
        command_line("u5", "exit"),
    )

    parsed = swe_chat.parse_transcript(data)

    assert parsed.task == "Fix the bug"
    assert [s["text"] for s in parsed.steps] == ["Fixed.\n\nAnything else?"]


def test_a_line_nested_too_deep_to_read_is_skipped():
    data = transcript(
        prompt_line("u1", "Run the tests"),
        '{"type": "user", "message": {"content": ' + "[" * 100_000 + "]" * 100_000 + "}}",
        call_line("a1", "toolu_1", "pytest"),
    )
    with pytest.raises(RecursionError):
        json.loads(data.split(b"\n")[1])

    parsed = swe_chat.parse_transcript(data)

    assert parsed.task == "Run the tests"
    assert [s["command"] for s in parsed.steps] == ["pytest"]


def test_a_line_whose_arguments_are_too_deep_to_write_as_json_is_skipped(monkeypatch):
    # Real arguments that json.loads reads but json.dumps can't write are about 50,000
    # levels deep on Python 3.14, and take seconds to fail, so the failure is faked here.
    def too_deep(*args, **kwargs):
        raise RecursionError("maximum recursion depth exceeded")

    deep_call = {
        "type": "assistant",
        "uuid": "a1",
        "message": {
            "content": [
                {"type": "text", "text": "Writing it."},
                {"type": "tool_use", "id": "toolu_1", "name": "Write", "input": {"a": {}}},
            ]
        },
    }
    data = transcript(
        prompt_line("u1", "Write the file"), deep_call, call_line("a2", "toolu_2", "ls")
    )
    monkeypatch.setattr(swe_chat.json, "dumps", too_deep)

    parsed = swe_chat.parse_transcript(data)

    # Neither the call nor the text on its line is a step. The Bash call needs no JSON.
    assert [(s["command"], s["text"]) for s in parsed.steps] == [("ls", "```\nls\n```")]


def test_a_row_without_a_transcript_path_is_a_session_that_cant_be_imported():
    for values in ({"session_id": "s", "agent": "Claude Code"},
                   {"session_id": "s", "agent": "Claude Code", "transcript_path": ""},
                   {"session_id": "s", "agent": "Claude Code", "transcript_path": 3}):
        session = swe_chat.read_session(0, values)
        assert session.transcript_path is None
        assert session.importable is False
        assert session.why_not_importable == "The session has no transcript"


@pytest.mark.parametrize(
    ("path", "importable"),
    [
        ("../other/private/resolve/main/data.jsonl", False),
        ("transcripts/../../api/whoami", False),
        ("transcripts/..", False),
        ("/transcripts/s.jsonl", False),
        ("transcripts/s.jsonl", True),
        ("transcripts/s..jsonl", True),  # ".." inside a name is no segment
        ("transcripts/.../s.jsonl", True),
    ],
)
def test_a_transcript_path_that_could_leave_the_dataset_is_not_valid(path, importable):
    session = swe_chat.read_session(
        0, {"session_id": "s", "agent": "Claude Code", "transcript_path": path}
    )
    assert session.importable is importable
    if not importable:
        assert session.why_not_importable == "The session's transcript path is not valid"
        with pytest.raises(swe_chat.NotImportableError):
            swe_chat.fetch_transcript(session)


@pytest.mark.parametrize("values", [{"agent": "Claude Code"}, {"session_id": "s"}, None])
def test_a_row_without_a_session_id_or_agent_is_unexpected(values):
    with pytest.raises(swe_chat.hugging_face.UnexpectedAnswerError):
        swe_chat.read_session(0, values)


def test_the_session_id_is_cleaned_once_when_it_is_read():
    session = swe_chat.read_session(
        0, {"session_id": "s-\x00a\ud800", "agent": "Claude Code", "transcript_path": "t"}
    )
    # Without the NUL, which PostgreSQL text can't store, and the half UTF-16 pair.
    assert session.session_id == "s-a?"
