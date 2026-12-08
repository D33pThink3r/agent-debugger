"""Phases (#58): the AI model reads a whole run and splits it into phases, stretches of
consecutive steps that each do one kind of work, and says where a phase comes back to
earlier work (a return) and whether that is going in circles (a loop).

This module is pure logic, with no database: it builds the prompt, reads and checks the
model's answer, and finds the clusters of phases that return to the same work. The phase
search streams the model's answer through find_phases, which takes the chat stream as a
parameter so the tests can fake it. Steps are numbered from 1 in the prompt and in first_step, and
their positions in the database start from 0 (step number = position + 1)."""

import json
import math
import os
import re
import time
from collections.abc import Callable, Iterator

import swiss_ai

# The model when SWISSAI_PHASES_MODEL isn't set. It is the fastest of GLM-5.3, Qwen3.8 Flash,
# Kimi K3.1 Pro and DeepSeek V4.1 Flash on a 25-step run: 34s, clean JSON. GLM-5.3 reasoned
# for minutes. Ids are as GET /v1/models lists them.
DEFAULT_MODEL = "CSCS-Inference/Qwen/Qwen3.8-Flash-Next-FP8"
# The most seconds one attempt may take, from its first request to its last piece. The read
# timeout in swiss_ai only limits the wait between pieces, so a model that keeps writing or
# reasoning could run forever.
MAX_ANSWER_SECONDS = 300
# The message of an attempt that ran past MAX_ANSWER_SECONDS. It is also the stored failure.
TOO_SLOW_MESSAGE = "The AI took more than 5 minutes to answer. Try again"
# A phase is a goal, not a command: a model that answers one phase per step gives a graph too
# long to read. So a run of N steps gets at most ceil(N / STEPS_PER_PHASE) phases.
STEPS_PER_PHASE = 3
# The meaning of each kind of work a phase can be, one line each, as the prompt tells the model.
KIND_MEANINGS = {
    "explore": "reading code to find what to change",
    "reproduce": "making the bug happen",
    "change": "editing code",
    "verify": "running tests or checks on a change",
    "wrap_up": "cleaning up and submitting",
    "other": "work that fits none of the kinds above",
    "unclear": "the kind of work can't be told",
}
# The kinds of work a phase can be, as the model must name them.
KINDS = tuple(KIND_MEANINGS)
# The message of a run with no steps to split into phases. It is the 422 of the endpoint too.
NO_STEPS_MESSAGE = "The run has no steps"
# The longest text of each part of a step that goes into the prompt, in characters. Longer
# text is cut, so a run with huge outputs still fits in the model's context.
MAX_COMMAND_CHARS = 300
MAX_OUTPUT_CHARS = 400
MAX_TASK_CHARS = 4000
# The mark that shows text was cut.
CUT_MARK = " …[cut]"
# The key a phase's number is written under in the model's answer.
FIRST_STEP_KEY = re.compile(r'"first_step"\s*:\s*(\d+)(?=\D)')
# A fenced code block, with or without a language name such as json.
FENCE = re.compile(r"```[a-zA-Z]*\s*(.*?)\s*```", re.DOTALL)


class BadAnswerError(Exception):
    """The model's answer isn't phases we can use. str(e) is a plain-language reason, shown
    to the person and sent back to the model on the retry."""


class AnswerTooSlowError(Exception):
    """An attempt took more than MAX_ANSWER_SECONDS. It is not retried: str(e) is the reason,
    shown to the person."""


