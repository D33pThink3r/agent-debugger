"""Failure flags (#22): detectors, and the findings they return.

A detector is a plain function: it gets a run's steps, in order, and returns its findings.
Steps carry their "position" (from 0), "result" (from result.get_result), and recorded
fields such as "kind" and "output". Detectors read nothing else, so they can be tested
without a database and run again on any stored run.
"""

import re
import shlex
from collections.abc import Callable
from typing import Literal, NamedTuple

import cascade
import file_views
from files import CREATE, FILE_HEADER, QUOTES
from result import SYNTAX_ERROR

# A user's verdict on a flag, as the flags table's CHECK allows it.
Verdict = Literal["confirmed", "rejected"]


class Finding(NamedTuple):
    detector: str  # the detector's fixed id, stored with the flag
    step_positions: list[int]  # the evidence: the steps' positions, in order
    summary: str  # what looks wrong


Detector = Callable[[list[dict]], list[Finding]]

# The least number of error steps in a row that error_streak flags. Two errors in a row are
# common while an agent explores; three in a row mean it keeps failing.
ERROR_STREAK_MIN = 3
ERROR_STREAK = "error_streak"


def describe_steps(positions: list[int]) -> str:
    """'Steps 12 to 14': the first and last of a run of consecutive steps, numbered as the
    app shows them (positions start at 0, people count from 1)."""
    first, last = positions[0] + 1, positions[-1] + 1
    return f"Steps {first} to {last}"


def detect_error_streaks(steps: list[dict]) -> list[Finding]:
    """Flag every run of ERROR_STREAK_MIN or more consecutive steps whose result is "error".
    Any other step, unknown included, ends a streak. A starter detector: the rule-based
    baseline that the error cascade detector (#26) can be measured against."""
    findings: list[Finding] = []
    streak: list[int] = []

    def close_streak() -> None:
        if len(streak) >= ERROR_STREAK_MIN:
            findings.append(
                Finding(
                    ERROR_STREAK,
                    list(streak),
                    f"{describe_steps(streak)} failed one after another "
                    f"({len(streak)} errors in a row)",
                )
            )
        streak.clear()

    for step in steps:
        if step["result"] == "error":
            streak.append(step["position"])
        else:
            close_streak()
    close_streak()
    return findings


REJECTED_EDITS = "rejected_edits"
REJECTED_EDITS_MIN = 3
ERRORS_HEADER = re.compile(r"^ERRORS:[ \t]*\r?$", re.MULTILINE)
FILE_UPDATED = re.compile(r"^File updated(?:\.|[ \t]*\r?$)", re.MULTILINE)


def first_edit_error(output: str) -> str:
    """The first diagnostic in the editor's errors section, shortened for a summary."""
    header = ERRORS_HEADER.search(output)
    if header is None:
        return ""
    line = output[header.end():].lstrip().partition("\n")[0].rstrip()
    # A file preview begins a separate section, even when no diagnostic was printed.
    if line.startswith(("This is how your edit", "This is the original code", "[File: ")):
        return ""
    # The editor lists its diagnostics with a dash ("- E999 SyntaxError: ..."): drop it.
    line = line.removeprefix("- ").strip()
    return line if len(line) <= 100 else line[:99] + "…"


def detect_rejected_edits(steps: list[dict]) -> list[Finding]:
    """Flag stretches of syntax-error rejections in the same open file."""
    findings: list[Finding] = []
    stretch: list[int] = []
    open_file = stretch_file = None
    first_rejection = ""

    def close_stretch() -> None:
        if len(stretch) >= REJECTED_EDITS_MIN:
            summary = (
                f"The editor rejected {len(stretch)} edit attempts in "
                f"{stretch_file or 'the open file'}, {describe_steps(stretch)}"
            )
            error = first_edit_error(first_rejection)
            if error:
                summary += ". First error: " + error
            findings.append(Finding(REJECTED_EDITS, list(stretch), summary))
        stretch.clear()

    for step in steps:
        output = step.get("output") or ""
        # An applied edit can show the rejection text in a numbered source line.
        rejected = (
            step.get("kind") == "edit"
            and SYNTAX_ERROR in output
            and not FILE_UPDATED.search(output)
        )
        if not rejected or open_file != stretch_file:
            close_stretch()
        if rejected:
            if not stretch:
                stretch_file = open_file
                first_rejection = output
            stretch.append(step["position"])

        # This output can identify the open file for the next step (files.FILE_HEADER).
        for header in FILE_HEADER.finditer(output):
            open_file = header[1]

    close_stretch()
    return findings


