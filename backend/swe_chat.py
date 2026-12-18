"""The SWE-chat adapter: SALT-NLP/SWE-chat sessions on Hugging Face, turned into our runs and
steps. Only Claude Code sessions can be imported, from each session's transcript file.

A transcript is a JSONL file: one JSON object per line. The lines we read are "user" and
"assistant" lines, whose "message" holds the content blocks of the Anthropic API:
- a user line holds a prompt (a string, or "text" blocks) or "tool_result" blocks;
- an assistant line holds "text", "thinking" or "tool_use" blocks, often one per line.
Every other line (summaries, file history, progress, system) is skipped, and so are
sub-agent lines (isSidechain), lines Claude Code wrote itself (isMeta), and the summary of
the conversation so far that Claude Code writes as a user line when it compacts a session
that ran out of context (isCompactSummary). A slash command the person typed is a user line
of tags (<command-name>, <command-args>), read as the prompt "/name args"; the prompt it
expands to is an isMeta line.
"""

import json
import math
import re
from typing import NamedTuple
from urllib.parse import quote

import httpx

import hugging_face
from db import strip_nul
from parse import MESSAGE_KIND

DATASET = "SALT-NLP/SWE-chat"
FILES_URL = f"https://huggingface.co/datasets/{DATASET}/resolve/main/"
# The agent column of a Claude Code session, exactly as the dataset writes it.
CLAUDE_CODE = "Claude Code"
# A session whose score (session_success) is this or more counts as solved.
SOLVED_SCORE = 70
MAX_TRANSCRIPT_MB = 5
MAX_TRANSCRIPT_BYTES = MAX_TRANSCRIPT_MB * 1024 * 1024
# A later user prompt is stored as a message whose text starts with this.
USER_PREFIX = "User: "
# The tool whose calls are commands. Every other tool's calls are function calls.
SHELL_TOOL = "Bash"
# A line marked with any of these is skipped: a sub-agent's line, a line Claude Code wrote
# itself, and the summary that continues a compacted session ("This session is being
# continued from a previous conversation...").
SKIPPED_FLAGS = ("isSidechain", "isMeta", "isCompactSummary")
# The 502's message when the row names a transcript file that Hugging Face doesn't have.
TRANSCRIPT_NOT_FOUND_MESSAGE = "The session's transcript was not found on Hugging Face"


class NotImportableError(Exception):
    """The session can't be imported, whatever we try: why, for the person."""


class TranscriptNotFoundError(Exception):
    """Hugging Face has no file at the session's transcript_path (404)."""

    def __init__(self) -> None:
        super().__init__(TRANSCRIPT_NOT_FOUND_MESSAGE)


class Session(NamedTuple):
    """One row of the sessions table, as much as we use of it. Immutable, so no caller
    can change the copy main.get_swe_chat_page keeps."""

    row: int
    session_id: str
    repo: str | None
    created_at: str | None
    agent: str
    tool_call_count: int | None
    score: float | None
    transcript_path: str | None  # None if the row names no transcript

    @property
    def why_not_importable(self) -> str | None:
        """Why the session can't be imported, for the person, or None if it can."""
        if self.agent != CLAUDE_CODE:
            return f"Only {CLAUDE_CODE} sessions can be imported"
        if self.transcript_path is None:
            return "The session has no transcript"
        # The path is joined to FILES_URL, and the request carries the token: a ".."
        # segment or a leading "/" could point it at another file on Hugging Face.
        if self.transcript_path.startswith("/") or ".." in self.transcript_path.split("/"):
            return "The session's transcript path is not valid"
        return None

    @property
    def importable(self) -> bool:
        return self.why_not_importable is None

    @property
    def solved(self) -> bool:
        return is_solved(self.score)


def get_score(value: object) -> float | None:
    """The session's score from its session_success column: a number, or a string such as
    "72.0" or "80". None when it is missing or isn't a finite number."""
    if isinstance(value, bool):
        return None  # a bool is an int in Python, but not a score
    if isinstance(value, (int, float)):
        score = float(value)
    elif isinstance(value, str):
        try:
            score = float(value)
        except ValueError:
            return None
    else:
        return None
    return score if math.isfinite(score) else None


def is_solved(score: float | None) -> bool:
    """Whether a session with this score counts as solved: SOLVED_SCORE or more."""
    return score is not None and score >= SOLVED_SCORE


def optional_str(value: object) -> str | None:
    return value if isinstance(value, str) and value != "" else None


