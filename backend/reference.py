"""A task's reference fix (A3): its correct patch, and the hidden tests that patch makes pass
(target tests) or must keep passing (kept tests), from the nebius/SWE-bench-extra dataset.

Fetched from Hugging Face the first time a run of the task asks for it, and stored in the
tasks table: also when the dataset has no row for the task, so it isn't asked again, but
only if Hugging Face searched the whole dataset (its answer isn't partial). If Hugging Face
fails, or its answer is partial and has no row, nothing is stored, and a later request
tries again. What the run's outcome shows of it (describe_reference) is computed on every
request, never stored.
"""

import json
import logging
from pathlib import PurePosixPath

import httpx

import db
import hugging_face
from patches import parse_patch

logger = logging.getLogger(__name__)

DATASET = "nebius/SWE-bench-extra"
# The sources whose tasks are SWE-bench tasks, with a reference fix to look for. A SWE-chat
# session's task is a person's prompt: it has none.
REFERENCE_SOURCES = frozenset({"nebius", "file"})
# The columns read whole. A cut patch or target test list can't be trusted, so the task is
# then not stored. Cut short, PASS_TO_PASS is stored as null (the kept tests are unknown),
# and so is test_patch, which is only kept, not read.
WHOLE_COLUMNS = frozenset({"patch", "FAIL_TO_PASS"})

# A reference file whose name (case ignored) is one of these, or starts with one of the
# prefixes and has no extension or a documentation one, or that is text or docs, is not
# code a fix depends on: the reference fix of ppizarror__pygame-menu-357 also bumps
# pygame_menu/version.py, which no run is expected to. A code file such as history.py is.
IGNORED_NAMES = frozenset({"version.py", "_version.py", "__version__.py", "setup.cfg"})
IGNORED_PREFIXES = ("changelog", "history", "news", "authors")
IGNORED_SUFFIXES = frozenset({".md", ".rst", ".txt"})
# The extensions a changelog, history, news or authors file can have: none, or a document's.
DOCUMENT_SUFFIXES = frozenset({"", ".md", ".rst", ".txt", ".adoc"})
DOCS_FOLDER = "docs"

# The statuses of an evaluation's tests (evaluation.parse_evaluation) that count as passed or
# failed. Others (SKIPPED, XPASS) report no pass or fail. Unlike SWE-bench, which counts a
# test missing from the log as failed, a missing test is not reported: we name missing data
# instead of guessing.
PASSED_STATUSES = frozenset({"PASSED", "XFAIL"})
FAILED_STATUSES = frozenset({"FAILED", "ERROR"})


def get_reference(instance_id: str) -> dict | None:
    """A task's reference fix, as the tasks table stores it: {"instance_id", "found",
    "reference_patch", "test_patch", "fail_to_pass", "pass_to_pass"}. Read from the table;
    the first time, fetched from nebius/SWE-bench-extra and stored, with found false (and
    the rest null) if the dataset has no row for the task. pass_to_pass is null if Hugging
    Face cut it short.

    None if it isn't stored and Hugging Face fails (can't be reached, answers with an error,
    or sends something we can't read), or its answer is partial and has no row: nothing is
    stored then, so a later request tries again. Raises the database's errors.
    """
    task = db.get_task(instance_id)
    if task is not None:
        return task
    try:
        task = fetch_task(instance_id)
    except (
        httpx.HTTPError,
        hugging_face.HuggingFaceAccessError,
        hugging_face.UnexpectedAnswerError,
    ) as e:
        logger.warning("Fetching the reference fix of %s failed: %r", instance_id, e)
        return None
    if task is None:
        logger.warning(
            "Hugging Face's answer for the reference fix of %s was partial and had no row",
            instance_id,
        )
        return None
    db.save_task(task)
    return task


def fetch_task(instance_id: str) -> dict | None:
    """Fetch a task's reference fix from nebius/SWE-bench-extra, in get_reference's shape.
    None if the answer has no row but is partial: the dataset may still have one. The
    dataset is public, so the request never carries HF_TOKEN. Raises like
    hugging_face.filter_rows, and UnexpectedAnswerError if the row isn't the task's or a
    column we read has another shape."""
    rows, _, partial = hugging_face.filter_rows(
        DATASET,
        "default",
        f'"instance_id"={hugging_face.sql_text(instance_id)}',
        0,
        1,
        send_token=False,
        whole_columns=WHOLE_COLUMNS,
    )
    if not rows:
        if partial:
            return None
        return {
            "instance_id": instance_id,
            "found": False,
            "reference_patch": None,
            "test_patch": None,
            "fail_to_pass": None,
            "pass_to_pass": None,
        }
    _, values, cut = rows[0]
    try:
        if values["instance_id"] != instance_id:
            raise ValueError("the row is another task's")
        patch = read_text(values["patch"])
        test_patch = None if "test_patch" in cut else values.get("test_patch")
        if test_patch is not None:
            test_patch = read_text(test_patch)
        return {
            "instance_id": instance_id,
            "found": True,
            "reference_patch": patch,
            "test_patch": test_patch,
            "fail_to_pass": read_test_ids(values["FAIL_TO_PASS"]),
            "pass_to_pass": (
                None if "PASS_TO_PASS" in cut else read_test_ids(values["PASS_TO_PASS"])
            ),
        }
    # RecursionError: a JSON string of test ids nested too deep for Python to read.
    except (ValueError, KeyError, TypeError, RecursionError) as e:
        raise hugging_face.UnexpectedAnswerError() from e