ERROR_CASCADE = "error_cascade"


def detect_error_cascades(steps: list[dict]) -> list[Finding]:
    """Flag a failure and the later failures that repeat it, matched by NLP (cascade.py)."""
    return [
        Finding(ERROR_CASCADE, found.step_positions, found.summary)
        for found in cascade.find_cascades(steps)
    ]


PATH_NOT_FOUND = "path_not_found"
# The most missing paths a run gets findings of their own for. Past it, one finding stands
# for all of them: a run that tries dozens of folders (nebius row 21555 tried 137) is one
# problem, and a flag per folder would bury the run's other flags.
PATH_NOT_FOUND_MAX = 3

# The lines in which a tool reports that a path doesn't exist, each naming the path (the
# group "path"). Collected from nebius runs; a search's "No matches found" is no such line.
# Each starts at the line's start (the Speed rule of the error cascade decisions).
MISSING_PATH_ERRORS = [
    # SWE-agent's open, find_file, search_dir and search_file: "File src/a.py not found",
    # "Directory src not found".
    re.compile(r"(?:File|Directory) (?P<path>.+) not found"),
    # open prints this first: "awk: cannot open src/a.py (No such file or directory)".
    re.compile(r"awk: cannot open (?P<path>.+) \(No such file or directory\)"),
    # Python asked to run a missing script, with the path it resolved:
    # "python: can't open file '/repo/a.py': [Errno 2] No such file or directory".
    re.compile(r"\S+: can't open file '(?P<path>.+)': \[Errno 2\] No such file or directory"),
]
# Shell tools end the line with it, after the path and a colon: "cat: a/b.txt: No such file
# or directory", "bash: line 1: cd: /repo/x: No such file or directory", "ls: cannot access
# 'x': No such file or directory". The path is what follows the last ": " before it, without
# the tool's verb ("head: cannot open 'x' for reading", "mkdir: cannot create directory 'x'").
NO_SUCH_FILE = ": No such file or directory"
SHELL_TOOL_VERB = re.compile(
    r"(?:cannot (?:access|stat|open|touch|remove|create directory)|can't read) "
)
FOR_READING = " for reading"
# shlex's tokens that join commands (&&, ;, |, a line break) or redirect a stream (>, 2>&1's
# >&). A line break outside quotes ends a command, as in the shell.
SHELL_PUNCTUATION = "();<>|&\n"
SHELL_OPERATOR = re.compile(r"[();|&\n]+")
REDIRECT = re.compile(r"[<>&]+")
# The redirect that starts a here-document: its next word is the line that ends it.
HEREDOC = re.compile(r"<<-?")
# Without shlex (an unclosed quote): the same operators, then words with their quotes.
FALLBACK_TOKENS = re.compile(r"&&|\|\||\n|[;|&]|[^\s;|&]+")
# Shell commands whose every path argument counts as made: touch's and mkdir's paths, and
# both of cp's and mv's (the copy, and the source too unless the step reported it missing).
MAKING_COMMANDS = {"touch", "mkdir", "cp", "mv"}
# Steps that list a folder's files: the folder is their path argument.
LISTING_COMMANDS = {"ls", "find", "tree", "find_file"}


