"""Hints (#65, "Where should I look"): for one step of a run with long output, the AI model
says in two sentences why the agent ran the command and which line of the output the person
should look at. Like phases.py and analysis.py this module is pure logic, with no database:
it decides which steps can be asked about, builds the prompt, and reads and checks the
model's answer. The ask streams the answer through find_hint, which takes the chat stream as
a parameter so the tests can fake it. Output lines are numbered from 1 in the prompt and in
the answer; the frontend numbers them the same way, so nothing is trimmed here except the
one final newline."""

import os
import re
import time
from collections.abc import Callable, Iterator

import swiss_ai
from llm_answers import (
    BadAnswerError,
    answer_checked,
    extract_json,
    is_int,
    shorten,
)

# The model when SWISSAI_HINTS_MODEL isn't set. It is the same as the phases' and the
# analysis's model, the fastest one benchmarked. Ids are as GET /v1/models lists them.
DEFAULT_MODEL = "CSCS-Inference/Qwen/Qwen3.8-Flash-Next-FP8"
# A step's output is short, and needs no hint, when it has at most this many lines and at most
# this many characters. The frontend copies this rule exactly.
SHORT_MAX_LINES = 4
SHORT_MAX_CHARS = 200
# How many lines of a long output the prompt shows at its start and at its end. The lines
# between them are counted in one line of the prompt, so a huge output still fits.
KEEP_LINES = 100
# The longest text of one output line that goes into the prompt, in characters. Longer text is
# cut with the mark llm_answers.CUT_MARK.
MAX_LINE_CHARS = 500
# The longest command that goes into the prompt, in characters. Longer text is cut.
MAX_COMMAND_CHARS = 2000
# The longest agent's reason that goes into the prompt, in characters. Longer text is cut.
MAX_REASON_CHARS = 1000
# The most characters one sentence of the answer may keep. Longer text is cut with "…".
MAX_SENTENCE_CHARS = 250
# A fenced code block, as frontend/src/aenDetails.ts finds them. The reason is the step's text
# without its last block.
CODE_BLOCK = re.compile(r"```[^\n]*\n[\s\S]*?\n?```")
# The characters a blank line may hold, as frontend/src/aenDetails.ts counts them: ASCII
# whitespace only. Python's strip() with no argument also takes other Unicode spaces, such as
# a no-break space, which JavaScript doesn't, so the two would disagree on them.
BLANK_CHARS = " \t\r\f\v"


def configured_model() -> str:
    """The model in SWISSAI_HINTS_MODEL, else DEFAULT_MODEL."""
    return os.getenv("SWISSAI_HINTS_MODEL", "").strip() or DEFAULT_MODEL


def trim_blank_edges(text: str) -> str:
    """The text without its whole blank (whitespace-only) lines at the start and at the end.
    Blank lines inside the text stay."""
    lines = text.split("\n")
    while lines and lines[0].strip(BLANK_CHARS) == "":
        lines.pop(0)
    while lines and lines[-1].strip(BLANK_CHARS) == "":
        lines.pop()
    return "\n".join(lines)


def shown_output(output: str | None, stderr: str | None) -> str:
    """The output the person sees for a step: the output, then the stderr, each without its
    blank lines at the start and the end, joined with a newline. A text that is None or has
    only blank lines is left out: trimmed, it is empty."""
    parts = []
    for text in (output, stderr):
        if text is None:
            continue
        trimmed = trim_blank_edges(text)
        if trimmed == "":
            continue
        parts.append(trimmed)
    return "\n".join(parts)


def is_long_output(output: str | None, stderr: str | None) -> bool:
    """True when the shown output (shown_output) has more than SHORT_MAX_LINES lines, split on
    newlines, or more than SHORT_MAX_CHARS characters. Characters are counted by code point,
    as Python's len() counts them, which is how frontend/src/aenDetails.ts counts with
    [...text].length, so an emoji counts as one. Empty output is not long."""
    shown = shown_output(output, stderr)
    if shown == "":
        return False
    return len(shown.split("\n")) > SHORT_MAX_LINES or len(shown) > SHORT_MAX_CHARS


def can_hint(step: dict) -> bool:
    """True for a step that can be asked about: not an edit, not an error, and with long
    output. The step's result is set by main.add_results; a stored step has no stderr, so it
    is read with get."""
    return (
        step["kind"] != "edit"
        and step.get("result") != "error"
        and is_long_output(step["output"], step.get("stderr"))
    )


def output_lines(output: str) -> list[str]:
    """The output's lines: the output with one final newline removed, split on newlines. A
    leading blank line stays, since it is a line the person sees."""
    return output.removesuffix("\n").split("\n")


def get_reason(text: str | None) -> str | None:
    """The step's text without its last code block, stripped, or None when there is no code
    block or nothing is left. Only the last block is removed, as frontend/src/aenDetails.ts
    does. A message has no command, so callers ask this only about steps with one."""
    if text is None:
        return None
    blocks = list(CODE_BLOCK.finditer(text))
    if not blocks:
        return None
    last = blocks[-1]
    reason = (text[: last.start()] + text[last.end() :]).strip()
    return reason or None


def phase_of(position: int, phases: list[dict] | None) -> dict | None:
    """The phase that holds the step at this position (counted from 0), or None when there are
    no phases or none holds it. Phases carry first_step and last_step, numbered from 1."""
    for phase in phases or []:
        if phase["first_step"] <= position + 1 <= phase["last_step"]:
            return phase
    return None


