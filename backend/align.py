import re
import shlex
from collections.abc import Callable
from difflib import SequenceMatcher
from itertools import zip_longest
from typing import NamedTuple

from parse import MESSAGE_KIND

# A step label is shown next to its step and compared whole, so a very long one is cut.
MAX_STEP_LABEL_LENGTH = 80
# A line number or a line range, such as "300" in "goto 300" or "1:4" in "edit 1:4".
LINE_NUMBERS = re.compile(r"\d+(?::\d+)?")
# The quotes cut off the ends of words when shlex can't split a line (split_words).
QUOTES = "\"'"


def split_words(line: str) -> list[str]:
    """Split a command line like a shell, without quotes. An unclosed quote, which shlex
    can't split, falls back to splitting at spaces."""
    try:
        return shlex.split(line)
    except ValueError:
        return [word.strip(QUOTES) for word in line.split()]


def get_step_label(command: str | None) -> str:
    """Return the step label of a step with this command: the command word and its first
    argument that is neither an option ("-n") nor a line number or range, so that steps
    of two runs that did the same thing get the same label. Other arguments are dropped."""
    if command is None:
        return MESSAGE_KIND
    first_line = command.strip().split("\n")[0]
    words = split_words(first_line)
    arguments = [
        word
        for word in words[1:]
        if not word.startswith("-") and not LINE_NUMBERS.fullmatch(word)
    ]
    label = " ".join(words[:1] + arguments[:1])
    return label[:MAX_STEP_LABEL_LENGTH]


class LabelledStep(NamedTuple):
    position: int
    label: str


def label_steps(steps: list[dict]) -> list[LabelledStep]:
    """A run's steps (as db.get_run returns them) with their positions and step labels."""
    return [LabelledStep(s["position"], get_step_label(s["command"])) for s in steps]


def make_pair(a: LabelledStep | None, b: LabelledStep | None, match: str) -> dict:
    """One row of the comparison: a step of run a and one of run b, or only one of them."""
    return {
        "a": a.position if a else None,
        "b": b.position if b else None,
        "label_a": a.label if a else None,
        "label_b": b.label if b else None,
        "match": match,
    }


def find_first_divergence(pairs: list[dict]) -> int | None:
    """The index of the first pair whose match isn't "same", or None if there is none: the
    first divergence of a step comparison or of a phase comparison."""
    return next((i for i, p in enumerate(pairs) if p["match"] != "same"), None)


def compare_steps(steps_a: list[dict], steps_b: list[dict]) -> dict:
    """Align the steps of two runs by their step labels (see GET /api/runs/compare).

    Returns the pairs in order and the first divergence: the index of the first pair whose
    match isn't "same", or None if the runs' step labels are all the same.
    """
    a, b = label_steps(steps_a), label_steps(steps_b)
    # The steps both runs share at the start pair up as "same" first. difflib pairs the
    # longest shared stretch first, and when a run repeats a step label it can pick a later
    # step, so the runs would seem to differ from step 0 although they start the same.
    shared = 0
    while shared < min(len(a), len(b)) and a[shared].label == b[shared].label:
        shared += 1
    pairs = [
        make_pair(step_a, step_b, "same") for step_a, step_b in zip(a[:shared], b[:shared])
    ]
    a, b = a[shared:], b[shared:]
    # autojunk=False: by default, in a run of 200 or more steps, difflib ignores a label
    # that fills more than 1% of it, such as "edit", and those steps would never match.
    matcher = SequenceMatcher(
        None, [s.label for s in a], [s.label for s in b], autojunk=False
    )
    # Each opcode covers a[i1:i2] and b[j1:j2]: equal parts pair up as "same". A replaced
    # part pairs its steps up as "different" while both sides have one, and the rest of
    # the longer side is "only_a" or "only_b"; a deleted or inserted part is all the rest.
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        for step_a, step_b in zip_longest(a[i1:i2], b[j1:j2]):
            if tag == "equal":
                match = "same"
            elif step_a and step_b:
                match = "different"
            else:
                match = "only_a" if step_a else "only_b"
            pairs.append(make_pair(step_a, step_b, match))

    return {"pairs": pairs, "first_divergence": find_first_divergence(pairs)}