def command_tokens(command: str) -> list[list[str]]:
    """A command's words, without quotes, in segments split at &&, ;, |, line breaks and the
    like, leaving out here-document bodies (the lines after `<< EOF` up to the line EOF):
    they are a file's text, not commands. Falls back to splitting at whitespace when shlex
    can't read the command."""
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=SHELL_PUNCTUATION)
        lexer.whitespace = " \t\r"
        lexer.whitespace_split = True
        tokens = list(lexer)
    except ValueError:
        tokens = [QUOTES.sub("", t) for t in FALLBACK_TOKENS.findall(command)]
    segments: list[list[str]] = [[]]
    heredoc_end = None  # the line that ends a here-document still to come
    in_heredoc = None  # the line that ends the here-document being skipped
    body_line: list[str] = []
    for i, token in enumerate(tokens):
        line_break = SHELL_OPERATOR.fullmatch(token) is not None and "\n" in token
        if in_heredoc is not None:
            if line_break:
                if body_line == [in_heredoc]:
                    in_heredoc = None
                body_line = []
            else:
                body_line.append(token)
            continue
        if SHELL_OPERATOR.fullmatch(token):
            segments.append([])
            if line_break and heredoc_end is not None:
                in_heredoc, heredoc_end = heredoc_end, None
            continue
        if i > 0 and HEREDOC.fullmatch(tokens[i - 1]):
            heredoc_end = token.lstrip("-")
        segments[-1].append(token)
    return [segment for segment in segments if segment]


def clean_path(token: str) -> str:
    return token.removeprefix("./").rstrip("/") or token


class Segment(NamedTuple):
    """One command of a step's command line, between &&, ;, | and the like."""

    word: str  # the command word: cat, cd, open
    arguments: list[str]  # the paths it names (path_arguments)
    written: list[str]  # the files its > or >> redirects write


def command_segments(step: dict) -> list[Segment]:
    """The commands of a step's command line. A path argument is every word that isn't the
    command word (unless it holds a "/"), an option, a number or a file being written by >.
    For a function call, only its first line (a SWE-chat call's arguments follow as JSON).
    An edit has none: it works on the open file."""
    command = step.get("command") or ""
    if step.get("kind") == "function_call":
        command = command.split("\n")[0]
    elif step.get("kind") != "command":
        return []
    segments = []
    for tokens in command_tokens(command):
        arguments: list[str] = []
        written: list[str] = []
        redirect = ""
        for i, token in enumerate(tokens):
            if REDIRECT.fullmatch(token):
                redirect = token
                continue
            writes, heredoc_end = ">" in redirect, HEREDOC.fullmatch(redirect) is not None
            redirect = ""
            if heredoc_end or not token or token.startswith("-") or token.isdigit():
                continue
            if writes:
                written.append(clean_path(token))
            elif i > 0 or "/" in token:
                arguments.append(clean_path(token))
        segments.append(Segment(tokens[0], arguments, written))
    return segments


def path_arguments(step: dict) -> list[str]:
    """The paths a step's command names explicitly, in order (command_segments)."""
    return [path for segment in command_segments(step) for path in segment.arguments]


def made_paths(step: dict, segments: list[Segment]) -> list[str]:
    """The paths a step makes: a create's file, the files its > redirects write, and the
    paths touch, mkdir, cp and mv name."""
    if step.get("kind") == "function_call":
        return segments[0].arguments if CREATE.match(step.get("command") or "") else []
    return [
        path
        for segment in segments
        for path in segment.written
        + (segment.arguments if segment.word in MAKING_COMMANDS else [])
    ]


def same_path(a: str, b: str) -> bool:
    """Whether two paths name the same file: they are equal, or one is absolute and ends
    with the other (/repo/a.py and a.py). A name in another folder (pkg/a.py) is another."""
    return (
        a == b
        or (a.startswith("/") and a.endswith("/" + b))
        or (b.startswith("/") and b.endswith("/" + a))
    )