def read_text(value: object) -> str:
    """value if it is text PostgreSQL can store, else a ValueError."""
    if not isinstance(value, str):
        raise ValueError("not text")
    value.encode()  # UnicodeEncodeError, a ValueError, for half of a UTF-16 pair
    return value


def read_test_ids(value: object) -> list[str]:
    """A FAIL_TO_PASS or PASS_TO_PASS cell as a list of test ids. Hugging Face sends it as a
    list, or as a JSON string holding one; null means no tests, an empty list. ValueError if
    it is none of these."""
    if isinstance(value, str):
        value = json.loads(value)
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError("not a list of test ids")
    return [read_text(test_id) for test_id in value]


def is_ignored(path: str) -> bool:
    """Whether a file of the reference fix is not code a fix depends on, so comparisons leave
    it out: a version file (version.py, _version.py, __version__.py), setup.cfg, a
    changelog, history, news or authors file (with no extension or a document's, so not
    history.py), a .md, .rst or .txt file, or a file in a docs folder. Case is ignored."""
    file = PurePosixPath(path.lower())
    return (
        file.name in IGNORED_NAMES
        or (file.name.startswith(IGNORED_PREFIXES) and file.suffix in DOCUMENT_SUFFIXES)
        or file.suffix in IGNORED_SUFFIXES
        or DOCS_FOLDER in file.parts[:-1]
    )


def describe_reference(task: dict, evaluation: dict | None) -> dict:
    """What the run's outcome shows of its task's reference fix (get_reference), with the
    run's evaluation (evaluation.parse_evaluation, or None):

    {"found", "files", "target_tests", "kept_tests_count", "target_results": {"passed",
    "failed", "not_reported"}, "kept_failed"}

    - files: the reference fix's files (patches.parse_patch), each with "ignored"
      (is_ignored); never scratch files. None, with "unparsed": true, if unidiff can't read
      the reference fix.
    - target_tests: the target tests' ids (FAIL_TO_PASS). kept_tests_count: how many kept
      tests (PASS_TO_PASS) there are, or None if they are unknown (Hugging Face cut the
      list short).
    - target_results: each target test by its result in the evaluation, matched by its exact
      id: passed (PASSED, XFAIL), failed (FAILED, ERROR), or not_reported (missing from the
      log, or SKIPPED or XPASS). kept_failed: the kept tests that failed. All empty lists if
      the evaluation isn't parsed. kept_failed is empty too while the kept tests are
      unknown: then kept_tests_count None says nothing is known of them, not that they
      passed.

    found false: no reference fix, and every list empty.
    """
    if not task["found"]:
        return {
            "found": False,
            "files": [],
            "target_tests": [],
            "kept_tests_count": 0,
            "target_results": {"passed": [], "failed": [], "not_reported": []},
            "kept_failed": [],
        }
    target_tests = task["fail_to_pass"]
    kept_tests = task["pass_to_pass"]
    files = parse_patch(task["reference_patch"])
    statuses = (
        {test["id"]: test["status"] for test in evaluation["tests"]}
        if evaluation is not None and evaluation["parsed"]
        else None
    )
    target_results: dict[str, list[str]] = {"passed": [], "failed": [], "not_reported": []}
    kept_failed: list[str] = []
    if statuses is not None:
        for test_id in target_tests:
            target_results[get_result(statuses.get(test_id))].append(test_id)
        if kept_tests is not None:
            kept_failed = [
                test_id for test_id in kept_tests if statuses.get(test_id) in FAILED_STATUSES
            ]
    return {
        "found": True,
        **(
            {"files": None, "unparsed": True}
            if files is None
            else {
                "files": [
                    {**file, "scratch": False, "ignored": is_ignored(file["path"])}
                    for file in files
                ]
            }
        ),
        "target_tests": target_tests,
        "kept_tests_count": None if kept_tests is None else len(kept_tests),
        "target_results": target_results,
        "kept_failed": kept_failed,
    }


def get_result(status: str | None) -> str:
    """Which of target_results a test with this status (None: not in the log) goes in."""
    if status in PASSED_STATUSES:
        return "passed"
    if status in FAILED_STATUSES:
        return "failed"
    return "not_reported"


def created_files(reference: dict) -> set[str]:
    """The paths of the files the reference fix (describe_reference) creates. None found or
    read: none."""
    if not reference["found"] or not reference["files"]:
        return set()
    return {file["path"] for file in reference["files"] if file["new_file"]}
