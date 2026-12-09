"""The answer helpers the AI modules share: phases (phases.py, #58), analysis (analysis.py, #61)
and hints (hints.py, #65). Each asks the model a question, streams the answer, reads it as
JSON and checks it, and asks once more with the reason when the answer can't be used. This
module holds what they have in common: the errors of a bad or slow answer, the text and JSON
helpers, the streaming with its time limit, and the one retry. It has no database and no
network of its own: the chat stream is a parameter, so the tests can replace it."""

import json
import re
from collections.abc import Callable, Iterator
from typing import TypeVar

# The most seconds one attempt may take, from its first request to its last piece. The read
# timeout in swiss_ai only limits the wait between pieces, so a model that keeps writing or
# reasoning could run forever.
MAX_ANSWER_SECONDS = 300
# The message of an attempt that ran past MAX_ANSWER_SECONDS. It is also the stored failure.
TOO_SLOW_MESSAGE = "The AI took more than 5 minutes to answer. Try again"
# The mark that shows text was cut.
CUT_MARK = " …[cut]"
# A fenced code block, with or without a language name such as json.
FENCE = re.compile(r"```[a-zA-Z]*\s*(.*?)\s*```", re.DOTALL)
# The type of the checked answer that answer_checked returns.
T = TypeVar("T")


class BadAnswerError(Exception):
    """The model's answer can't be used: it has no JSON, or what it says fails the caller's
    check (phases, an analysis, a hint). str(e) is a plain-language reason, shown to the
    person and sent back to the model on the retry."""


class AnswerTooSlowError(Exception):
    """An attempt took more than MAX_ANSWER_SECONDS. It is not retried: str(e) is the reason,
    shown to the person."""


def shorten(text: str | None, limit: int) -> str:
    """The text, or "" for None. Text longer than limit characters is cut to its first
    limit characters, and CUT_MARK is added so the reader knows."""
    if text is None:
        return ""
    if len(text) <= limit:
        return text
    return text[:limit] + CUT_MARK


def extract_json(answer: str, key: str) -> object:
    """The JSON in the model's answer, which may have text or a fenced code block around
    it. Tries the whole answer, then the fenced block, then decodes from each { or [ in
    order, so reasoning text with braces before the JSON is skipped. Returns the first object
    that has the key `key` (the one the caller's answer must have, such as "phases"), else the
    first list, else the first object.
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


def no_measure(partial_answer: str) -> int:
    """The progress of an answer that doesn't count its progress: always 0. With it, the only
    report while the answer streams is the first piece."""
    return 0


def stream_answer(
    messages: list[dict],
    model: str,
    chat_stream: Callable[..., Iterator[str]],
    clock: Callable[[], float],
    on_progress: Callable[[str, int], None] | None = None,
    measure: Callable[[str], int] = no_measure,
) -> str:
    """The whole answer, streamed. It must end within MAX_ANSWER_SECONDS on clock, checked
    after every piece, else AnswerTooSlowError. With on_progress, it gets ("writing", progress)
    when the first piece arrives and each time the progress goes up, where progress is measure
    of the text so far. Without on_progress nothing is reported, so measure isn't called. The
    model reasons before it writes, so nothing comes until then, and the caller reports
    "reading" before this call."""
    text = ""
    # -1, so the first piece is reported even when its progress is 0.
    best = -1
    deadline = clock() + MAX_ANSWER_SECONDS
    for piece in chat_stream(messages, model=model):
        text += piece
        if clock() > deadline:
            raise AnswerTooSlowError(TOO_SLOW_MESSAGE)
        if on_progress is None:
            continue
        value = measure(text)
        if value > best:
            best = value
            on_progress("writing", value)
    return text


def answer_checked(
    messages: list[dict],
    model: str,
    check: Callable[[str], T],
    chat_stream: Callable[..., Iterator[str]],
    clock: Callable[[], float],
    on_progress: Callable[[str, int], None] | None = None,
    measure: Callable[[str], int] = no_measure,
) -> T:
    """The checked answer of the model. check gets the whole answer text and returns the
    checked result, or raises BadAnswerError with the reason. With on_progress, it gets
    ("reading", 0) at the start of each attempt, and the streamed answer reports as
    stream_answer does. A bad answer is sent back once with its reason, and the second attempt
    starts again from reading. Each attempt has its own time limit (stream_answer); one that
    runs past it raises AnswerTooSlowError and is not retried. A second bad answer raises
    BadAnswerError, with the second reason."""
    if on_progress is not None:
        on_progress("reading", 0)
    answer = stream_answer(messages, model, chat_stream, clock, on_progress, measure)
    try:
        return check(answer)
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
        if on_progress is not None:
            on_progress("reading", 0)
        answer = stream_answer(retry, model, chat_stream, clock, on_progress, measure)
        try:
            return check(answer)
        except BadAnswerError as second:
            raise BadAnswerError(
                f"The AI's answer was not usable twice. Last problem: {second}"
            ) from second
