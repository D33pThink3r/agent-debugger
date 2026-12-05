"""GET /api/datasets/swe-chat/sessions and POST /api/runs/import/swe-chat/{row}, with Hugging
Face (httpx.get for the rows, httpx.stream for a transcript) and the database faked."""

from contextlib import contextmanager
from pathlib import Path

import httpx
import psycopg
import pytest

import db
import swe_chat
from conftest import client
from hugging_face import FILTER_URL, ROWS_URL

TRANSCRIPT = (Path(__file__).parent / "fixtures" / "claude-code-transcript.jsonl").read_bytes()
TOO_LARGE = swe_chat.MAX_TRANSCRIPT_BYTES + 1


MISSING = object()  # a transcript_path column the row doesn't have


def session_row(
    session_id: str, agent: str, score: str | float | None, transcript_path: object = None
) -> dict:
    """A sessions row with the columns we read, and one we don't. The transcript is
    transcripts/<session id>.jsonl unless transcript_path says otherwise."""
    if transcript_path is None:
        transcript_path = f"transcripts/{session_id}.jsonl"
    row = {
        "session_id": session_id,
        "repo_id": "acme/widgets",
        "created_at": "2026-01-22T10:00:00Z",
        "agent": agent,
        "tool_call_count": 3.0,
        "session_success": score,
        "transcript_path": transcript_path,
        "user_persona": "Expert Nitpicker",
    }
    if transcript_path is MISSING:
        del row["transcript_path"]
    return row


# The fake dataset: by row.
ROWS = [
    session_row("s-solved", "Claude Code", "72.0"),
    session_row("s-gemini", "Gemini CLI", "90"),
    session_row("s-failed", "Claude Code", None),
    session_row("s-large", "Claude Code", "80"),  # its transcript says it is too large
    session_row("s-large-unsaid", "Claude Code", "80"),  # too large, without saying so
    session_row("s-no-path", "Claude Code", 80.0, transcript_path=MISSING),
    session_row("s-empty-path", "Claude Code", 80, transcript_path=""),
    session_row("s-odd", "Claude Code", "80", transcript_path="transcripts/a b#1?.jsonl"),
    session_row("s-gone", "Claude Code", "80"),  # Hugging Face has no such file
    session_row("s-\x00nul", "Claude Code", "80"),  # stored and looked up as "s-nul"
    session_row("s-escape", "Claude Code", "80", transcript_path="../../other/data.jsonl"),
]


def is_importable_row(row: dict) -> bool:
    """What swe_chat.IMPORTABLE_WHERE keeps: a Claude Code session with a transcript path."""
    path = row.get("transcript_path")
    return row["agent"] == swe_chat.CLAUDE_CODE and path is not None and path != ""


class FakeHuggingFace:
    def __init__(self) -> None:
        self.row_calls: list[dict] = []
        self.downloads: list[str] = []
        self.chunks_read = 0


@pytest.fixture
def hugging_face(monkeypatch: pytest.MonkeyPatch) -> FakeHuggingFace:
    fake = FakeHuggingFace()

    def fake_get(url: str, params: dict, headers: dict, timeout: float):
        fake.row_calls.append({"url": url, **params})
        found = list(enumerate(ROWS))
        if url == FILTER_URL:
            # Hugging Face's /filter: the rows its where clause keeps, with their row numbers.
            assert params["where"] == swe_chat.IMPORTABLE_WHERE
            found = [(i, row) for i, row in found if is_importable_row(row)]
        page = found[params["offset"] : params["offset"] + params["length"]]
        rows = [{"row_idx": i, "row": row, "truncated_cells": []} for i, row in page]
        return httpx.Response(
            200,
            json={"rows": rows, "num_rows_total": len(found)},
            request=httpx.Request("GET", url),
        )

    def chunks(count: int):
        for _ in range(count):
            fake.chunks_read += 1
            yield b"x" * (1024 * 1024)

    @contextmanager
    def fake_stream(method, url, headers, timeout, follow_redirects):
        fake.downloads.append(url)
        request = httpx.Request(method, url)
        if url.endswith("s-large.jsonl"):
            # Says its size; the body must not be read.
            response = httpx.Response(
                200, headers={"Content-Length": str(TOO_LARGE)}, content=chunks(6), request=request
            )
        elif url.endswith("s-large-unsaid.jsonl"):
            # No Content-Length: 100 MB, of which no more than the limit may be read.
            response = httpx.Response(200, content=chunks(100), request=request)
        elif url.endswith("s-gone.jsonl"):
            response = httpx.Response(404, request=request)
        else:
            response = httpx.Response(200, content=TRANSCRIPT, request=request)
        yield response

    monkeypatch.setattr(httpx, "get", fake_get)
    monkeypatch.setattr(httpx, "stream", fake_stream)
    return fake


