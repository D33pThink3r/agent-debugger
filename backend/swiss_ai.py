"""A client for the Swiss AI inference API, which answers like OpenAI's chat completions.

Each key may send 15 requests a minute, so SWISSAI_API_KEYS can hold several keys,
comma-separated. Requests take turns between them, and a request a key is rate limited
(429) or refused (401, 403) for is tried once with each other key. The keys are read on
every request and never logged."""

import itertools
import json
import logging
import os
from collections.abc import Iterator
from contextlib import contextmanager

import httpx

logger = logging.getLogger(__name__)

API_URL = "https://api.swissai.svc.cscs.ch/v1/chat/completions"
# The model when SWISSAI_MODEL isn't set. Ids are as GET /v1/models lists them, with the
# provider in front ("CSCS-Inference/", "RCP-AIaaS/").
DEFAULT_MODEL = "CSCS-Inference/zai-org/GLM-5.3"
# Long: a large model can take a minute to write a long answer.
TIMEOUT_SECONDS = 120
# The 503's message when SWISSAI_API_KEYS is not set.
NOT_CONFIGURED_MESSAGE = "Swiss AI is not configured"
# The 429's message when no key may send another request this minute.
RATE_LIMITED_MESSAGE = "Swiss AI rate limit reached, try again in a minute"
# The 502's message when Swiss AI refuses every key (401 or 403).
ACCESS_MESSAGE = "The Swiss AI key is wrong or has no access to this model"
# The 502's message when Swiss AI answers, but not in the shape we expect.
UNEXPECTED_ANSWER_MESSAGE = "Unexpected answer from Swiss AI"


class SwissAiNotConfiguredError(Exception):
    """SWISSAI_API_KEYS is not set."""

    def __init__(self) -> None:
        super().__init__(NOT_CONFIGURED_MESSAGE)


class SwissAiRateLimitedError(Exception):
    """Every key was refused with a 429."""

    def __init__(self) -> None:
        super().__init__(RATE_LIMITED_MESSAGE)


class SwissAiAccessError(Exception):
    """Swiss AI refused every key (401 or 403)."""

    def __init__(self) -> None:
        super().__init__(ACCESS_MESSAGE)


class SwissAiUnexpectedAnswerError(Exception):
    """Swiss AI answered, but not in the shape we expect."""

    def __init__(self) -> None:
        super().__init__(UNEXPECTED_ANSWER_MESSAGE)


def api_keys() -> list[str]:
    """The keys in SWISSAI_API_KEYS, without blanks. Empty when it isn't set. Read on every
    request, so no key sits in a module variable and the tests can set or unset them."""
    return [k.strip() for k in os.getenv("SWISSAI_API_KEYS", "").split(",") if k.strip()]


def configured_model() -> str:
    """The model in SWISSAI_MODEL, else DEFAULT_MODEL."""
    return os.getenv("SWISSAI_MODEL", "").strip() or DEFAULT_MODEL


def auth_header(key: str) -> dict[str, str]:
    """The Authorization header that sends the key."""
    return {"Authorization": f"Bearer {key}"}


# Counts the requests, so each starts with the next key. itertools.count is safe to share
# between the threads FastAPI runs requests in.
_turns = itertools.count()


def keys_in_order() -> list[str]:
    """Every key, starting with the one whose turn it is: with keys A, B and C, requests get
    [A, B, C], then [B, C, A], then [C, A, B]. Any key can carry on a conversation, because
    each request sends the whole conversation. Raises SwissAiNotConfiguredError when there
    is no key."""
    keys = api_keys()
    if not keys:
        raise SwissAiNotConfiguredError()
    start = next(_turns) % len(keys)
    return keys[start:] + keys[:start]


@contextmanager
def open_answer(
    messages: list[dict], stream: bool, model: str | None
) -> Iterator[httpx.Response]:
    """Send the conversation with the first key Swiss AI accepts, and give its answer,
    unread. A key that is rate limited (429) or refused (401 or 403) moves on to the next,
    so a revoked key doesn't fail the requests that start with it.

    Raises SwissAiNotConfiguredError without a key, SwissAiAccessError if every key is
    refused, SwissAiRateLimitedError if none is accepted otherwise, and httpx.HTTPError if
    Swiss AI can't be reached or answers with another error."""
    refused = 0
    keys = keys_in_order()
    for key in keys:
        with httpx.stream(
            "POST",
            API_URL,
            json=request_body(messages, stream, model),
            headers=auth_header(key),
            timeout=TIMEOUT_SECONDS,
        ) as response:
            if response.status_code in (401, 403):
                refused += 1
                logger.warning("Swiss AI refused one of the keys (%s)", response.status_code)
                continue
            if response.status_code == 429:
                continue
            if response.is_error:
                response.read()  # so the log can show what Swiss AI said
                response.raise_for_status()
            yield response
            return
    raise SwissAiAccessError() if refused == len(keys) else SwissAiRateLimitedError()


def request_body(messages: list[dict], stream: bool, model: str | None) -> dict:
    """The JSON of a chat completion request: the model (None: the configured one), the
    conversation so far as OpenAI-style messages ({"role": ..., "content": ...}), and
    whether to stream."""
    return {"model": model or configured_model(), "messages": messages, "stream": stream}


def chat(messages: list[dict], model: str | None = None) -> str:
    """Send the conversation to the model (None: the configured one) and return its whole
    reply.

    Raises like open_answer, and SwissAiUnexpectedAnswerError if the answer has another
    shape."""
    with open_answer(messages, stream=False, model=model) as response:
        response.read()

    try:
        reply = response.json()["choices"][0]["message"]["content"]
        if not isinstance(reply, str):
            raise TypeError("content is not text")
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise SwissAiUnexpectedAnswerError() from e
    return reply


def chunk_text(line: str) -> str:
    """The text in one line of a streamed answer, else "". The lines are server-sent events:
    "data: {chunk JSON}", blank lines between them, and "data: [DONE]" at the end. A chunk
    with no choices (such as a usage report) or no content has no text."""
    if not line.startswith("data:"):
        return ""
    data = line.removeprefix("data:").strip()
    if data == "[DONE]":
        return ""
    try:
        choices = json.loads(data)["choices"]
        content = choices[0]["delta"].get("content") if choices else None
    except (ValueError, KeyError, IndexError, TypeError, AttributeError) as e:
        raise SwissAiUnexpectedAnswerError() from e
    return content if isinstance(content, str) else ""


def chat_stream(messages: list[dict], model: str | None = None) -> Iterator[str]:
    """Send the conversation to the model (None: the configured one) and yield its reply
    piece by piece as it is written.
    Raises like chat. A key is refused before any text, so trying the next one never
    repeats text already yielded."""
    with open_answer(messages, stream=True, model=model) as response:
        for line in response.iter_lines():
            text = chunk_text(line)
            if text:
                yield text
