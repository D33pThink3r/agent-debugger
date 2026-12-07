"""Matching edits, and how far the final patch is from the reference fix (A4).

A matching edit is an applied edit whose new lines match a hunk of the final patch: a lead
to the step that wrote what was submitted, not proof. Both are computed on every request
from the run's stored steps and patches, never stored, so their rules can change without
importing runs again.
"""

import re
from collections import Counter
from typing import Literal

from files import is_applied, is_same_file, parse_edit, step_files, step_result

Match = Literal["exact", "partial", "other_applied"]
# The order matching edits are listed in: exact first, then partial, then other applied
# edits to the file; within each, the latest step first.
MATCH_ORDER: dict[Match, int] = {"exact": 0, "partial": 1, "other_applied": 2}

# A line of only brackets or punctuation, such as ")" or "},": too common to match on.
PUNCTUATION_ONLY = re.compile(r"[^\w\s]+")

ONLY_REMOVES = "This hunk only removes lines; matched by file only"
NOTHING_TO_MATCH = "This hunk adds only blank lines or punctuation; matched by file only"
UNREADABLE_EDIT = "This edit's command couldn't be read; matched by file only"


def added_lines(hunk: dict) -> list[str]:
    """The lines a hunk adds (patches.parse_patch's "text", without the "+"), stripped of
    surrounding whitespace, leaving out blank lines and lines of only brackets or
    punctuation: the lines a matching edit must have written."""
    lines = []
    for line in hunk["text"].split("\n"):
        if not line.startswith("+"):
            continue
        text = line[1:].strip()
        if text and not PUNCTUATION_ONLY.fullmatch(text):
            lines.append(text)
    return lines


def is_in_order(wanted: list[str], lines: list[str]) -> bool:
    """Whether all the wanted lines appear among the lines, in this order (not necessarily
    one after another)."""
    remaining = iter(lines)
    return all(line in remaining for line in wanted)


def count_found(wanted: list[str], lines: list[str]) -> int:
    """How many of the wanted lines appear among the lines, in any order. A line wanted
    twice must appear twice."""
    available = Counter(lines)
    found = 0
    for line in wanted:
        if available[line]:
            available[line] -= 1
            found += 1
    return found


def describe_found(found: int, total: int) -> str:
    """'2 of 3 added lines appear', '1 of 2 added lines appears'."""
    return f"{found} of {total} added lines {'appears' if found == 1 else 'appear'}"


def match_edit(wanted: list[str], new_lines: list[str]) -> tuple[Match, str]:
    """How an applied edit's new lines match a hunk's added lines (added_lines, at least
    one), compared without surrounding whitespace: exact when all appear in the edit, in
    order; partial when at least half appear; other_applied otherwise. With the reason in
    words."""
    lines = [line.strip() for line in new_lines]
    total = len(wanted)
    if is_in_order(wanted, lines):
        if total == 1:
            return "exact", "The hunk's 1 added line appears in this edit"
        return "exact", f"All {total} added lines of the hunk appear in this edit, in order"
    found = count_found(wanted, lines)
    if 2 * found >= total:
        return "partial", f"{describe_found(found, total)} in this edit"
    if found == 0:
        return "other_applied", (
            f"This edit changed the same file, but none of the hunk's {total} added "
            f"{'line appears' if total == 1 else 'lines appear'} in it"
        )
    return "other_applied", (
        f"This edit changed the same file, but only {describe_found(found, total)} in it"
    )


def patch_file_of(path: str, patch_paths: list[str]) -> str | None:
    """The patch file an output's path is (files.is_same_file), or None. If several match,
    such as util.py and src/util.py for /repo/src/util.py, the longest path, which says the
    most about where the file is."""
    matches = [patch_path for patch_path in patch_paths if is_same_file(path, patch_path)]
    return max(matches, key=len, default=None)


def edits_by_file(steps: list[dict], patch_paths: list[str]) -> dict[str, list[dict]]:
    """The edit steps on each patch file, in step order. Which file an edit works on comes
    from files.step_files: its output's header, or the open file."""
    edits: dict[str, list[dict]] = {path: [] for path in patch_paths}
    for step, file in zip(steps, step_files(steps), strict=True):
        if step["kind"] != "edit" or file is None:
            continue
        patch_path = patch_file_of(file.path, patch_paths)
        if patch_path is not None:
            edits[patch_path].append(step)
    return edits