SYSTEM_PROMPT = (
    "You split an AI coding agent's run into phases. A phase is a stretch of consecutive "
    "steps that together do one kind of work. The phases come in step order and cover "
    "every step, with no gaps and no overlaps. The first phase starts at step 1.\n"
    "\n"
    "Phases: start a new phase only when the agent starts working toward a different goal. "
    "A command is not a phase. Editing a file and then running it to see the effect is the "
    "same goal. Example: creating reproduce.py, running it, fixing its import and running it "
    "again is one reproduce phase. A phase usually spans several steps. A phase of one step "
    "is only right when that step fits neither neighbour.\n"
    "\n"
    "Each phase has:\n"
    + "".join(f"- kind: {kind} = {meaning}\n" for kind, meaning in KIND_MEANINGS.items())
    + "- first_step: the number of the phase's first step, as in the run (an integer)\n"
    "- summary: one sentence of at most 20 words on what the phase does\n"
    "- files: the file paths the phase works on (may be empty)\n"
    "- concern: one sentence on why this phase may be where the run went wrong, or null\n"
    "- returns_to: the index, counted from 0, of an EARLIER phase that this phase goes "
    "back to working on the same thing, such as running the same test again after a "
    "change, or null\n"
    "- loop: true only when returns_to is set and nothing useful changed since that "
    "earlier phase, so the agent goes in circles; otherwise false\n"
    "- loop_reason: one sentence on why it is a loop, only when loop is true\n"
    "\n"
    "Kinds: the kind is the goal, not the command. Edits to a reproduction script are "
    "reproduce. Adding debug prints or reading code is explore. change is only an edit meant "
    "as (part of) the fix. verify is running tests or the reproduction after a fix edit. "
    "wrap_up only at the end of the run.\n"
    "\n"
    "Returns: set returns_to only when the phase runs the same command or works on the same "
    "file for the same goal as that earlier phase. Example: rerunning python reproduce.py "
    "after an edit returns to the phase that first ran it. Opening a new file after listing "
    "a directory is not a return.\n"
    "\n"
    "Loops: set loop only when the phase ends with the same result (the same error) as the "
    "phase it returns to, and no edit in between succeeded. Example: two runs of the script "
    "that both end in the same 403 error, with only failed edits between them, are a loop. "
    "If the error changed, it is not a loop.\n"
    "\n"
    "Concerns: give a concern only where the steps show something went wrong (an error the "
    "agent ignored, an edit to the wrong file, an approach abandoned). Name the step in it, "
    "and give one to at most half of the phases. Most phases have no concern.\n"
    "\n"
    "Write the phases in order, and write first_step first in each object.\n"
    'Answer with ONLY a JSON object {"phases": [...]}, with no other text.'
)


def configured_model() -> str:
    """The model in SWISSAI_PHASES_MODEL, else DEFAULT_MODEL."""
    return os.getenv("SWISSAI_PHASES_MODEL", "").strip() or DEFAULT_MODEL


def max_phases(step_count: int) -> int:
    """The most phases a run of step_count steps may have: a third of the steps, rounded up."""
    return math.ceil(step_count / STEPS_PER_PHASE)


def shorten(text: str | None, limit: int) -> str:
    """The text, or "" for None. Text longer than limit characters is cut to its first
    limit characters, and CUT_MARK is added so the reader knows."""
    if text is None:
        return ""
    if len(text) <= limit:
        return text
    return text[:limit] + CUT_MARK


def format_step(step: dict) -> str:
    """One step as the prompt shows it, numbered from 1 (position + 1), with its text cut to
    the limits. Its command and output lines are there only when the step has them."""
    lines = [
        f"Step {step['position'] + 1} [kind: {step['kind']}]",
        f"Reason: {shorten(step['text'], MAX_OUTPUT_CHARS)}",
    ]
    if step["command"] is not None:
        lines.append(f"Command: {shorten(step['command'], MAX_COMMAND_CHARS)}")
    if step["output"] is not None:
        lines.append(f"Output: {shorten(step['output'], MAX_OUTPUT_CHARS)}")
    return "\n".join(lines)


def build_messages(task: str, steps: list[dict]) -> list[dict]:
    """The conversation for the model: the instructions, then the run. Each step is a block
    with its number (from 1), its kind and its reason, and its command and output when the
    step has them. The last line gives the phase cap for this run, so it is the freshest
    thing the model reads. Steps are dicts as db.get_steps returns them."""
    content = f"Task:\n{shorten(task, MAX_TASK_CHARS)}\n\nSteps ({len(steps)}):\n"
    for step in steps:
        content += format_step(step) + "\n\n"
    content += f"Use at most {max_phases(len(steps))} phases for these {len(steps)} steps."
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": content},
    ]


def extract_json(answer: str, key: str = "phases") -> object:
    """The JSON in the model's answer, which may have text or a fenced code block around
    it. Tries the whole answer, then the fenced block, then decodes from each { or [ in
    order, so reasoning text with braces before the JSON is skipped. Returns the first object
    that has the key `key` (default "phases"), else the first list, else the first object.
    Raises BadAnswerError "The answer has no JSON" if there is no brace at all, else "The
    answer's JSON can't be read"."""
    text = answer.strip()
    fenced = FENCE.search(text)
    for candidate in (text, fenced[1] if fenced else ""):
        try:
            return json.loads(candidate)
        except ValueError:
            pass
    starts = [i for i, char in enumerate(text) if char in "{["]
    if not starts:
        raise BadAnswerError("The answer has no JSON")
    decoder = json.JSONDecoder()
    first_list = None
    first_dict = None
    for start in starts:
        try:
            value, _ = decoder.raw_decode(text, start)
        except ValueError:
            continue
        # The object with the key wins, even after small braces in the analysis text.
        if isinstance(value, dict) and key in value:
            return value
        if isinstance(value, list) and first_list is None:
            first_list = value
        if isinstance(value, dict) and first_dict is None:
            first_dict = value
    for value in (first_list, first_dict):
        if value is not None:
            return value
    raise BadAnswerError("The answer's JSON can't be read")


