"""A run's outcome (A1): how its source judged it, and the artifacts it left, the final patch
and the evaluation log, with whether each is available. Availability is derived from the
stored columns on every request, never stored, so its rules can change without importing
runs again. So are the hidden tests' results read from the evaluation log, and the final
patch's files and hunks (A2), and how they compare with the task's reference fix (A3), which
is fetched once per task and stored (reference.get_reference), and each hunk's matching edits
and each file's distance to the reference fix (A4), read from the run's steps, and the outcome
summary (A5) made of all of these and the run's failure flags."""

import logging
from typing import Literal

from evaluation import parse_evaluation
from matching import add_matching_edits, compare_with_reference
from patches import parse_patch
from reference import created_files, describe_reference
from summary import summarize

logger = logging.getLogger(__name__)

ArtifactName = Literal["final_patch", "eval_log"]
# The artifact of a run's task, not of the run: its reference fix (reference.get_reference).
REFERENCE_PATCH = "reference_patch"
Availability = Literal["not_fetched", "missing", "empty", "truncated", "present"]

# Each artifact's stored columns: its text, and whether Hugging Face cut it short.
ARTIFACT_COLUMNS: dict[ArtifactName, tuple[str, str]] = {
    "final_patch": ("generated_patch", "generated_patch_truncated"),
    "eval_log": ("eval_logs", "eval_logs_truncated"),
}
# The availabilities whose text GET /api/runs/{id}/artifacts/{name} serves.
READABLE: frozenset[Availability] = frozenset({"present", "truncated"})


# Sources whose runs are Claude Code transcripts (from SWE-chat or uploaded): they never have a
# final patch or an evaluation log, so no hidden tests either.
TRANSCRIPT_SOURCES = frozenset({"swe-chat", "claude-code"})


def get_availability(run: dict, source: str, name: ArtifactName) -> Availability:
    """Whether an artifact of a stored run (db.get_artifact_columns) can be read:

    - not_fetched: a dataset run imported before outcomes were stored; refresh it.
    - missing: fetched, but the run has none. Always for TRANSCRIPT_SOURCES.
    - empty: fetched, but only whitespace.
    - truncated: fetched, but Hugging Face cut it short: only its start is stored.
    - present: fetched whole.
    """
    if source in TRANSCRIPT_SOURCES:
        return "missing"
    if source == "nebius" and run["outcome_fetched_at"] is None:
        return "not_fetched"
    text_column, truncated_column = ARTIFACT_COLUMNS[name]
    text = run[text_column]
    if text is None:
        return "missing"
    if not text.strip():
        return "empty"
    if run[truncated_column]:
        return "truncated"
    return "present"


def get_judgement(run: dict, source: str) -> dict:
    """How the source judged the run. nebius and run files: by the hidden tests, with no
    score. SWE-chat: by its AI score (null if the session has none: "Unscored"). A Claude
    Code transcript: not judged at all (basis "none"), so not counted as solved."""
    if source == "claude-code":
        return {"solved": run["solved"], "score": None, "basis": "none"}
    if source == "swe-chat":
        return {"solved": run["solved"], "score": run["score"], "basis": "ai_score"}
    return {"solved": run["solved"], "score": None, "basis": "hidden_tests"}


def describe_outcome(
    run: dict,
    source: str,
    reference_task: dict | None,
    steps: list[dict],
    flags: list[dict] | None,
) -> dict:
    """The answer of GET /api/runs/{id}/outcome for a stored run (db.get_artifact_columns).
    reference_task is its task's reference fix (reference.get_reference), or None without
    one: a SWE-chat run or a Claude Code transcript, or Hugging Face failed. steps are the
    run's steps in order (db.get_steps), which the final patch's hunks are matched against.
    flags are the run's current failure flags with their verdicts, as GET
    /api/runs/{id}/flags lists them, which the summary cites, or None if they couldn't be
    read."""
    artifacts = {}
    statuses = {}
    for name, (text_column, _) in ARTIFACT_COLUMNS.items():
        status = statuses[name] = get_availability(run, source, name)
        text = run[text_column] if status != "missing" else None
        artifacts[name] = {
            "status": status,
            # Characters (Unicode code points), as the artifact endpoint counts its offset.
            "chars": len(text) if text is not None else None,
        }
    evaluation = describe_evaluation(run, statuses["eval_log"])
    patch = describe_patch(run, statuses["final_patch"])
    reference = describe_task_reference(run, reference_task, evaluation)
    if reference is not None:
        unmark_reference_files(patch, reference)
    describe_matching_edits(run, patch, steps)
    described = {
        "run_id": run["id"],
        "source": source,
        "judgement": get_judgement(run, source),
        "exit_status": run["exit_status"],
        "artifacts": artifacts,
        "evaluation": evaluation,
        "patch": patch,
        "reference": reference,
        "reference_comparison": describe_reference_comparison(run, patch, reference),
    }
    return {**described, "summary": describe_summary(run, described, steps, flags)}


def describe_summary(
    run: dict, described: dict, steps: list[dict], flags: list[dict] | None
) -> dict | None:
    """The outcome summary (summary.summarize) of the rest of the outcome. If making it
    fails, it is logged and left out (null), so the outcome is still shown."""
    try:
        return summarize(described, steps, flags)
    except Exception:
        logger.exception("Summarizing the outcome of run %s failed", run["id"])
        return None


