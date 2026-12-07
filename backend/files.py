"""Which file each step works on, and SWE-agent's edit command (A4).

The file rules are a backend copy of getProvenance in frontend/src/provenance.ts (Graph
decision 3 in docs/design-principles.md). Keep in sync with it: the graph draws a step on
the file these rules find, and the outcome's matching edits look for edits on that file.
tests/test_files.py checks both against the same cases as frontend/src/provenance.test.ts.

Pure functions on a run's steps, so they can be tested without a database.
"""

import re
from typing import Literal, NamedTuple

from parse import MESSAGE_KIND
from result import get_result

# The header SWE-agent prints above a file view, after open, scroll, create and edit:
# "[File: /repo/src/widget.py (120 lines total)]". It names the file the step worked on.
FILE_HEADER = re.compile(r"^\[File: (.+) \(\d+ lines total\)\][ \t]*\r?$", re.MULTILINE)
# The first line of SWE-agent's edit command: the first and last line it replaces.
EDIT_RANGE = re.compile(r"edit (\d+):(\d+)\s*")
# The line that ends an edit's new lines.
END_OF_EDIT = "end_of_edit"
# A function call that makes a new file, so it changes that file.
CREATE = re.compile(r"create\s")
# A token that names a file: one quote at either end, and a leading "./", are not part of it.
QUOTES = re.compile(r"""^['"]|['"]\Z""")

# What a step does to its file: changes it (an applied edit, a created file), or uses it
# (opens, scrolls, runs or tries to edit it).
FileAccess = Literal["change", "use"]


class StepFile(NamedTuple):
    path: str  # as the step's output shows it, often absolute: /repo/src/widget.py
    access: FileAccess


def shown_files(output: str | None) -> list[str]:
    """The files named by the file view headers in a step's output, in order."""
    return [header[1] for header in FILE_HEADER.finditer(output or "")]


def named_file(command: str, seen_files: list[str]) -> str | None:
    """The file already seen that a command names by a path relative to the working
    directory, such as `python reproduce.py` or `pytest tests/test_x.py::test_y` (the file is
    the part before "::"): the first seen file whose path ends with "/" and that name. A
    token without a "." is a flag or a folder, not a file."""
    for raw in re.split(r"\s+", command):
        token = QUOTES.sub("", raw)
        token = token.removeprefix("./").split("::")[0]
        if "." not in token:
            continue
        match = next((path for path in seen_files if path.endswith("/" + token)), None)
        if match is not None:
            return match
    return None


def step_result(step: dict) -> str:
    """The step's result (result.get_result): the one it carries, as GET /api/runs/{id}
    answers it, or else computed from its output."""
    if step.get("result") is not None:
        return step["result"]
    return get_result(step["kind"], step.get("output"), step.get("is_error"))


def access_of(step: dict) -> FileAccess:
    """An edit changes its file unless the editor rejected it (its result is error), so an
    edit with an unknown result counts as a change; create changes it too. Everything else
    uses it."""
    if step["kind"] == "edit":
        return "use" if step_result(step) == "error" else "change"
    if step["kind"] == "function_call" and CREATE.match(step.get("command") or ""):
        return "change"
    return "use"


def step_files(steps: list[dict]) -> list[StepFile | None]:
    """The file each step works on, in step order, or None for a step that touches none:

    - the file in the step's first output header ([File: … (N lines total)]);
    - else, for an edit, the open file: the one named by the latest header before it;
    - else, for a command, a file already seen that it names (named_file).

    A message touches no file. Paths are as the outputs show them.
    """
    files: list[StepFile | None] = []
    seen_files: list[str] = []
    open_file: str | None = None
    for step in steps:
        if step["kind"] == MESSAGE_KIND:
            files.append(None)
            continue
        shown = shown_files(step.get("output"))
        shown_file = shown[0] if shown else None
        path = shown_file
        if path is None and step["kind"] == "edit":
            path = open_file
        if path is None and step["kind"] == "command":
            path = named_file(step.get("command") or "", seen_files)
        if shown_file is not None:
            open_file = shown_file
        if path is None:
            files.append(None)
            continue
        if path not in seen_files:
            seen_files.append(path)
        files.append(StepFile(path, access_of(step)))
    return files


def is_same_file(output_path: str, patch_path: str) -> bool:
    """Whether a path an output shows (/pygame-menu/pygame_menu/widget.py) is a patch's path,
    which is relative to the repository (pygame_menu/widget.py): it ends with "/" and the
    patch path, or is the patch path."""
    return output_path == patch_path or output_path.endswith("/" + patch_path)


class Edit(NamedTuple):
    start: int  # the first line to replace, counted from 1
    end: int  # the last line to replace
    new_lines: list[str]  # empty when the edit only deletes lines


def parse_edit(command: str | None) -> Edit | None:
    """The range and new lines of SWE-agent's `edit S:E` … `end_of_edit` command, or None
    if the command isn't one. Like parseEditCommand in frontend/src/editDiff.ts: the new
    lines are never trimmed, because indentation matters in Python, and without the
    end_of_edit line every line after the first is new."""
    if command is None:
        return None
    first, *rest = command.split("\n")
    match = EDIT_RANGE.fullmatch(first)
    if match is None:
        return None
    if END_OF_EDIT in rest:
        rest = rest[: len(rest) - 1 - rest[::-1].index(END_OF_EDIT)]
    return Edit(int(match[1]), int(match[2]), rest)


def is_applied(step: dict) -> bool:
    """Whether a step is an edit the editor applied: its output says "File updated" and
    not the syntax-error rejection (result.get_result's rules for an edit)."""
    return step["kind"] == "edit" and step_result(step) == "success"