def missing_path(line: str) -> str | None:
    """The path a tool reports missing in this output line, or None. A line longer than
    cascade.LINE_MAX is no tool's error line, and isn't read."""
    line = line.strip()
    if len(line) > cascade.LINE_MAX:
        return None
    for pattern in MISSING_PATH_ERRORS:
        match = pattern.fullmatch(line)
        if match:
            return clean_path(match["path"])
    if line.endswith(NO_SUCH_FILE):
        named = line.removesuffix(NO_SUCH_FILE).rpartition(": ")[2].removesuffix(FOR_READING)
        named = QUOTES.sub("", SHELL_TOOL_VERB.sub("", named, count=1))
        return clean_path(named) if named else None
    return None


def missing_path_lines(output: str) -> list[tuple[str, str]]:
    """Each line of an output in which a tool reports a missing path, with that path."""
    return [
        (line.strip(), path)
        for line in output.split("\n")
        if (path := missing_path(line)) is not None
    ]


def without_missing_path_lines(output: str) -> str:
    """The output without its missing-path error lines: a path a tool reported missing
    wasn't shown to exist."""
    return "\n".join(line for line in output.split("\n") if missing_path(line) is None)


def mentioned(path: str, texts: list[str]) -> bool:
    """Whether a text names the path, or a longer path ending with it (/repo/src/a.py names
    src/a.py), or a folder in it (src/a.py names src): the path stands on its own, not
    inside a longer name (mysrc, src.py, a.pyc)."""
    pattern = re.compile(r"(?<![\w.-])" + re.escape(path) + r"(?![\w-]|\.\w)")
    return any(pattern.search(text) for text in texts)


def listed(path: str, listings: list[tuple[list[str], str]]) -> bool:
    """Whether an earlier listing step (ls, find, tree, find_file) whose path argument is the
    path's folder printed the path's name as a whole word: `ls src` printing widget.py
    shows src/widget.py. Nothing broader: a listing of another folder, or of none, doesn't."""
    folder, _, name = path.rpartition("/")
    if not folder:
        return False
    return any(
        any(same_path(folder, argument) for argument in arguments) and mentioned(name, [output])
        for arguments, output in listings
    )


def describe_flag_steps(positions: list[int]) -> str:
    """The steps as the timeline names a flag's evidence (describeFlagSteps in
    frontend/src/flags.ts): "Steps 15 to 19" for three or more consecutive steps, else each
    step, past five "and N more" ("Steps 15, 16, 17, 18, 19 and 132 more"). Never a range
    for steps with gaps: it would claim the steps between belong to the finding."""
    numbers = [p + 1 for p in positions]
    if len(numbers) > 2 and numbers[-1] - numbers[0] == len(numbers) - 1:
        return describe_steps(positions)
    return ("Step " if len(numbers) == 1 else "Steps ") + cascade.describe_list(numbers)


def describe_paths(paths: list[str]) -> str:
    """'`a.txt`', '`a.txt` and `b.txt`' or '`a`, `b` and `c`'."""
    named = [f"`{path}`" for path in paths]
    return named[0] if len(named) == 1 else ", ".join(named[:-1]) + " and " + named[-1]