def describe_task_reference(
    run: dict, reference_task: dict | None, evaluation: dict | None
) -> dict | None:
    """The task's reference fix as the outcome shows it (reference.describe_reference), or
    None without one. If reading it fails anyway, it is logged and left out, so the outcome
    is still shown."""
    if reference_task is None:
        return None
    try:
        return describe_reference(reference_task, evaluation)
    except Exception:
        logger.exception("Reading the reference fix of run %s failed", run["id"])
        return None


def unmark_reference_files(patch: dict | None, reference: dict) -> None:
    """A new file of the final patch that the reference fix creates too is project code, not
    a scratch file, whatever its name: unmark it in the outcome's patch (describe_patch)."""
    if patch is None or not patch["files"]:
        return
    created = created_files(reference)
    for file in patch["files"]:
        if file["scratch"] and file["path"] in created:
            file["scratch"] = False


def describe_matching_edits(run: dict, patch: dict | None, steps: list[dict]) -> None:
    """Add each hunk's matching edits and rejected attempts (matching.add_matching_edits)
    to the outcome's patch (describe_patch), once scratch files are known. If matching
    fails, it is logged and every hunk gets null for both, so the outcome is still shown."""
    if patch is None or not patch["files"]:
        return
    try:
        add_matching_edits(patch["files"], steps)
    except Exception:
        logger.exception("Matching the final patch of run %s to its edits failed", run["id"])
        for file in patch["files"]:
            for hunk in file["hunks"]:
                hunk["matching_edits"] = hunk["rejected_attempts"] = None


def describe_reference_comparison(
    run: dict, patch: dict | None, reference: dict | None
) -> dict | None:
    """Where the final patch's files are against the reference fix's
    (matching.compare_with_reference), or None if there is nothing to compare: no reference
    fix (none found, or none fetched), or a final patch or reference fix that is missing or
    can't be read. An empty final patch is compared: every reference file is then only in
    the reference. If comparing fails anyway, it is logged and left out."""
    if (
        patch is None
        or patch["files"] is None
        or reference is None
        or not reference["found"]
        or reference["files"] is None
    ):
        return None
    try:
        return compare_with_reference(patch["files"], reference["files"])
    except Exception:
        logger.exception("Comparing run %s with its reference fix failed", run["id"])
        return None


def describe_evaluation(run: dict, status: Availability) -> dict | None:
    """The hidden tests' results in the run's evaluation log (evaluation.parse_evaluation), or
    None if the log can't be read (not fetched, missing or empty). If reading the log fails
    anyway, it is logged and the evaluation is not parsed, so the outcome is still shown."""
    if status not in READABLE:
        return None
    try:
        return parse_evaluation(run["eval_logs"], truncated=status == "truncated")
    except Exception:
        logger.exception("Reading the evaluation log of run %s failed", run["id"])
        return {
            "parsed": False,
            "complete": False,
            "counts": None,
            "counts_from_summary": False,
            "summary_line": None,
            "tests": [],
            "test_files": [],
        }


def describe_patch(run: dict, status: Availability) -> dict | None:
    """The final patch's files ({"files": patches.parse_patch}), {"files": []} for an empty
    patch, {"files": None, "unparsed": True} for one unidiff can't read (shown as plain
    text), or None if the run has no final patch to read (not fetched or missing). If reading
    the patch fails anyway, it is logged and shown as plain text, so the outcome still is."""
    if status == "empty":
        return {"files": []}
    if status not in READABLE:
        return None
    try:
        files = parse_patch(run["generated_patch"])
    except Exception:
        logger.exception("Reading the final patch of run %s failed", run["id"])
        files = None
    if files is None:
        return {"files": None, "unparsed": True}
    return {"files": files}


def read_artifact(run: dict, source: str, name: str, offset: int, limit: int) -> dict | None:
    """A slice of an artifact's text, up to `limit` characters from `offset` on, or None if
    the run has no such artifact to read (not present or truncated). partial says the slice
    isn't the whole text; truncated_at_source that the stored text is itself only the start
    of the run's, because Hugging Face cut it short."""
    if name not in ARTIFACT_COLUMNS or get_availability(run, source, name) not in READABLE:
        return None
    text_column, truncated_column = ARTIFACT_COLUMNS[name]
    return slice_artifact(name, run[text_column], offset, limit, bool(run[truncated_column]))


def read_reference_patch(reference_task: dict | None, offset: int, limit: int) -> dict | None:
    """A slice of the task's reference fix (reference.get_reference), as read_artifact
    slices a run's artifacts, or None if there is none: no reference_task, not found, or
    empty. It is stored only when Hugging Face sent it whole."""
    if (
        reference_task is None
        or not reference_task["found"]
        or not (reference_task["reference_patch"] or "").strip()
    ):
        return None
    patch = reference_task["reference_patch"]
    return slice_artifact(REFERENCE_PATCH, patch, offset, limit, False)


def slice_artifact(name: str, text: str, offset: int, limit: int, truncated: bool) -> dict:
    """Up to `limit` characters of an artifact's text from `offset` on, in the artifact
    endpoint's shape. truncated says the text is itself only the start of the artifact."""
    part = text[offset : offset + limit]
    return {
        "name": name,
        "total_chars": len(text),
        "offset": offset,
        "text": part,
        "partial": len(part) != len(text),
        "truncated_at_source": truncated,
    }