@pytest.fixture
def database(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Stand in for the database: the stored runs' ids by session, and the saved runs."""
    stored: dict = {"ids": {}, "saved": [], "conflict": None}

    def fake_find(sessions: list[str]) -> dict[str, int]:
        return {s: stored["ids"][s] for s in sessions if s in stored["ids"]}

    def fake_save_run(nebius_row, run, task, steps, *, swe_chat_session=None, score=None):
        if stored["conflict"] is not None:
            # Another request stored the session meanwhile.
            stored["ids"][swe_chat_session] = stored["conflict"]
            raise psycopg.errors.UniqueViolation("duplicate key")
        stored["saved"].append(
            {"nebius_row": nebius_row, "run": run, "task": task, "steps": steps,
             "swe_chat_session": swe_chat_session, "score": score}
        )
        run_id = 100 + len(stored["saved"])
        stored["ids"][swe_chat_session] = run_id
        return run_id

    monkeypatch.setattr(db, "find_swe_chat_runs", fake_find)
    monkeypatch.setattr(db, "save_run", fake_save_run)
    return stored


def test_the_session_list(hugging_face, database):
    database["ids"]["s-failed"] = 7

    response = client.get("/api/datasets/swe-chat/sessions", params={"offset": 0, "limit": 2})

    assert response.status_code == 200
    # Only the sessions that can be imported, each with its row in the whole dataset: the
    # Gemini CLI session in row 1 is left out. total counts the importable sessions.
    assert response.json() == {
        "total": sum(is_importable_row(row) for row in ROWS),
        "sessions": [
            {
                "row": 0,
                "session_id": "s-solved",
                "repo": "acme/widgets",
                "created_at": "2026-01-22T10:00:00Z",
                "agent": "Claude Code",
                "tool_call_count": 3,
                "score": 72.0,
                "solved": True,
                "importable": True,
                "why_not_importable": None,
                "run_id": None,
            },
            {
                "row": 2,
                "session_id": "s-failed",
                "repo": "acme/widgets",
                "created_at": "2026-01-22T10:00:00Z",
                "agent": "Claude Code",
                "tool_call_count": 3,
                "score": None,
                "solved": False,
                "importable": True,
                "why_not_importable": None,
                "run_id": 7,
            },
        ],
    }
    # Asked with /filter on the sessions config, from the first importable session on.
    assert hugging_face.row_calls == [
        {
            "url": FILTER_URL,
            "dataset": "SALT-NLP/SWE-chat",
            "config": "sessions",
            "split": "train",
            "where": swe_chat.IMPORTABLE_WHERE,
            "offset": 0,
            "length": 2,
        }
    ]


def test_the_session_list_leaves_out_sessions_that_cannot_be_imported(hugging_face, database):
    response = client.get("/api/datasets/swe-chat/sessions", params={"offset": 0, "limit": 50})

    sessions = response.json()["sessions"]
    assert [s["session_id"] for s in sessions] == [
        "s-solved", "s-failed", "s-large", "s-large-unsaid", "s-odd", "s-gone", "s-nul",
        "s-escape",
    ]
    # Hugging Face can't check a transcript path, so a path that leaves the dataset is
    # listed, and the row says why it can't be imported.
    escape = sessions[-1]
    assert escape["importable"] is False
    assert escape["why_not_importable"] == "The session's transcript path is not valid"


def test_import_looks_up_the_row_in_the_whole_dataset(hugging_face, database):
    # Row 2 is the second importable session, but the import asks for row 2 itself.
    assert client.post("/api/runs/import/swe-chat/2").status_code == 201

    assert hugging_face.row_calls[0]["url"] == ROWS_URL
    assert hugging_face.row_calls[0]["offset"] == 2
    assert database["saved"][0]["swe_chat_session"] == "s-failed"


def test_a_session_page_is_fetched_once(hugging_face, database):
    first = client.get("/api/datasets/swe-chat/sessions", params={"limit": 2}).json()

    database["ids"]["s-solved"] = 9
    second = client.get("/api/datasets/swe-chat/sessions", params={"limit": 2}).json()

    assert len(hugging_face.row_calls) == 1
    # The run ids are read every time, so a session imported meanwhile shows its run.
    assert first["sessions"][0]["run_id"] is None
    assert second["sessions"][0]["run_id"] == 9


def test_import_a_new_session(hugging_face, database):
    response = client.post("/api/runs/import/swe-chat/0")

    assert response.status_code == 201
    assert response.json() == {"id": 101}
    # The transcript's path is the row's transcript_path.
    assert hugging_face.downloads == [
        "https://huggingface.co/datasets/SALT-NLP/SWE-chat/resolve/main/transcripts/s-solved.jsonl"
    ]
    (saved,) = database["saved"]
    assert saved["nebius_row"] is None
    assert saved["swe_chat_session"] == "s-solved"
    assert saved["score"] == 72.0
    assert saved["run"] == {
        "instance_id": "s-solved",
        "model_name": "claude-test-1",
        "target": True,
        "exit_status": None,
    }
    assert saved["task"].startswith("Fix the failing test in parse.py")
    assert len(saved["steps"]) == 8


def test_a_session_under_70_or_without_a_score_is_a_failed_run(hugging_face, database):
    assert client.post("/api/runs/import/swe-chat/2").status_code == 201

    (saved,) = database["saved"]
    assert saved["run"]["target"] is False
    assert saved["score"] is None


def test_import_an_already_imported_session(hugging_face, database):
    database["ids"]["s-solved"] = 42

    response = client.post("/api/runs/import/swe-chat/0")

    assert response.status_code == 200
    assert response.json() == {"id": 42}
    assert hugging_face.downloads == []  # the transcript isn't fetched again
    assert database["saved"] == []


def test_a_session_imported_meanwhile_is_already_imported(hugging_face, database):
    database["conflict"] = 43

    response = client.post("/api/runs/import/swe-chat/0")

    assert response.status_code == 200
    assert response.json() == {"id": 43}


def test_import_an_unknown_row(hugging_face, database):
    response = client.post(f"/api/runs/import/swe-chat/{len(ROWS)}")

    assert response.status_code == 404


def test_import_a_session_that_is_not_claude_code(hugging_face, database):
    response = client.post("/api/runs/import/swe-chat/1")

    assert response.status_code == 422
    assert response.json() == {"detail": "Only Claude Code sessions can be imported"}
    assert hugging_face.downloads == []


@pytest.mark.parametrize("row", [3, 4])
def test_import_a_transcript_that_is_too_large(hugging_face, database, row):
    response = client.post(f"/api/runs/import/swe-chat/{row}")

    assert response.status_code == 422
    assert "too large" in response.json()["detail"]
    assert database["saved"] == []
    # Row 3 says its size, so none of it is read; row 4 is read up to just past the limit.
    assert hugging_face.chunks_read == (0 if row == 3 else swe_chat.MAX_TRANSCRIPT_MB + 1)


def test_hugging_face_refusing_the_transcript_is_a_502_about_the_token(
    hugging_face, database, monkeypatch
):
    @contextmanager
    def refusing_stream(method, url, headers, timeout, follow_redirects):
        yield httpx.Response(403, request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "stream", refusing_stream)

    response = client.post("/api/runs/import/swe-chat/0")

    assert response.status_code == 502
    assert "token" in response.json()["detail"]
    assert database["saved"] == []


def test_the_token_goes_with_the_transcript_request(hugging_face, database, monkeypatch):
    monkeypatch.setenv("HF_TOKEN", "hf_test_token")
    sent: list[dict] = []

    @contextmanager
    def recording_stream(method, url, headers, timeout, follow_redirects):
        sent.append(headers)
        yield httpx.Response(200, content=TRANSCRIPT, request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "stream", recording_stream)

    assert client.post("/api/runs/import/swe-chat/0").status_code == 201
    assert sent == [{"Authorization": "Bearer hf_test_token"}]


def test_import_a_session_whose_transcript_path_leaves_the_dataset(hugging_face, database):
    # The list shows it as not importable
    # (test_the_session_list_leaves_out_sessions_that_cannot_be_imported).
    response = client.post("/api/runs/import/swe-chat/10")

    assert response.status_code == 422
    assert response.json() == {"detail": "The session's transcript path is not valid"}
    assert hugging_face.downloads == []  # the token went nowhere


@pytest.mark.parametrize("row", [5, 6])
def test_import_a_session_without_a_transcript(hugging_face, database, row):
    response = client.post(f"/api/runs/import/swe-chat/{row}")

    assert response.status_code == 422
    assert response.json() == {"detail": "The session has no transcript"}
    assert hugging_face.downloads == []


def test_the_transcript_path_is_quoted_for_the_url(hugging_face, database):
    assert client.post("/api/runs/import/swe-chat/7").status_code == 201
    # The space, # and ? are quoted; the slash stays.
    assert hugging_face.downloads == [
        "https://huggingface.co/datasets/SALT-NLP/SWE-chat/resolve/main/"
        "transcripts/a%20b%231%3F.jsonl"
    ]


def test_a_transcript_hugging_face_does_not_have_is_a_502_that_says_so(hugging_face, database):
    response = client.post("/api/runs/import/swe-chat/8")

    assert response.status_code == 502
    assert response.json() == {"detail": swe_chat.TRANSCRIPT_NOT_FOUND_MESSAGE}
    assert database["saved"] == []


def test_a_session_id_with_a_nul_is_looked_up_as_it_is_stored(hugging_face, database):
    assert client.post("/api/runs/import/swe-chat/9").status_code == 201
    (saved,) = database["saved"]
    assert saved["swe_chat_session"] == saved["run"]["instance_id"] == "s-nul"

    # Imported again: found under the same id, not stored twice.
    response = client.post("/api/runs/import/swe-chat/9")

    assert response.status_code == 200
    assert response.json() == {"id": 101}
    assert len(database["saved"]) == 1
