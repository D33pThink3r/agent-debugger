"""POST /api/runs/import/files with a Claude Code transcript (.jsonl): stored as a run of the
"claude-code" source, with the transcript's task and steps, and no hidden tests. Run files keep
being read as before, whatever their name."""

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

    def fake_save_run(
        nebius_row,
        run,
        task,
        steps,
        *,
        swe_chat_session=None,
        claude_code_transcript=False,
        score=None,
        artifacts=None,
    ):
        runs.append(
            {
                "nebius_row": nebius_row,
                "run": run,
                "task": task,
                "steps": steps,
                "claude_code_transcript": claude_code_transcript,
                "artifacts": artifacts,
            }
        )
        return len(runs)

    monkeypatch.setattr(db, "save_run", fake_save_run)
    return runs


def upload_all(*files: tuple[str, bytes]) -> list[dict]:
    response = client.post(
        "/api/runs/import/files",
        files=[("files", (name, data, "application/x-ndjson")) for name, data in files],
    )
    assert response.status_code == 200
    return response.json()


def upload(name: str, data: bytes) -> dict:
    [result] = upload_all((name, data))
    return result


def test_a_transcript_is_stored_as_a_claude_code_run(saved):
    result = upload("session.jsonl", with_session_id(TRANSCRIPT, "abc-123"))

    assert result == {"filename": "session.jsonl", "id": 1, "error": None, "retry": False}
    [stored] = saved
    expected = swe_chat.parse_transcript(TRANSCRIPT)
    assert stored["task"] == expected.task
    assert stored["steps"] == expected.steps
    assert stored["run"]["instance_id"] == "abc-123"
    assert stored["claude_code_transcript"] is True
    # Never scored, so not counted as solved; no final patch or evaluation log.
    assert stored["run"]["target"] is False
    assert stored["nebius_row"] is None and stored["artifacts"] is None


def test_a_transcript_without_a_session_id_is_named_after_its_file(saved):
    upload("my-session.jsonl", TRANSCRIPT)

    [stored] = saved
    assert stored["run"]["instance_id"] == "my-session"


def test_a_transcript_without_a_prompt_is_not_imported(saved):
    only_assistant = json.dumps(
        {"type": "assistant", "message": {"content": [{"type": "text", "text": "Hi"}]}}
    ).encode()

    result = upload("empty.jsonl", only_assistant)

    assert result["id"] is None
    assert result["error"] == main.TRANSCRIPT_NO_PROMPT_MESSAGE
    assert saved == []


def test_a_jsonl_file_without_messages_is_told_it_has_no_prompt(saved):
    # Only Claude Code's bookkeeping lines: read as a transcript because of its name, not as a
    # run file that "is not valid JSON".
    summary_only = json.dumps({"type": "summary", "summary": "Fix the tests"}).encode()

    assert upload("summary.jsonl", summary_only)["error"] == main.TRANSCRIPT_NO_PROMPT_MESSAGE
    assert upload("empty.jsonl", b"")["error"] == main.TRANSCRIPT_NO_PROMPT_MESSAGE
    assert saved == []


def test_a_bad_transcript_fails_only_its_own_file(saved):
    results = upload_all(
        ("one.jsonl", TRANSCRIPT),
        ("empty.jsonl", b""),
        ("run.json", json.dumps(nebius_run("run-a")).encode()),
        ("two.jsonl", TRANSCRIPT),
    )

    assert [(r["filename"], r["id"], r["error"]) for r in results] == [
        ("one.jsonl", 1, None),
        ("empty.jsonl", None, main.TRANSCRIPT_NO_PROMPT_MESSAGE),
        ("run.json", 2, None),
        ("two.jsonl", 3, None),
    ]
    assert [(s["run"]["instance_id"], s["claude_code_transcript"]) for s in saved] == [
        ("one", True),
        ("run-a", False),
        ("two", True),
    ]


def test_a_run_file_named_jsonl_is_still_a_run_file(saved):
    result = upload("run.jsonl", json.dumps(nebius_run("run-b")).encode())

    assert result["error"] is None
    [stored] = saved
    assert stored["run"]["instance_id"] == "run-b"
    assert stored["claude_code_transcript"] is False


def test_a_json_file_that_is_no_run_keeps_its_error(saved):
    assert upload("bad.json", b"{not json")["error"] == "The file is not valid JSON"
    assert upload("bad.json", b'{"instance_id": "x"}')["error"] == "The run is missing fields"
    assert saved == []


def test_a_run_file_is_still_read_as_a_nebius_run():
    run_file = json.dumps(nebius_run("a")).encode()
    assert not swe_chat.is_transcript(run_file, "a.json")
    assert not swe_chat.is_transcript(json.dumps(nebius_run("a"), indent=2).encode(), "a.json")
    assert swe_chat.is_transcript(TRANSCRIPT, "session.json")  # by its lines
    assert swe_chat.is_transcript(b"", "session.JSONL")  # by its name


def test_the_transcript_names_its_session():
    assert swe_chat.parse_transcript(with_session_id(TRANSCRIPT, "abc")).session_id == "abc"
    assert swe_chat.parse_transcript(TRANSCRIPT).session_id is None


def test_the_source_of_a_transcript_is_claude_code():
    run = {"nebius_row": None, "swe_chat_session": None, "claude_code_transcript": True}
    assert main.get_source(run) == "claude-code"
    main.add_source(run)
    assert run == {"source": "claude-code"}


def test_a_transcript_has_no_artifacts_and_no_judgement():
    run = {"solved": False, "score": None}
    assert outcome.get_availability(run, "claude-code", "final_patch") == "missing"
    assert outcome.get_judgement(run, "claude-code") == {
        "solved": False,
        "score": None,
        "basis": "none",
    }