SYSTEM_PROMPT = (
    "You read one step of an AI coding agent's run. The step has its command, the agent's "
    "reason for it, the phase it belongs to (or that phases aren't found yet) and its output, "
    "with the lines numbered from 1.\n"
    "\n"
    "Answer with:\n"
    "- why: one sentence on why the agent ran this command.\n"
    '- look: one sentence that names the line ("Line 38 shows ...") and says what it shows '
    "about the result.\n"
    "- line: the number of that line, an integer from the numbered output. Pick the single "
    "line that best tells the result.\n"
    "\n"
    "Each sentence has at most 40 words. Use only what the input shows; say \"likely\" where "
    "it doesn't show it.\n"
    "\n"
    'Answer with ONLY a JSON object {"why": ..., "look": ..., "line": ...}, with no other text.'
)


def numbered_line(number: int, text: str) -> str:
    """One output line as the prompt shows it: its number from 1, then its text, cut to
    MAX_LINE_CHARS."""
    return f"{number}: {shorten(text, MAX_LINE_CHARS)}"


def output_section(output: str) -> tuple[int, list[str]]:
    """The number of lines of the output and the lines as the prompt shows them. An output of
    more than 2 * KEEP_LINES lines shows its first and last KEEP_LINES lines, with one line in
    between that counts the lines not shown, by their real numbers."""
    lines = output_lines(output)
    count = len(lines)
    if count <= 2 * KEEP_LINES:
        return count, [numbered_line(n, lines[n - 1]) for n in range(1, count + 1)]
    head = [numbered_line(n, lines[n - 1]) for n in range(1, KEEP_LINES + 1)]
    tail = [numbered_line(n, lines[n - 1]) for n in range(count - KEEP_LINES + 1, count + 1)]
    gap = f"… lines {KEEP_LINES + 1}-{count - KEEP_LINES} not shown …"
    return count, [*head, gap, *tail]


def phase_line(phase: dict | None) -> str:
    """The phase as the prompt shows it: its kind and summary, and its concern when it has a
    non-blank one, or that no phase is found yet."""
    if phase is None:
        return "Phase: none found yet"
    line = f"Phase: {phase['kind']}: {phase['summary']}"
    if phase["concern"] and phase["concern"].strip():
        line += f" Concern: {phase['concern']}"
    return line


def build_messages(step: dict, phase: dict | None) -> list[dict]:
    """The conversation for the model: the instructions, then the step. The last line gives the
    number of lines the answer's line must be from, so it is the freshest thing the model
    reads. The step is a dict as db.get_steps returns it, with its result (main.add_results)."""
    count, lines = output_section(step["output"])
    reason = get_reason(step["text"])
    if reason is None:
        reason_text = "Agent's reason: none recorded"
    else:
        reason_text = f"Agent's reason:\n{shorten(reason, MAX_REASON_CHARS)}"
    content = (
        f"Command:\n{shorten(step['command'], MAX_COMMAND_CHARS)}\n\n"
        f"{reason_text}\n\n"
        f"{phase_line(phase)}\n\n"
        f"Output ({count} lines, numbered from 1):\n" + "\n".join(lines) + "\n\n"
        f"Answer for a line from 1 to {count}."
    )
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": content},
    ]


def cut_sentence(text: str) -> str:
    """The sentence, stripped. One longer than MAX_SENTENCE_CHARS is cut to its first 249
    characters, without the spaces at the end, and "…" is added."""
    stripped = text.strip()
    if len(stripped) <= MAX_SENTENCE_CHARS:
        return stripped
    return stripped[: MAX_SENTENCE_CHARS - 1].rstrip() + "…"


def check_hint(answer: object, line_count: int) -> dict:
    """The hint in the model's answer, checked and normalized: why and look as sentences cut
    to MAX_SENTENCE_CHARS, and line as an integer. Raises BadAnswerError with the reason in
    plain language when the answer can't be used. The line must be one of the output's lines,
    numbered from 1 to line_count."""
    if not isinstance(answer, dict):
        raise BadAnswerError("The answer is not a JSON object")
    why = answer.get("why")
    if not isinstance(why, str) or not why.strip():
        raise BadAnswerError("The answer has no why")
    look = answer.get("look")
    if not isinstance(look, str) or not look.strip():
        raise BadAnswerError("The answer has no look")
    line = answer.get("line")
    if not is_int(line):
        raise BadAnswerError("line is not a line number")
    if not 1 <= line <= line_count:
        raise BadAnswerError(
            f"line is {line}, but the output's lines are numbered 1 to {line_count}"
        )
    return {"why": cut_sentence(why), "look": cut_sentence(look), "line": line}


def find_hint(
    step: dict,
    phase: dict | None,
    model: str,
    chat_stream: Callable[..., Iterator[str]] | None = None,
    clock: Callable[[], float] = time.monotonic,
) -> dict:
    """The hint for a step, asked from the model and checked. No progress is reported, since
    the ask is a single answer the person waits for (answer_checked gets no on_progress). A bad
    answer is sent back once with its reason, and the second attempt starts again. Each attempt
    has its own time limit (llm_answers.stream_answer); one that runs past it raises
    AnswerTooSlowError and is not retried. Swiss AI's client errors are not caught here.
    chat_stream defaults to swiss_ai's, read when called, so the tests can replace it, and
    clock is time.monotonic unless the tests replace it too."""
    if chat_stream is None:
        chat_stream = swiss_ai.chat_stream
    messages = build_messages(step, phase)
    line_count = len(output_lines(step["output"]))

    return answer_checked(
        messages,
        model,
        lambda answer: check_hint(extract_json(answer, key="line"), line_count),
        chat_stream,
        clock,
    )