def path_parts(path: str) -> list[str]:
    """A file path's parts, without "." parts, empty parts and a leading "/" or "./", so the
    model's ways of writing one file ("./src/a.py", "src//a.py") give the same parts."""
    return [part for part in path.strip().split("/") if part not in ("", ".")]


def same_file(a: str, b: str) -> bool:
    """Whether two paths a phase names are the same file: the same parts, or the shorter path's
    parts end the longer one's, whole parts only. The model may write a path from the repo root
    in one run ("astropy/io/fits.py") and from the container's ("/testbed/astropy/io/fits.py")
    in the other. "fits.py" is the same file as "astropy/io/fits.py", but "s.py" isn't."""
    parts_a, parts_b = path_parts(a), path_parts(b)
    shorter, longer = sorted((parts_a, parts_b), key=len)
    return bool(shorter) and longer[len(longer) - len(shorter) :] == shorter


def phases_match(a: dict, b: dict) -> bool:
    """Whether two phases (phases.check_phases) do the same work, so that they pair up in the
    phase comparison (#63): the same kind, and at least one file both work on (same_file).
    When either phase names no files, its kind alone decides."""
    if a["kind"] != b["kind"]:
        return False
    if not a["files"] or not b["files"]:
        return True
    return any(same_file(x, y) for x in a["files"] for y in b["files"])


def longest_matching(
    a: list[dict], b: list[dict], matches: Callable[[dict, dict], bool]
) -> list[tuple[int, int]]:
    """The index pairs (i, j) of the most items of a and b that match, in order in both lists
    (a longest common subsequence). Where several choices give as many, the earliest items
    pair up. difflib's SequenceMatcher can't do this: it pairs only equal items, and matches
    isn't an equality (phase x can match y, and y match z, while x doesn't match z)."""
    # most[i][j]: the most pairs that a[i:] and b[j:] can make.
    most = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in reversed(range(len(a))):
        for j in reversed(range(len(b))):
            if matches(a[i], b[j]):
                most[i][j] = most[i + 1][j + 1] + 1
            else:
                most[i][j] = max(most[i + 1][j], most[i][j + 1])
    pairs = []
    i = j = 0
    while i < len(a) and j < len(b):
        if matches(a[i], b[j]) and most[i][j] == most[i + 1][j + 1] + 1:
            pairs.append((i, j))
            i, j = i + 1, j + 1
        elif most[i + 1][j] >= most[i][j + 1]:
            i += 1
        else:
            j += 1
    return pairs


def compare_phases(phases_a: list[dict], phases_b: list[dict]) -> dict:
    """Align the phases of two runs (see GET /api/runs/compare/phases), as compare_steps does
    their steps: phases that match (phases_match) pair up as "same". Between two such pairs,
    the phases left over pair up as "different" while both runs have one, and the rest of the
    longer side is "only_a" or "only_b".

    Returns the pairs in order, each with "a" and "b", the phase's index in its run's phases
    (from 0) or None, and "match"; and the first divergence: the index of the first pair whose
    match isn't "same", or None if every phase pairs up."""
    matched = longest_matching(phases_a, phases_b, phases_match)
    pairs = []
    i = j = 0
    # A last (len, len) pair flushes the phases after the final match.
    for next_i, next_j in [*matched, (len(phases_a), len(phases_b))]:
        for a, b in zip_longest(range(i, next_i), range(j, next_j)):
            if a is not None and b is not None:
                match = "different"
            else:
                match = "only_a" if a is not None else "only_b"
            pairs.append({"a": a, "b": b, "match": match})
        if next_i < len(phases_a):
            pairs.append({"a": next_i, "b": next_j, "match": "same"})
        i, j = next_i + 1, next_j + 1

    return {"pairs": pairs, "first_divergence": find_first_divergence(pairs)}
