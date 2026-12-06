"""The Hugging Face helper both datasets use: which requests carry the token, Hugging Face's
401 or 403 as our 502, and /rows answers we can't read."""

import json
from contextlib import contextmanager

import httpx
import pytest

import db
import hugging_face
import nebius
import swe_chat
from conftest import client, nebius_run

# Not a real token.
TOKEN = "hf_test_token"
NEBIUS_PAGE = "/api/datasets/nebius/runs?limit=1"
SWE_CHAT_PAGE = "/api/datasets/swe-chat/sessions"
# A sessions row with only the columns read_session needs.
SESSION = {
    "session_id": "s-1",
    "agent": "Claude Code",
    "transcript_path": "transcripts/s-1.jsonl",
}


def rows_answer(url: str, dataset: str, truncated_cells: tuple[str, ...] = ()) -> httpx.Response:
    """A /rows answer with one row of the dataset: a nebius run or a SWE-chat session."""
    values = nebius_run("task-0") if dataset == nebius.DATASET else SESSION
    rows = [{"row_idx": 0, "row": values, "truncated_cells": list(truncated_cells)}]
    return httpx.Response(
        200, json={"rows": rows, "num_rows_total": 1}, request=httpx.Request("GET", url)
    )


@pytest.fixture
def no_runs_stored(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(db, "find_nebius_runs", lambda rows: {})
    monkeypatch.setattr(db, "find_swe_chat_runs", lambda sessions: {})


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch, no_runs_stored) -> list[tuple[str, dict]]:
    """Stand in for Hugging Face's /rows (httpx.get) with a one-row page of the dataset asked
    for. Each request's dataset and headers are added to the list."""
    requests: list[tuple[str, dict]] = []

    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        requests.append((params["dataset"], headers))
        return rows_answer(url, params["dataset"])

    monkeypatch.setattr(httpx, "get", fake_get)
    return requests


def test_with_hf_token_set_only_swe_chat_requests_carry_it(sent, monkeypatch):
    monkeypatch.setenv("HF_TOKEN", TOKEN)

    assert client.get(NEBIUS_PAGE).status_code == 200
    assert client.get(SWE_CHAT_PAGE).status_code == 200

    # nebius is public: a wrong or expired token must never break it.
    assert sent == [
        (nebius.DATASET, {}),
        (swe_chat.DATASET, {"Authorization": f"Bearer {TOKEN}"}),
    ]


@pytest.mark.parametrize("value", [None, ""])
def test_no_token_is_sent_when_hf_token_is_unset_or_empty(sent, monkeypatch, value):
    if value is None:
        monkeypatch.delenv("HF_TOKEN", raising=False)
    else:
        monkeypatch.setenv("HF_TOKEN", value)

    assert client.get(NEBIUS_PAGE).status_code == 200
    assert client.get(SWE_CHAT_PAGE).status_code == 200

    assert sent == [(nebius.DATASET, {}), (swe_chat.DATASET, {})]


def test_the_token_is_not_sent_after_a_redirect_to_another_host(monkeypatch):
    """A transcript's request carries the token, but the CDN that Hugging Face redirects
    large files to must not get it. httpx's own redirect handling, over a fake network."""
    monkeypatch.setenv("HF_TOKEN", TOKEN)
    seen: list[tuple[str, str | None]] = []

    def network(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.host, request.headers.get("Authorization")))
        if request.url.host == "huggingface.co":
            return httpx.Response(
                302, headers={"Location": "https://cdn-lfs.hf.co/repos/s-1.jsonl"}
            )
        return httpx.Response(200, content=b"the transcript")

    @contextmanager
    def stream_over_fake_network(method: str, url: str, **kwargs):
        with httpx.Client(transport=httpx.MockTransport(network)) as fake_client:
            with fake_client.stream(method, url, **kwargs) as response:
                yield response

    monkeypatch.setattr(httpx, "stream", stream_over_fake_network)

    data = hugging_face.download(swe_chat.FILES_URL + SESSION["transcript_path"], 1000)

    assert data == b"the transcript"
    assert seen == [("huggingface.co", f"Bearer {TOKEN}"), ("cdn-lfs.hf.co", None)]