def read_session(row: int, values: object) -> Session:
    """Turn a sessions row into a Session. Raises hugging_face.UnexpectedAnswerError if the
    row isn't an object or has no session_id or agent. A row without a transcript_path is
    a session that can't be imported, not an error, so the rest of its page still lists.

    The session id is cleaned here, once (half UTF-16 pairs and NULs, as save_run would),
    so the run is stored and looked up under the same id."""
    if not isinstance(values, dict):
        raise hugging_face.UnexpectedAnswerError()
    session_id, agent = values.get("session_id"), values.get("agent")
    if not (isinstance(session_id, str) and isinstance(agent, str)):
        raise hugging_face.UnexpectedAnswerError()
    count = values.get("tool_call_count")
    return Session(
        row=row,
        session_id=strip_nul(clean(session_id)),
        repo=optional_str(values.get("repo_id")),
        created_at=optional_str(values.get("created_at")),
        agent=agent,
        tool_call_count=(
            int(count)
            if isinstance(count, (int, float)) and not isinstance(count, bool) and math.isfinite(count)
            else None
        ),
        score=get_score(values.get("session_success")),
        transcript_path=optional_str(values.get("transcript_path")),
    )


# The columns read_session needs whole. Hugging Face cuts very large cells short.
NEEDED_COLUMNS = {"session_id", "agent", "transcript_path"}


def fetch_sessions(offset: int, length: int) -> tuple[list[Session], int]:
    """Fetch up to `length` sessions in one request, from dataset row `offset` on, with the
    dataset's number of sessions. Past the last row, the list is empty.

    The dataset is gated, so the request carries HF_TOKEN. Raises like
    hugging_face.fetch_rows (UnexpectedAnswerError also for a row read_session can't read).
    """
    rows, total = hugging_face.fetch_rows(
        DATASET, "sessions", offset, length, whole_columns=NEEDED_COLUMNS, send_token=True
    )
    return [read_session(row, values) for row, values in rows], total


def fetch_transcript(session: Session) -> bytes:
    """Download the session's transcript, at most MAX_TRANSCRIPT_BYTES of it.

    The path comes from the row's transcript_path column, never built from the session id,
    and is quoted for the URL (its slashes kept). Raises NotImportableError if the session
    can't be imported (no transcript_path, or one that isn't valid), TranscriptNotFoundError
    if Hugging Face has no such file, else like hugging_face.download (FileTooLargeError for
    a larger transcript).
    """
    if session.why_not_importable is not None or session.transcript_path is None:
        raise NotImportableError(session.why_not_importable)
    url = FILES_URL + quote(session.transcript_path, safe="/")
    try:
        return hugging_face.download(url, MAX_TRANSCRIPT_BYTES)
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 404:
            raise TranscriptNotFoundError() from e
        raise


def clean(text: str) -> str:
    """Replace half UTF-16 pairs such as "\\ud800", which JSON can hold and PostgreSQL can't."""
    return text.encode("utf-8", "replace").decode("utf-8")


def get_blocks(message: dict) -> list[dict]:
    """A message's content as a list of blocks: a string is one text block."""
    content = message.get("content")
    if isinstance(content, str):
        return [{"type": "text", "text": content}]
    if isinstance(content, list):
        return [block for block in content if isinstance(block, dict)]
    return []


def is_prompt_text(text: str) -> bool:
    """Whether a user text block is something the person wrote. Claude Code also writes
    text into user lines: tags such as <ide_opened_file>, <command-name> or
    <system-reminder>, and "[Request interrupted by user]"."""
    text = text.strip()
    if text == "" or text.startswith("[Request interrupted by user"):
        return False
    return not (text.startswith("<") and text.endswith(">"))


def get_result_text(block: dict) -> str:
    """A tool result's text: a string, or its text blocks one after the other."""
    content = block.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for part in content:
            if not isinstance(part, dict):
                continue
            if part.get("type") == "text" and isinstance(part.get("text"), str):
                parts.append(part["text"])
            elif part.get("type") == "image":
                parts.append("[image]")
        return "\n".join(parts)
    return ""


def get_call_line(name: str, arguments: dict) -> str:
    """The first line of a function call's command: the tool and, in double quotes, its
    first argument that is a one-line string (usually the file, pattern or URL), such as
    `Read "/src/app.py"`. The run page shows the first line as the call, so the call reads
    at a glance; without such an argument, the line is the tool alone."""
    for value in arguments.values():
        if isinstance(value, str) and value.strip() != "" and "\n" not in value:
            # Escaped as the run page reads a double-quoted argument back.
            quoted = value.replace("\\", "\\\\").replace('"', '\\"')
            return f'{name} "{quoted}"'
    return name