def find_matching_edits(hunk: dict, edits: list[dict]) -> list[dict]:
    """The applied edits on a hunk's file (edits_by_file), each {"position", "match",
    "reason"}, exact first, then partial, then other applied edits, and within each the
    latest step first. A hunk that adds no line to match (only removes lines, or adds only
    blank lines or punctuation) is matched by file only: every applied edit is
    other_applied. An empty list if the run has no applied edit on the file."""
    wanted = added_lines(hunk)
    candidates = []
    for step in edits:
        if not is_applied(step):
            continue
        if not wanted:
            match: Match = "other_applied"
            reason = ONLY_REMOVES if hunk["added"] == 0 else NOTHING_TO_MATCH
        elif (edit := parse_edit(step.get("command"))) is None:
            match, reason = "other_applied", UNREADABLE_EDIT
        else:
            match, reason = match_edit(wanted, edit.new_lines)
        candidates.append({"position": step["position"], "match": match, "reason": reason})
    candidates.sort(key=lambda c: (MATCH_ORDER[c["match"]], -c["position"]))
    return candidates


def find_rejected_attempts(edits: list[dict]) -> list[dict]:
    """The edits on a file that weren't applied, in step order, each {"position",
    "result"}: "rejected" if the editor refused it (its result is error), or
    "outcome_unknown" if its output doesn't say (none was recorded, say)."""
    return [
        {
            "position": step["position"],
            "result": "rejected" if step_result(step) == "error" else "outcome_unknown",
        }
        for step in edits
        if not is_applied(step)
    ]


def add_matching_edits(files: list[dict], steps: list[dict]) -> None:
    """Add "matching_edits" (find_matching_edits) and "rejected_attempts"
    (find_rejected_attempts) to each hunk of the final patch's files (patches.parse_patch,
    with scratch files marked). A scratch file's hunks get null for both: the run added it
    only for itself, so no edit is looked for."""
    paths = [file["path"] for file in files if not file["scratch"]]
    edits = edits_by_file(steps, paths)
    for file in files:
        for hunk in file["hunks"]:
            if file["scratch"]:
                hunk["matching_edits"] = hunk["rejected_attempts"] = None
                continue
            hunk["matching_edits"] = find_matching_edits(hunk, edits[file["path"]])
            hunk["rejected_attempts"] = find_rejected_attempts(edits[file["path"]])


def old_range(hunk: dict) -> tuple[int, int]:
    """The first and last old line a hunk covers. A hunk that removes no old line, such as
    one that only inserts lines, covers the line it starts at (0 for a new file)."""
    # The range comes from the hunk's header, so it includes the hunk's context lines
    # (usually 3 above and 3 below the change): "same region" (overlaps) means the changes
    # are within a few lines of each other, not that they touch the same lines.
    return hunk["old_start"], hunk["old_start"] + max(hunk["old_lines"], 1) - 1


def gap(a: dict, b: dict) -> int:
    """How many lines apart two hunks' old lines are: 0 when they overlap."""
    (a_first, a_last), (b_first, b_last) = old_range(a), old_range(b)
    return max(0, max(a_first, b_first) - min(a_last, b_last))


def overlaps(a: dict, b: dict) -> bool:
    # Measured on old_range, context lines included (see there).
    (a_first, a_last), (b_first, b_last) = old_range(a), old_range(b)
    return max(a_first, b_first) <= min(a_last, b_last)


def compare_with_reference(final_files: list[dict], reference_files: list[dict]) -> dict:
    """How the final patch's files (with scratch files marked) are placed against the
    reference fix's (with ignored files marked): {"files": [{"path", "in_final_patch",
    "in_reference", "overlaps", "distance_lines"}]}, one per non-scratch file in either
    patch, final-patch files first, each in its patch's order. A file the reference fix
    changes but ignores (a version bump, say) is left out, also when the final patch
    changes it.

    overlaps: some final-patch hunk's old lines intersect some reference hunk's in the file.
    distance_lines: the difference between the closest line numbers of a final-patch hunk
    and a reference hunk in the file (0 when they overlap), or null when only one patch
    changes the file.
    """
    ignored = {file["path"] for file in reference_files if file["ignored"]}
    final = {
        file["path"]: file
        for file in final_files
        if not file["scratch"] and file["path"] not in ignored
    }
    reference = {file["path"]: file for file in reference_files if not file["ignored"]}
    entries = []
    for path in [*final, *(path for path in reference if path not in final)]:
        in_final, in_reference = path in final, path in reference
        pairs = (
            [(a, b) for a in final[path]["hunks"] for b in reference[path]["hunks"]]
            if in_final and in_reference
            else []
        )
        entries.append(
            {
                "path": path,
                "in_final_patch": in_final,
                "in_reference": in_reference,
                "overlaps": any(overlaps(a, b) for a, b in pairs),
                "distance_lines": min((gap(a, b) for a, b in pairs), default=None),
            }
        )
    return {"files": entries}