def detect_paths_not_found(steps: list[dict], task: str = "") -> list[Finding]:
    """Flag each path a step's command named, that the tool reported doesn't exist, and that
    the run had no sign of before: neither an earlier output (missing-path error lines
    aside) nor the task names it, no listing of its folder showed it (listed), and no
    earlier step made it (made_paths). One finding per path (same_path), with every step
    that tried it while that held, quoting the first step's last error line naming it
    (open's "File … not found", after its awk line). Paths tried in exactly the same steps
    share one finding, since a flag is one detector on one set of steps. Past
    PATH_NOT_FOUND_MAX paths, one finding for all of them, with every step that tried one."""
    path_tries: dict[str, list[tuple[int, str]]] = {}
    seen_text = [task]
    made: list[str] = []
    listings: list[tuple[list[str], str]] = []
    for step in steps:
        output = step.get("output") or ""
        errors = missing_path_lines(output)
        segments = command_segments(step)
        for path in dict.fromkeys(path_arguments(step)):
            line = next(
                (line for line, missing in reversed(errors) if same_path(path, missing)),
                None,
            )
            if line is None:
                continue
            if (
                any(same_path(path, m) for m in made)
                or mentioned(path, seen_text)
                or listed(path, listings)
            ):
                continue
            key = next((k for k in path_tries if same_path(k, path)), path)
            tries = path_tries.setdefault(key, [])
            if not tries or tries[-1][0] != step["position"]:
                tries.append((step["position"], line))
        # A path this step reported missing wasn't made by it (cp's missing source).
        made.extend(
            path
            for path in made_paths(step, segments)
            if not any(same_path(path, missing) for _, missing in errors)
        )
        shown = without_missing_path_lines(output)
        seen_text.append(shown)
        listings.extend(
            (segment.arguments, shown)
            for segment in segments
            if segment.word in LISTING_COMMANDS
        )

    if len(path_tries) > PATH_NOT_FOUND_MAX:
        positions = sorted({p for tries in path_tries.values() for p, _ in tries})
        first = ", ".join(f"`{path}`" for path in list(path_tries)[:PATH_NOT_FOUND_MAX])
        return [
            Finding(
                PATH_NOT_FOUND,
                positions,
                f"{describe_flag_steps(positions)} used {len(path_tries)} paths that no earlier "
                f"output showed, and the tool reported each missing (first: {first})",
            )
        ]
    # Paths tried in the same steps, in the order they were first tried.
    by_steps: dict[tuple[int, ...], list[str]] = {}
    for path, tries in path_tries.items():
        by_steps.setdefault(tuple(position for position, _ in tries), []).append(path)
    findings = []
    for positions, paths in by_steps.items():
        error = cascade.quote(path_tries[paths[0]][0][1])
        named = (
            f"the path {describe_paths(paths)}, which no earlier output showed, and the tool "
            "reported it doesn't exist"
            if len(paths) == 1
            else f"the paths {describe_paths(paths)}, which no earlier output showed, and the "
            "tool reported they don't exist"
        )
        findings.append(
            Finding(
                PATH_NOT_FOUND,
                list(positions),
                f"{describe_flag_steps(list(positions))} used {named}: {error}",
            )
        )
    return findings


REVERTED_EDIT = "reverted_edit"


def same_line(a: str, b: str) -> bool:
    """Trailing spaces don't count, indentation does: it changes Python code (#25 decision 3)."""
    return a.rstrip() == b.rstrip()


def same_text(a: list[str], b: list[str]) -> bool:
    return len(a) == len(b) and all(same_line(x, y) for x, y in zip(a, b))


class Change(NamedTuple):
    """What an applied edit changed: its old and new lines without the lines at the start
    and end that it only repeats, and the line where the change starts. SWE-agent adds a
    line by replacing one, so "x" -> "x", "y" is the change "" -> "y" one line further down
    (#25 decision 1)."""

    start: int
    old: list[str]
    new: list[str]


def change_of(start: int, old: list[str], new: list[str]) -> Change:
    shortest = min(len(old), len(new))
    head = 0
    while head < shortest and same_line(old[head], new[head]):
        head += 1
    tail = 0
    while tail < shortest - head and same_line(old[-1 - tail], new[-1 - tail]):
        tail += 1
    return Change(start + head, old[head : len(old) - tail], new[head : len(new) - tail])


class Placed(NamedTuple):
    """An applied edit whose new lines are still in the file, untouched, at `start`."""

    position: int
    change: Change
    start: int