def get_tool_step(name: str, arguments: dict) -> tuple[str, str]:
    """A tool call's step kind and command. A Bash call is a command: the command it ran.
    Any other call is a function call: get_call_line, then its arguments as JSON."""
    if name == SHELL_TOOL and isinstance(arguments.get("command"), str):
        return "command", arguments["command"]
    as_json = json.dumps(arguments, indent=2, ensure_ascii=False)
    return "function_call", f"{get_call_line(name, arguments)}\n{as_json}"


def get_step_text(reason: str, command: str) -> str:
    """A step's text: the agent's words before the call, then the command's first line in a
    code block, as a nebius step's text holds its command. The run page shows the text
    without its last code block as the step's reason.

    Only the first line, because a longer command can hold ``` itself (a Markdown file
    being written) and the run page would then cut the text at the wrong place. Without a
    code block if even the first line holds ```. The page then has no command block to
    take away: it drops the last code block the agent's own words hold, if they hold one,
    and shows the rest as the reason; if they hold none, it shows no reason."""
    first_line = command.strip().split("\n")[0]
    if "```" in first_line:
        return reason
    block = f"```\n{first_line}\n```"
    return f"{reason}\n\n{block}" if reason else block


# The tags of the user line Claude Code writes for a slash command, such as
# <command-name>/commit</command-name>, <command-message> and <command-args>.
COMMAND_TAG = re.compile(r"<(command-name|command-message|command-args)>(.*?)</\1>", re.DOTALL)
# The start of the user line Claude Code writes for a command it ran itself (/model, /clear).
LOCAL_COMMAND_OUTPUT = ("<local-command-stdout>", "<local-command-stderr>")


def get_command_prompt(text: str) -> str | None:
    """The slash command a user text block holds, as the person typed it: "/name args",
    such as "/gsd:discuss-phase 19". None if the block isn't only a command's tags."""
    tags = {m.group(1): m.group(2).strip() for m in COMMAND_TAG.finditer(text)}
    name = tags.get("command-name", "")
    if name == "" or COMMAND_TAG.sub("", text).strip() != "":
        return None
    if not name.startswith("/"):
        name = "/" + name
    return f"{name} {tags.get('command-args', '')}".strip()


def read_assistant_blocks(message: dict) -> list[tuple[str, ...]]:
    """An assistant message's text and tool calls, in order: ("text", text) or
    ("call", tool_use id, step kind, command). Thinking and unreadable blocks are left out.
    Raises RecursionError for a call's arguments nested too deep to write as JSON."""
    blocks: list[tuple[str, ...]] = []
    for block in get_blocks(message):
        if block.get("type") == "text" and isinstance(block.get("text"), str):
            if block["text"].strip():
                blocks.append(("text", clean(block["text"].strip())))
        elif block.get("type") == "tool_use":
            call_id, name = block.get("id"), block.get("name")
            if not (isinstance(name, str) and isinstance(call_id, str)):
                continue
            arguments = block.get("input")
            if not isinstance(arguments, dict):
                arguments = {}
            kind, command = get_tool_step(clean(name), arguments)
            blocks.append(("call", call_id, kind, clean(command)))
    return blocks


def read_lines(data: bytes) -> list[dict]:
    """The JSON objects of a JSONL file, one per line; a line that isn't one is skipped, as
    parse_transcript skips it."""
    lines = []
    for raw_line in data.split(b"\n"):
        try:
            line = json.loads(raw_line)
        except (ValueError, RecursionError):
            continue
        if isinstance(line, dict):
            lines.append(line)
    return lines


def is_transcript(data: bytes, filename: str | None) -> bool:
    """Whether an uploaded file is a Claude Code transcript: its name ends in .jsonl, or a
    line of it is a "user" or "assistant" line with a message (the lines parse_transcript
    reads). A nebius run file is one JSON object with a "trajectory", never such a line. By
    name too, so a .jsonl without such lines is told it has no prompt, not that it isn't
    JSON."""
    if filename is not None and filename.lower().endswith(".jsonl"):
        return True
    return any(
        line.get("type") in ("user", "assistant") and isinstance(line.get("message"), dict)
        for line in read_lines(data)
    )


class Transcript(NamedTuple):
    task: str
    model_name: str | None  # None if no assistant line names a model
    steps: list[dict]
    session_id: str | None = None  # the lines' "sessionId"; None if no line has one


