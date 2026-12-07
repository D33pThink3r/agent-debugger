"""The Swiss AI client: keys taking turns, a 429 tried on the next key, streamed replies, and
POST /api/llm/ping's answers. Swiss AI is faked with httpx.MockTransport, so no test sends a
request or a real key."""

import itertools
import json
from collections.abc import Callable

import httpx
import pytest

import main
import swiss_ai
from conftest import client, stream_over

# Not real keys.
KEY_A = "test-key-a"
KEY_B = "test-key-b"
PING = "/api/llm/ping"


@pytest.fixture(autouse=True)
def first_key_first(monkeypatch: pytest.MonkeyPatch):
    """Start every test with the first key's turn, whatever the tests before it sent."""
    monkeypatch.setattr(swiss_ai, "_turns", itertools.count())


def fake_swiss_ai(
    monkeypatch: pytest.MonkeyPatch, answer: Callable[[httpx.Request], httpx.Response]
) -> list[str]:
    """Send the client's requests, streamed or not, to `answer` instead of Swiss AI. Returns
    a list that gets the key of each request, in order."""
    keys = []

    def network(request: httpx.Request) -> httpx.Response:
        keys.append(request.headers["Authorization"].removeprefix("Bearer "))
        return answer(request)

    stream_over(monkeypatch, network)
    return keys


def reply(request: httpx.Request) -> httpx.Response:
    """Swiss AI's whole answer "ready" to any request."""
    return httpx.Response(200, json={"choices": [{"message": {"content": "ready"}}]})


def test_ping_answers_the_reply_and_the_configured_model(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_API_KEYS", KEY_A)
    monkeypatch.setenv("SWISSAI_MODEL", "test/model")
    models = []

    def answer(request: httpx.Request) -> httpx.Response:
        models.append(json.loads(request.content)["model"])
        return reply(request)

    keys = fake_swiss_ai(monkeypatch, answer)

    response = client.post(PING)

    assert response.status_code == 200
    assert response.json() == {"model": "test/model", "reply": "ready"}
    assert keys == [KEY_A]
    assert models == ["test/model"]


def test_requests_take_turns_between_the_keys(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_API_KEYS", f" {KEY_A} ,, {KEY_B} ")
    keys = fake_swiss_ai(monkeypatch, reply)

    for _ in range(3):
        swiss_ai.chat([{"role": "user", "content": "hi"}])

    assert keys == [KEY_A, KEY_B, KEY_A]


@pytest.mark.parametrize("status", [429, 401, 403])
def test_a_rate_limited_or_refused_key_is_tried_again_with_the_other(
    monkeypatch: pytest.MonkeyPatch, status: int
):
    monkeypatch.setenv("SWISSAI_API_KEYS", f"{KEY_A},{KEY_B}")

    def answer(request: httpx.Request) -> httpx.Response:
        if request.headers["Authorization"] == f"Bearer {KEY_A}":
            return httpx.Response(status)
        return reply(request)

    keys = fake_swiss_ai(monkeypatch, answer)

    assert swiss_ai.chat([{"role": "user", "content": "hi"}]) == "ready"
    assert keys == [KEY_A, KEY_B]


def test_ping_answers_429_when_every_key_is_rate_limited(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWISSAI_API_KEYS", f"{KEY_A},{KEY_B}")
    keys = fake_swiss_ai(monkeypatch, lambda request: httpx.Response(429))

    response = client.post(PING)

    assert response.status_code == 429
    assert response.json() == {"detail": swiss_ai.RATE_LIMITED_MESSAGE}
    assert keys == [KEY_A, KEY_B]


def test_ping_answers_429_when_one_key_is_refused_and_the_other_rate_limited(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("SWISSAI_API_KEYS", f"{KEY_A},{KEY_B}")

    def answer(request: httpx.Request) -> httpx.Response:
        refused = request.headers["Authorization"] == f"Bearer {KEY_A}"
        return httpx.Response(401 if refused else 429)

    fake_swiss_ai(monkeypatch, answer)

    response = client.post(PING)

    assert response.status_code == 429
    assert response.json() == {"detail": swiss_ai.RATE_LIMITED_MESSAGE}


def test_ping_answers_503_without_keys(monkeypatch: pytest.MonkeyPatch):
    keys = fake_swiss_ai(monkeypatch, reply)

    response = client.post(PING)

    assert response.status_code == 503
    assert response.json() == {"detail": swiss_ai.NOT_CONFIGURED_MESSAGE}
    assert keys == []


@pytest.mark.parametrize(
    ("answer", "message"),
    [
        (httpx.Response(401), swiss_ai.ACCESS_MESSAGE),
        (httpx.Response(403), swiss_ai.ACCESS_MESSAGE),
        (httpx.Response(500, text="boom"), main.SWISS_AI_ERROR_MESSAGE),
        (httpx.Response(200, json={"choices": []}), swiss_ai.UNEXPECTED_ANSWER_MESSAGE),
        (httpx.Response(200, text="not json"), swiss_ai.UNEXPECTED_ANSWER_MESSAGE),
    ],
)
def test_ping_answers_502_for_errors_without_the_key(
    monkeypatch: pytest.MonkeyPatch, answer: httpx.Response, message: str
):
    monkeypatch.setenv("SWISSAI_API_KEYS", KEY_A)
    fake_swiss_ai(monkeypatch, lambda request: answer)

    response = client.post(PING)

    assert response.status_code == 502
    assert response.json() == {"detail": message}
    assert KEY_A not in response.text


def streamed(*chunks: dict) -> httpx.Response:
    """A streamed answer: each chunk as a server-sent event, then [DONE]."""
    events = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks)
    return httpx.Response(200, text=events + "data: [DONE]\n\n")


def test_streaming_yields_the_text_and_skips_chunks_without_it(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("SWISSAI_API_KEYS", KEY_A)
    answer = streamed(
        {"choices": [{"delta": {"role": "assistant"}}]},
        {"choices": [{"delta": {"content": "Pablo "}}]},
        {"choices": [{"delta": {"content": None}}]},
        {"choices": [{"delta": {"content": "Picasso"}}]},
        {"choices": [], "usage": {"total_tokens": 9}},
    )
    fake_swiss_ai(monkeypatch, lambda request: answer)

    pieces = list(swiss_ai.chat_stream([{"role": "user", "content": "Who?"}]))

    assert pieces == ["Pablo ", "Picasso"]


def test_a_rate_limited_stream_is_tried_again_with_the_other_key(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("SWISSAI_API_KEYS", f"{KEY_A},{KEY_B}")

    def answer(request: httpx.Request) -> httpx.Response:
        if request.headers["Authorization"] == f"Bearer {KEY_A}":
            return httpx.Response(429)
        return streamed({"choices": [{"delta": {"content": "ready"}}]})

    keys = fake_swiss_ai(monkeypatch, answer)

    assert list(swiss_ai.chat_stream([{"role": "user", "content": "hi"}])) == ["ready"]
    assert keys == [KEY_A, KEY_B]


def test_ping_while_logged_out_is_a_401_before_anything_is_sent(
    monkeypatch: pytest.MonkeyPatch,
):
    main.app.dependency_overrides.clear()
    monkeypatch.setenv("SWISSAI_API_KEYS", KEY_A)
    keys = fake_swiss_ai(monkeypatch, reply)

    response = client.post(PING)

    assert response.status_code == 401
    assert response.json() == {"detail": main.NOT_LOGGED_IN_MESSAGE}
    assert keys == []
