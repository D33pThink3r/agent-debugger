"""What the outputs show of each file, and which files a shell command may change.

A backend copy of the rules in frontend/src/fileState.ts (#16), for the reverted edit
detector (#25, in flags.py): "File-state decisions (#16)" in docs/design-principles.md,
decisions 1 and 2. file_history gives that detector each applied edit with the lines it
replaced, and every moment a file may have changed without the outputs showing it.
Keep in sync with it: tests/test_file_views.py checks the same cases as
frontend/test/fileState.test.ts.

Pure functions on outputs and commands, so they can be tested without a database.
"""

import re
from typing import NamedTuple

from files import CREATE, Edit, parse_edit, shown_files, step_result

# The header SWE-agent prints above a file view (files.FILE_HEADER, with the total kept).
VIEW_HEADER = re.compile(r"^\[File: (.+) \((\d+) lines total\)\][ \t]*\r?$")
MORE_LINES = re.compile(r"^\(\d+ more lines (?:above|below)\)[ \t]*\r?$")
VIEW_LINE = re.compile(r"^(\d+):(.*)$", re.DOTALL)
# SWE-agent prints this before the old code when it rejects an edit.
ORIGINAL_CODE = "This is the original code before your edit"


class FileView(NamedTuple):
    path: str
    total: int  # how many lines the whole file has
    lines: dict[int, str]  # line number (from 1) mapped to its text, without a trailing \r


def parse_file_views(output: str | None) -> list[FileView]:
    """Every file view in an output, in order (parseFileViews in editDiff.ts)."""
    views: list[FileView] = []
    current: FileView | None = None
    for line in (output or "").split("\n"):
        header = VIEW_HEADER.match(line)
        if header:
            current = FileView(header[1], int(header[2]), {})
            views.append(current)
            continue
        if current is None or MORE_LINES.match(line):
            continue
        numbered = VIEW_LINE.match(line)
        if numbered:
            current.lines[int(numbered[1])] = numbered[2].removesuffix("\r")
        else:
            current = None  # any other line ends the view
    return views


def real_views(step: dict) -> list[FileView]:
    """The views that show a file as it really was. A rejected edit first prints the file as
    if the edit had been applied: only the original code after it is real."""
    output = step.get("output") or ""
    if step["kind"] == "edit" and step_result(step) == "error":
        original = output.find(ORIGINAL_CODE)
        return parse_file_views(output[original:])[:1] if original != -1 else []
    return parse_file_views(output)


# Shell commands that may change files without printing them (fileState.ts, decision 2).
SIMPLE_COMMANDS = re.compile(r";|&&|\|\||\||\n")
WRAPPERS = {"sudo", "xargs", "env", "time", "nohup"}
CHANGES_NAMED = {"mv", "cp", "rm", "touch", "truncate", "tee"}
# Formatters rewrite the files they name, or every file when given a folder or ".".
FORMATTERS = {"black", "isort", "autopep8", "yapf", "autoflake", "ruff", "dos2unix", "prettier"}
IN_PLACE = {"sed", "perl"}
KNOWN_PROGRAMS = CHANGES_NAMED | IN_PLACE | FORMATTERS | {"git", "patch"}
PYTHONS = {"python", "python3"}  # python -m black runs black
IN_PLACE_FLAG = re.compile(r"^-[a-zA-Z]*i|^--in-place")
GIT_CHANGES_ALL = {"reset", "apply", "am", "merge", "pull", "rebase", "cherry-pick", "revert"}
GIT_READS_STASH = {"list", "show"}
ASSIGNMENT = re.compile(r"^\w+=")
REDIRECT = re.compile(r"(?:\d|&)?>>?(?!&)\s*([^\s;&|<>()]+)")
GLOB = re.compile(r"[*?\[]")
HEREDOC = re.compile(r"<<-?\s*(['\"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)")

class AllFiles:
    """The marker for "every seen file may have changed"."""

    def __repr__(self) -> str:
        return "ALL_FILES"


ALL_FILES = AllFiles()


def clean_token(raw: str) -> str:
    """A token as a path: without quotes, brackets, "./", "../" and a pytest "::test" part."""
    token = re.sub(r"^[('\"]+|[)'\"]+$", "", raw)
    token = re.sub(r"^(?:\.\.?/)+", "", token)
    return token.split("::")[0]


def match_paths(raw: str, seen: list[str]) -> list[str]:
    """Every seen file a token names: the same path, or a path that ends with "/" and it."""
    token = clean_token(raw)
    if token == "" or token.startswith("-"):
        return []
    return [path for path in seen if path == token or path.endswith("/" + token)]


def simple_command_changes(text: str, seen: list[str]) -> set[str] | AllFiles:
    """The seen files one simple command (no ; && || |) may change, or ALL_FILES."""
    words = text.split()
    while words and ASSIGNMENT.match(words[0]):
        words = words[1:]
    via_xargs = False
    if words and clean_token(words[0]) in WRAPPERS:
        # A wrapper's options can take values (sudo -u bob), so the command it runs is the
        # first word the rules know.
        at = next((i for i, w in enumerate(words) if clean_token(w) in KNOWN_PROGRAMS), None)
        via_xargs = any(clean_token(w) == "xargs" for w in words[:at])
        words = [""] if at is None else words[at:]
    if not words:
        return set()
    program, args = clean_token(words[0]), words[1:]
    if program in PYTHONS and len(args) > 1 and args[0] == "-m":
        program, args = args[1], args[2:]
    named = [path for arg in args for path in match_paths(arg, seen)]
    sub = args[0] if args else ""
    following = args[1] if len(args) > 1 else ""
    git_checkout = program == "git" and sub in ("checkout", "restore")

    if program == "patch" or (program in FORMATTERS and not named):
        return ALL_FILES
    if program == "git":
        if sub in GIT_CHANGES_ALL:
            return ALL_FILES
        if sub == "stash" and following not in GIT_READS_STASH:
            return ALL_FILES
        if git_checkout and not named:
            return ALL_FILES

    changes = (
        program in CHANGES_NAMED
        or program in FORMATTERS
        or (program in IN_PLACE and any(IN_PLACE_FLAG.match(arg) for arg in args))
        or git_checkout
    )
    if changes and (via_xargs or any(GLOB.search(arg) for arg in args)):
        return ALL_FILES

    changed = set(named) if changes else set()
    for match in REDIRECT.finditer(text):
        changed.update(match_paths(match[1], seen))
    return changed