def moved(placed: Placed, span: file_views.EditSpan) -> Placed | None:
    """Where an edit's new lines are after another edit replaced the span's lines, or None
    once that edit touched them: then they can't be put back as a whole. An edit that only
    removed lines left a point between two lines, which counts as touched when the other
    edit starts right at it."""
    size = len(placed.change.new)
    above = placed.start + size - 1 < span.start if size else placed.start < span.start
    if above:
        return placed
    if placed.start > span.end:
        return placed._replace(start=placed.start + span.shift)
    return None


def detect_reverted_edits(steps: list[dict]) -> list[Finding]:
    """Flag an applied edit B that puts back the lines an earlier applied edit A replaced, at
    the place those lines are now (#25 decision 1): each edit, trimmed of the lines it only
    repeats, keeps track of where its new lines moved. An edit that touches them, or a
    moment the file may have changed unseen (file_views.Forgotten), ends the pair. Both
    edits' old lines must be known from the outputs. A revert of a revert is a flag of its
    own."""
    placed: dict[str, list[Placed]] = {}  # per file, the edits that could still be put back
    findings: list[Finding] = []

    for event in file_views.file_history(steps):
        if isinstance(event, file_views.Forgotten):
            forgotten = event.paths
            for path in list(placed) if isinstance(forgotten, file_views.AllFiles) else forgotten:
                placed.pop(path, None)
            continue

        pending = placed.get(event.path, [])
        change = (
            None
            if event.old_lines is None
            else change_of(event.edit.start, event.old_lines, event.edit.new_lines)
        )
        if change is not None:
            earlier = next(
                (
                    p
                    for p in reversed(pending)
                    if p.start == change.start
                    and same_text(change.old, p.change.new)
                    and same_text(change.new, p.change.old)
                ),
                None,
            )
            if earlier is not None:
                findings.append(
                    Finding(
                        REVERTED_EDIT,
                        [earlier.position, event.position],
                        f"Step {event.position + 1} put back the lines "
                        f"Step {earlier.position + 1} replaced in {event.path}",
                    )
                )

        # Move the other edits' lines, and drop the ones this edit touched.
        kept = [p for p in (moved(p, event.span) for p in pending) if p is not None]
        if change is not None and (change.old or change.new):
            kept.append(Placed(event.position, change, change.start))
        placed[event.path] = kept
    return findings


DETECTORS: list[Detector] = [
    detect_error_streaks,
    detect_rejected_edits,
    detect_error_cascades,
    detect_paths_not_found,
    detect_reverted_edits,
]


def find_flags(steps: list[dict], task: str = "") -> list[Finding]:
    """Every detector's findings on these steps. The run's task goes only to the path not
    found detector, which mustn't flag a path the task names."""
    return [
        finding
        for detector in DETECTORS
        for finding in (
            detect_paths_not_found(steps, task)
            if detector is detect_paths_not_found
            else detector(steps)
        )
    ]


AI_PHASES = "ai_phases"


def concern_findings(found: list[dict] | None) -> list[Finding]:
    """A finding for each phase the AI model gave a concern, with the phase's steps as the
    evidence and the concern as the summary. The AI model's phases count as one more detector
    (GLOSSARY.md, "Detector"), so their flags sit next to the rule flags. found is the run's
    stored phases (db.get_phases), or None if none were found. A phase with no concern, or a
    blank one, gives no flag."""
    return [
        Finding(
            AI_PHASES,
            list(range(phase["first_step"] - 1, phase["last_step"])),
            phase["concern"].strip(),
        )
        for phase in found or []
        if isinstance(phase["concern"], str) and phase["concern"].strip()
    ]


def keep_current(stored: list[dict], findings: list[Finding]) -> list[dict]:
    """The stored flags that today's detectors still find. A flag a changed rule no longer
    finds stays in the database with its verdict, as labelled data for measuring the
    detectors, but isn't shown: it no longer matches what the run's steps say."""
    current = {(f.detector, tuple(f.step_positions)) for f in findings}
    return [f for f in stored if (f["detector"], tuple(f["step_positions"])) in current]