@pytest.mark.parametrize("status", [401, 403])
def test_swe_chat_refused_by_hugging_face_is_a_502_about_the_token(monkeypatch, status):
    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        return httpx.Response(status, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", fake_get)

    for method, url in (("GET", SWE_CHAT_PAGE), ("POST", "/api/runs/import/swe-chat/0")):
        response = client.request(method, url)
        assert response.status_code == 502, url
        assert response.json() == {"detail": hugging_face.ACCESS_MESSAGE}, url


@pytest.mark.parametrize("status", [401, 403])
def test_nebius_refused_by_hugging_face_is_a_502_like_any_other_error(monkeypatch, status):
    # nebius never sends the token, so the message must not blame it.
    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        return httpx.Response(status, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", fake_get)

    response = client.get(NEBIUS_PAGE)

    assert response.status_code == 502
    assert response.json() == {"detail": HUGGING_FACE_ERROR_ANSWER}


# The whole messages for the person, with what to do: waiting can fix both.
HUGGING_FACE_ERROR_ANSWER = "Hugging Face could not answer right now. Try again in a moment"
HUGGING_FACE_UNREACHABLE = "Hugging Face could not be reached. Try again in a moment"


@pytest.mark.parametrize("url", [NEBIUS_PAGE, SWE_CHAT_PAGE])
def test_an_error_answer_is_logged_with_its_status_and_text(monkeypatch, caplog, url):
    # What Hugging Face answers while it builds a dataset's index for /filter (#50).
    error_text = '{"error":"the dataset index is loading, this may take longer than usual"}'

    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        return httpx.Response(503, text=error_text, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", fake_get)

    response = client.get(url)

    assert response.status_code == 502
    # Not "could not be reached": it did answer. Its words are for the log, not the person.
    assert response.json() == {"detail": HUGGING_FACE_ERROR_ANSWER}
    assert "503" in caplog.text
    assert error_text in caplog.text


@pytest.mark.parametrize("url", [NEBIUS_PAGE, SWE_CHAT_PAGE])
def test_no_answer_at_all_is_could_not_be_reached(monkeypatch, url):
    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        raise httpx.ConnectTimeout("timed out", request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", fake_get)

    response = client.get(url)

    assert response.status_code == 502
    assert response.json() == {"detail": HUGGING_FACE_UNREACHABLE}


@pytest.mark.parametrize(
    "body",
    [
        b"<html>not JSON</html>",
        json.dumps([]).encode(),  # not an object
        json.dumps({"rows": []}).encode(),  # no num_rows_total
        json.dumps({"rows": [], "num_rows_total": "1"}).encode(),
        json.dumps({"rows": [{"row_idx": 0, "row": {}}], "num_rows_total": 1}).encode(),
    ],
)
@pytest.mark.parametrize("url", [NEBIUS_PAGE, SWE_CHAT_PAGE])
def test_an_answer_of_another_shape_is_a_502(monkeypatch, no_runs_stored, body, url):
    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        return httpx.Response(200, content=body, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", fake_get)

    response = client.get(url)

    assert response.status_code == 502
    assert response.json() == {"detail": hugging_face.UNEXPECTED_ANSWER_MESSAGE}


def test_a_swe_chat_row_that_is_not_an_object_is_a_502(monkeypatch, no_runs_stored):
    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        rows = [{"row_idx": 0, "row": ["s-1"], "truncated_cells": []}]
        return httpx.Response(
            200, json={"rows": rows, "num_rows_total": 1}, request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(httpx, "get", fake_get)

    response = client.get(SWE_CHAT_PAGE)

    assert response.status_code == 502
    assert response.json() == {"detail": hugging_face.UNEXPECTED_ANSWER_MESSAGE}


@pytest.mark.parametrize(
    ("url", "truncated", "status", "detail"),
    [
        (NEBIUS_PAGE, "trajectory", 502, "The run is too large to load"),
        (SWE_CHAT_PAGE, "transcript_path", 502, hugging_face.UNEXPECTED_ANSWER_MESSAGE),
        # A column read_session doesn't need may be cut short.
        (SWE_CHAT_PAGE, "user_persona", 200, None),
    ],
)
def test_a_cell_cut_short(monkeypatch, no_runs_stored, url, truncated, status, detail):
    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        return rows_answer(url, params["dataset"], truncated_cells=(truncated,))

    monkeypatch.setattr(httpx, "get", fake_get)

    response = client.get(url)

    assert response.status_code == status
    if detail is not None:
        assert response.json() == {"detail": detail}