def is_int(value: object) -> bool:
    """True for an integer, but not for a bool, which Python counts as one."""
    return isinstance(value, int) and not isinstance(value, bool)


def check_phases(answer: object, step_count: int) -> list[dict]:
    """The phases in the model's answer, checked and normalized, with every key present.
    The answer is {"phases": [...]} or a bare list. Raises BadAnswerError, with the reason
    in plain language, when the phases don't cover the run in order or a field is wrong.
    Phase numbers in the reasons count from 1; returns_to values are indexes from 0."""
    if step_count == 0:
        raise BadAnswerError(NO_STEPS_MESSAGE)
    if isinstance(answer, dict):
        answer = answer.get("phases")
    if not isinstance(answer, list) or not answer:
        raise BadAnswerError("The answer has no phases")
    if len(answer) > max_phases(step_count):
        raise BadAnswerError(
            f"The answer has {len(answer)} phases, but a run of {step_count} steps may have at "
            f"most {max_phases(step_count)}. "
            "Merge consecutive phases that work toward the same goal."
        )

    checked: list[dict] = []
    previous_first: int | None = None
    for index, raw in enumerate(answer):
        number = index + 1
        if not isinstance(raw, dict):
            raise BadAnswerError(f"Phase {number} is not an object")
        if raw.get("kind") not in KINDS:
            raise BadAnswerError(
                f"Phase {number} has the kind {raw.get('kind')!r}, which is not one of the kinds"
            )
        first = raw.get("first_step")
        if not is_int(first):
            raise BadAnswerError(f"Phase {number} has no step number")
        if index == 0 and first != 1:
            raise BadAnswerError(f"The first phase starts at step {first}, not at step 1")
        if previous_first is not None and first <= previous_first:
            raise BadAnswerError(
                f"Phase {number} starts at step {first}, which is not after "
                f"phase {number - 1}'s first step ({previous_first})"
            )
        if first > step_count:
            raise BadAnswerError(
                f"Phase {number} starts at step {first}, past the run's last step ({step_count})"
            )
        summary = raw.get("summary")
        if not isinstance(summary, str) or not summary.strip():
            raise BadAnswerError(f"Phase {number} has no summary")
        files = [] if raw.get("files") is None else raw["files"]
        if not isinstance(files, list) or not all(isinstance(f, str) for f in files):
            raise BadAnswerError(f"Phase {number}'s files are not a list of file paths")
        concern = raw.get("concern")
        if concern is not None and not isinstance(concern, str):
            raise BadAnswerError(f"Phase {number}'s concern is not text")
        returns_to = raw.get("returns_to")
        if returns_to is not None:
            if not is_int(returns_to):
                raise BadAnswerError(f"Phase {number}'s returns_to is not a phase index")
            if not 0 <= returns_to < index:
                raise BadAnswerError(
                    f"Phase {number} points to phase index {returns_to}, "
                    "which is not an earlier phase"
                )
        loop = False if raw.get("loop") is None else raw["loop"]
        if not isinstance(loop, bool):
            raise BadAnswerError(f"Phase {number}'s loop is not true or false")
        if loop and returns_to is None:
            raise BadAnswerError(f"Phase {number} is a loop without returns_to")
        loop_reason = raw.get("loop_reason")
        if loop_reason is not None and not isinstance(loop_reason, str):
            raise BadAnswerError(f"Phase {number}'s loop_reason is not text")
        has_loop_reason = loop_reason is not None and loop_reason.strip() != ""
        if loop and not has_loop_reason:
            raise BadAnswerError(f"Phase {number} is a loop without a loop_reason")
        if not loop and has_loop_reason:
            raise BadAnswerError(f"Phase {number} has a loop_reason but is not a loop")

        checked.append(
            {
                "kind": raw["kind"],
                "first_step": first,
                "summary": summary,
                "files": list(files),
                "concern": concern,
                "returns_to": returns_to,
                "loop": loop,
                "loop_reason": loop_reason,
            }
        )
        previous_first = first

    with_concern = sum(1 for phase in checked if phase["concern"] and phase["concern"].strip())
    concern_cap = math.ceil(len(checked) / 2)
    if with_concern > concern_cap:
        raise BadAnswerError(
            f"{with_concern} phases have a concern, but at most {concern_cap} "
            f"of {len(checked)} may. Keep a concern only where the steps show something went wrong."
        )
    return checked