def parse_transcript(data: bytes) -> Transcript:
    """Turn a Claude Code transcript into the run's task, model and steps.

    - The first prompt is the task; each later prompt is a message step "User: <prompt>".
    - A slash command is a prompt "/name args" (get_command_prompt) once the agent answers
      it. A command Claude Code runs itself (/model, /clear) never reaches the agent: its
      output line or the person's next prompt comes first, and the command leaves no trace.
    - The agent's text that no tool call follows is a message step. Text followed by a
      tool call is that call's reason (get_step_text).
    - Each tool call is a step (get_tool_step), in the order the agent made the calls. Its
      output and is_error come from the result with the same tool_use id, wherever that
      result is: parallel calls can return in any order.
    - Thinking is skipped, and so is a line nested too deep to read (RecursionError), as
      nebius.read_run_file does.

    Raises NotImportableError if the transcript has no prompt.
    """
    task: str | None = None
    model_name: str | None = None
    session_id: str | None = None
    steps: list[dict] = []
    calls: dict[str, dict] = {}  # each tool call's step, by tool_use id
    reason: list[str] = []  # the agent's text since its last step
    seen_lines: set[str] = set()
    # A slash command the agent hasn't answered yet: a prompt only once it does.
    pending_command: str | None = None

    def add_step(kind: str, text: str, command: str | None = None) -> dict:
        step = {
            "position": len(steps),
            "kind": kind,
            "text": text,
            "command": command,
            "output": None,
            "is_error": None,
        }
        steps.append(step)
        return step

    def flush_reason() -> None:
        """The agent's text that no tool call followed becomes a message."""
        if reason:
            add_step(MESSAGE_KIND, "\n\n".join(reason))
            reason.clear()

    def add_prompt(prompt: str) -> None:
        """The first prompt is the task; a later one is a message after the agent's text."""
        nonlocal task
        flush_reason()
        if task is None:
            task = prompt
        else:
            add_step(MESSAGE_KIND, USER_PREFIX + prompt)

    for raw_line in data.split(b"\n"):
        try:
            line = json.loads(raw_line)
        # ValueError: an empty or cut-off line. RecursionError: JSON nested too deep for
        # Python to read, such as thousands of "[".
        except (ValueError, RecursionError):
            continue
        if not isinstance(line, dict):
            continue
        if session_id is None and isinstance(line.get("sessionId"), str) and line["sessionId"]:
            session_id = strip_nul(clean(line["sessionId"]))
        if line.get("type") not in ("user", "assistant"):
            continue
        if any(line.get(flag) is True for flag in SKIPPED_FLAGS):
            continue
        message = line.get("message")
        if not isinstance(message, dict):
            continue
        # A resumed session can repeat lines.
        uuid = line.get("uuid")
        if isinstance(uuid, str):
            if uuid in seen_lines:
                continue
            seen_lines.add(uuid)

        if line["type"] == "assistant":
            try:
                blocks = read_assistant_blocks(message)
            # Arguments nested too deep to write as JSON: the line is skipped, as above.
            except RecursionError:
                continue
            if pending_command is not None:
                # The agent answers the command, so the command was the person's prompt.
                add_prompt(pending_command)
                pending_command = None
            model = message.get("model")
            # "<synthetic>" marks a message Claude Code wrote, such as an API error.
            if model_name is None and isinstance(model, str) and model and model != "<synthetic>":
                model_name = clean(model)
            # A resumed session can repeat a call, in a line under a new uuid. The text on
            # that line is repeated too, so it is dropped with the call: it would otherwise
            # be the next call's reason, or a message, a second time.
            repeated = any(block[0] == "call" and block[1] in calls for block in blocks)
            for block in blocks:
                if block[0] == "text":
                    if not repeated:
                        reason.append(block[1])
                    continue
                _, call_id, kind, command = block
                if call_id in calls:
                    continue
                step = add_step(kind, get_step_text("\n\n".join(reason), command), command)
                reason.clear()
                calls[call_id] = step
            continue

        # A user line: tool results, a prompt, or a slash command.
        prompt_parts = []
        for block in get_blocks(message):
            if block.get("type") == "tool_result":
                call_id = block.get("tool_use_id")
                step = calls.get(call_id) if isinstance(call_id, str) else None
                if step is not None:
                    step["output"] = clean(get_result_text(block))
                    step["is_error"] = block.get("is_error") is True
            elif block.get("type") == "text" and isinstance(block.get("text"), str):
                text = block["text"]
                command_prompt = get_command_prompt(text)
                if command_prompt is not None:
                    pending_command = clean(command_prompt)
                elif text.lstrip().startswith(LOCAL_COMMAND_OUTPUT):
                    pending_command = None  # Claude Code ran the command itself
                elif is_prompt_text(text):
                    prompt_parts.append(clean(text.strip()))
        if prompt_parts:
            # The person wrote a prompt before the agent answered: the command was local.
            pending_command = None
            add_prompt("\n\n".join(prompt_parts))

    flush_reason()
    if task is None:
        raise NotImportableError("The session has no user prompt")
    return Transcript(task, model_name, steps, session_id)