def command_changes(command: str, seen: list[str]) -> set[str] | AllFiles:
    """The seen files a shell command may change, or ALL_FILES. A heredoc's body is text,
    not commands; its first line's redirect still counts."""
    without_bodies = HEREDOC.sub(lambda m: m[0].split("\n", 1)[0], command)
    changed: set[str] = set()
    for text in SIMPLE_COMMANDS.split(without_bodies):
        found = simple_command_changes(text, seen)
        if isinstance(found, AllFiles):
            return ALL_FILES
        changed |= found
    return changed


class KnownLines(NamedTuple):
    """A file's lines as far as the outputs show them (KnownLines in fileState.ts)."""

    total: int
    lines: dict[int, str]
    replayed: bool  # an edit was replayed on them, so they weren't all printed


def replaced_lines(known: KnownLines | None, edit: Edit) -> list[str] | None:
    """The lines an edit replaces, or None if the known lines don't show all of them."""
    if known is None:
        return None
    picked = []
    for n in range(edit.start, min(edit.end, known.total) + 1):
        if n not in known.lines:
            return None
        picked.append(known.lines[n])
    return picked


class EditSpan(NamedTuple):
    """The lines an edit replaces, and how far it moves the lines below them."""

    start: int
    end: int
    shift: int


def edit_span(edit: Edit, total: int | None) -> EditSpan:
    """SWE-agent keeps a range inside the file: at most one line past its end."""
    start = edit.start if total is None else min(edit.start, total + 1)
    end = edit.end if total is None else min(edit.end, total)
    return EditSpan(start, end, len(edit.new_lines) - max(0, end - start + 1))


def replay(known: KnownLines, edit: Edit) -> KnownLines:
    """The known lines after an edit: the range replaced, the lines below renumbered."""
    span = edit_span(edit, known.total)
    lines = {
        n if n < span.start else n + span.shift: text
        for n, text in known.lines.items()
        if n < span.start or n > span.end
    }
    lines.update({span.start + k: text for k, text in enumerate(edit.new_lines)})
    return KnownLines(known.total + span.shift, lines, replayed=True)


class EditEvent(NamedTuple):
    """An applied edit, with the lines it replaced as far as the outputs show them."""

    position: int
    path: str
    edit: Edit
    span: EditSpan
    old_lines: list[str] | None  # None when the log doesn't show every replaced line


class Forgotten(NamedTuple):
    """Files that may have changed without the outputs showing how: a shell command, an
    edit with no recorded output, an edit that can't be read, or a file made anew."""

    paths: set[str] | AllFiles


def file_history(steps: list[dict]) -> list[EditEvent | Forgotten]:
    """Each applied edit and each forgotten file, in step order.

    The old lines come from the file's known lines just before the edit: printed views,
    joined while the file is unchanged and no edit was replayed on them (as fileState.ts
    does), applied edits without a view replayed, and a rejected edit's original code.
    Unlike the panel (#16 decision 1), a command that changes no file, such as
    `python reproduce.py`, doesn't stop two views from joining (#25 decision 2): agents
    almost always run one between an edit and its revert.
    """
    known: dict[str, KnownLines] = {}
    seen: list[str] = []
    open_file: str | None = None
    history: list[EditEvent | Forgotten] = []

    def record_view(view: FileView, changed: bool) -> None:
        before = known.get(view.path)
        joins = (
            before is not None
            and not changed
            and not before.replayed
            and before.total == view.total
        )
        lines = {**before.lines, **view.lines} if joins else dict(view.lines)
        known[view.path] = KnownLines(view.total, lines, replayed=False)
        if view.path not in seen:
            seen.append(view.path)

    def forget(paths: set[str] | AllFiles) -> None:
        for path in list(known) if isinstance(paths, AllFiles) else paths:
            known.pop(path, None)
        history.append(Forgotten(paths))

    for step in steps:
        views = real_views(step)
        shown = shown_files(step.get("output"))
        command = step.get("command") or ""
        if step["kind"] == "edit":
            path = shown[0] if shown else open_file
            edit = parse_edit(command)
            result = step_result(step)
            if path is not None and result == "success":
                if edit is None:
                    forget({path})  # changed in a way that can't be followed
                else:
                    before = known.get(path)
                    span = edit_span(edit, before.total if before else None)
                    old = replaced_lines(before, edit)
                    history.append(EditEvent(step["position"], path, edit, span, old))
                    if not views and before is not None:
                        known[path] = replay(before, edit)
                for view in views:
                    record_view(view, changed=view.path == path)
            elif path is not None and result == "unknown":
                forget({path})
            else:
                for view in views:
                    record_view(view, changed=False)
        else:
            created = step["kind"] == "function_call" and CREATE.match(command)
            if created and views:
                history.append(Forgotten({view.path for view in views}))
            for view in views:
                record_view(view, changed=bool(created))
            if step["kind"] == "command":
                changed = command_changes(command, seen)
                if changed:
                    forget(changed)
        if shown:
            open_file = shown[-1]
    return history