def add_last_steps(phases: list[dict], step_count: int) -> list[dict]:
    """Copies of the phases, each with last_step: the step before the next phase starts, and
    the run's last step for the final phase. Together the phases cover every step."""
    result = []
    for index, phase in enumerate(phases):
        if index + 1 < len(phases):
            last = phases[index + 1]["first_step"] - 1
        else:
            last = step_count
        result.append({**phase, "last_step": last})
    return result


def find_clusters(phases: list[dict]) -> list[list[int]]:
    """The clusters of phases: a phase and every phase that returns to it, directly or
    through other returns, as sorted lists of phase indexes. Ordered by their first index,
    so a phase with no returns and no phase returning to it is a cluster of its own."""
    parent = list(range(len(phases)))

    def root(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for index, phase in enumerate(phases):
        if phase["returns_to"] is not None:
            parent[root(index)] = root(phase["returns_to"])

    clusters: dict[int, list[int]] = {}
    for index in range(len(phases)):
        clusters.setdefault(root(index), []).append(index)
    return list(clusters.values())


def find_returns(phases: list[dict]) -> list[dict]:
    """Every return, in phase order: the phase that returns, the earlier phase it goes back
    to, and whether that is a loop with its reason."""
    return [
        {
            "phase": index,
            "returns_to": phase["returns_to"],
            "loop": phase["loop"],
            "loop_reason": phase["loop_reason"],
        }
        for index, phase in enumerate(phases)
        if phase["returns_to"] is not None
    ]


def highest_first_step(partial_answer: str) -> int:
    """The highest first_step written so far in a partly streamed answer, or 0 when none is
    written yet. A number at the very end may still be growing, so it doesn't count yet."""
    numbers = [int(n) for n in FIRST_STEP_KEY.findall(partial_answer)]
    return max(numbers, default=0)


def stream_answer(
    messages: list[dict],
    model: str,
    on_progress: Callable[[str, int], None],
    chat_stream: Callable[..., Iterator[str]],
    clock: Callable[[], float] = time.monotonic,
    measure: Callable[[str], int] = highest_first_step,
) -> str:
    """The whole answer, streamed. It must end within MAX_ANSWER_SECONDS on clock, checked
    after every piece, else AnswerTooSlowError. on_progress gets ("writing", progress) when
    the first piece arrives and each time the progress goes up, where progress is measure of
    the text so far. measure defaults to highest_first_step. The model reasons before it
    writes, so nothing comes until then, and the caller reports "reading" before this call."""
    text = ""
    # -1, so the first piece is reported even when its progress is 0.
    best = -1
    deadline = clock() + MAX_ANSWER_SECONDS
    for piece in chat_stream(messages, model=model):
        text += piece
        if clock() > deadline:
            raise AnswerTooSlowError(TOO_SLOW_MESSAGE)
        value = measure(text)
        if value > best:
            best = value
            on_progress("writing", value)
    return text


def find_phases(
    task: str,
    steps: list[dict],
    model: str,
    on_progress: Callable[[str, int], None],
    chat_stream: Callable[..., Iterator[str]] | None = None,
    clock: Callable[[], float] = time.monotonic,
) -> list[dict]:
    """The phases of a run, asked from the model and checked. on_progress gets ("reading", 0)
    at the start of each attempt, then ("writing", step) as the streamed answer reaches each
    step, the highest step number so far. A bad answer is sent back once with its reason,
    and the second attempt starts again from reading. Each attempt has its own time limit
    (stream_answer); one that runs past it raises AnswerTooSlowError and is not retried.
    Returns the phases with last_step. Swiss AI's client errors are not caught here.
    chat_stream defaults to swiss_ai's, read when called, so the tests can replace it, and
    clock is time.monotonic unless the tests replace it too."""
    if not steps:
        raise BadAnswerError(NO_STEPS_MESSAGE)
    if chat_stream is None:
        chat_stream = swiss_ai.chat_stream
    messages = build_messages(task, steps)

    on_progress("reading", 0)
    answer = stream_answer(messages, model, on_progress, chat_stream, clock)
    try:
        checked = check_phases(extract_json(answer), len(steps))
    except BadAnswerError as first:
        retry = [
            *messages,
            {"role": "assistant", "content": answer},
            {
                "role": "user",
                "content": f"That answer was rejected: {first}. "
                "Answer again with only the corrected JSON.",
            },
        ]
        on_progress("reading", 0)
        answer = stream_answer(retry, model, on_progress, chat_stream, clock)
        try:
            checked = check_phases(extract_json(answer), len(steps))
        except BadAnswerError as second:
            raise BadAnswerError(
                f"The AI's answer was not usable twice. Last problem: {second}"
            ) from second
    return add_last_steps(checked, len(steps))
