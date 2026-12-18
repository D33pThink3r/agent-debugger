"""POST /api/runs/import/files with a Claude Code transcript (.jsonl): stored as a run of the
"claude-code" source, with the transcript's task and steps, and no hidden tests."""

import json
from pathlib import Path

import pytest

import db
import main
import outcome
import swe_chat
from conftest import client, nebius_run

TRANSCRIPT = (Path(__file__).parent / "fixtures" / "claude-code-transcript.jsonl").read_bytes()


def with_session_id(data: bytes, session_id: str) -> bytes:
    """The transcript with sessionId on each line, as Claude Code writes it."""
    lines = []
    for raw_line in data.split(b"\n"):
        if raw_line.strip():
            line = json.loads(raw_line)
            line["sessionId"] = session_id
            lines.append(json.dumps(line).encode())
    return b"\n".join(lines) + b"\n"


@pytest.fixture
def saved(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    """Stand in for db.save_run: each saved run gets the next id, 1 first."""
    runs: list[dict] = []

    def fake_save_run(nebius_row, run, task, steps, *, claude_code_session=None, artifacts=None):
        runs.append(
            {
                "nebius_row": nebius_row,
                "run": run,
                "task": task,
                "steps": steps,
                "claude_code_session": claude_code_session,
                "artifacts": artifacts,
            }
        )
        return len(runs)

    monkeypatch.setattr(db, "save_run", fake_save_run)
    return runs


def upload(name: str, data: bytes) -> dict:
    response = client.post(
        "/api/runs/import/files", files=[("files", (name, data, "application/x-ndjson"))]
    )
    assert response.status_code == 200
    [result] = response.json()
    return result


def test_a_transcript_is_stored_as_a_claude_code_session(saved):
    result = upload("session.jsonl", with_session_id(TRANSCRIPT, "abc-123"))

    assert result == {"filename": "session.jsonl", "id": 1, "error": None, "retry": False}
    [stored] = saved
    expected = swe_chat.parse_transcript(TRANSCRIPT)
    assert stored["task"] == expected.task
    assert stored["steps"] == expected.steps
    assert stored["run"]["instance_id"] == "abc-123"
    assert stored["claude_code_session"] == "abc-123"
    # Never scored, so not counted as solved; no final patch or evaluation log.
    assert stored["run"]["target"] is False
    assert stored["nebius_row"] is None and stored["artifacts"] is None


def test_a_transcript_without_a_session_id_is_named_after_its_file(saved):
    upload("my-session.jsonl", TRANSCRIPT)

    [stored] = saved
    assert stored["run"]["instance_id"] == "my-session"
    assert stored["claude_code_session"] == "my-session"


def test_a_transcript_without_a_prompt_is_not_imported(saved):
    only_assistant = json.dumps(
        {"type": "assistant", "message": {"content": [{"type": "text", "text": "Hi"}]}}
    ).encode()

    result = upload("empty.jsonl", only_assistant)

    assert result["id"] is None
    assert result["error"] == "The session has no user prompt"
    assert saved == []


def test_a_run_file_is_still_read_as_a_nebius_run():
    assert not swe_chat.is_transcript(json.dumps(nebius_run("a")).encode())
    assert not swe_chat.is_transcript(json.dumps(nebius_run("a"), indent=2).encode())
    assert swe_chat.is_transcript(TRANSCRIPT)


def test_the_source_of_an_uploaded_session_is_claude_code():
    run = {"nebius_row": None, "swe_chat_session": None, "claude_code_session": "abc"}
    assert main.get_source(run) == "claude-code"
    main.add_source(run)
    assert run == {"source": "claude-code"}


def test_an_uploaded_session_has_no_artifacts_and_is_unscored():
    run = {"solved": False, "score": None}
    assert outcome.get_availability(run, "claude-code", "final_patch") == "missing"
    assert outcome.get_judgement(run, "claude-code") == {
        "solved": False,
        "score": None,
        "basis": "ai_score",
    }
