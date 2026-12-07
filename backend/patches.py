"""The final patch, read as files and hunks (A2). Computed on every request from the stored
patch, never stored. Parsed with the unidiff package; a patch it can't read is shown as plain
text instead."""

import re
from pathlib import PurePosixPath

from unidiff import PatchSet, UnidiffParseError

# The name (without folders) of a file a run adds only for itself, such as reproduce.py.
SCRATCH_NAME = re.compile(r"^(?:reproduce|repro|debug|scratch|test_repro|issue)")


def parse_patch(text: str) -> list[dict] | None:
    """The files a unified diff changes, in its order, or None if unidiff can't read it. An
    empty patch (only whitespace) changes no file. Text with no file in it is not a patch.

    Each file: {"path", "new_file", "deleted_file", "scratch", "hunks": [{"index",
    "old_start", "old_lines", "new_start", "new_lines", "context", "added", "removed",
    "text"}]}. index counts the file's hunks from 0. context is the text after the hunk
    header's second "@@" (the function or class it is in), or None. added and removed count
    the hunk's added and removed lines, and text holds its lines as the diff has them
    (" ", "+" or "-" and the line), without the "@@" header.
    """
    if not text.strip():
        return []
    try:
        patch = PatchSet(text)
    except UnidiffParseError:
        return None
    if not patch:
        return None
    return [
        {
            "path": file.path,
            "new_file": file.is_added_file,
            "deleted_file": file.is_removed_file,
            "scratch": is_scratch(file.path, file.is_added_file),
            "hunks": [
                {
                    "index": index,
                    "old_start": hunk.source_start,
                    "old_lines": hunk.source_length,
                    "new_start": hunk.target_start,
                    "new_lines": hunk.target_length,
                    "context": hunk.section_header.strip() or None,
                    "added": hunk.added,
                    "removed": hunk.removed,
                    "text": "".join(str(line) for line in hunk),
                }
                for index, hunk in enumerate(file)
            ],
        }
        for file in patch
    ]


def is_scratch(path: str, new_file: bool) -> bool:
    """Whether a file of the final patch is a scratch file: a new file whose name starts like
    reproduce, repro, debug, scratch, test_repro or issue, or a new .py file at the
    repository's root. Files the run only changed never are."""
    if not new_file:
        return False
    file = PurePosixPath(path)
    at_root = len(file.parts) == 1
    return bool(SCRATCH_NAME.match(file.name)) or (at_root and file.suffix == ".py")
