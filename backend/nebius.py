import json
import logging
from collections.abc import Collection

import hugging_face

logger = logging.getLogger(__name__)

DATASET = "nebius/SWE-agent-trajectories"
# The run's artifact fields: its final patch and its evaluation log. Both may be missing or
# null, and Hugging Face may cut either short.
FINAL_PATCH_FIELD = "generated_patch"
EVALUATION_LOG_FIELD = "eval_logs"
ARTIFACT_FIELDS = (FINAL_PATCH_FIELD, EVALUATION_LOG_FIELD)


class NebiusError(Exception):
    """A run, from Hugging Face or an uploaded file, that we can't read."""


def fetch_rows(offset: int, length: int) -> tuple[list[dict], int]:
    """Fetch up to `length` runs of the nebius dataset in one request, from row `offset` on.
    Returns them as {"row": its row number, "run": the run, "truncated": the columns
    Hugging Face cut short} with the dataset's number of runs. Past the last row, the list
    is empty.

    The dataset is public, so the request never carries HF_TOKEN. Raises like
    hugging_face.fetch_rows, and NebiusError if a run's trajectory was cut short. The runs
    themselves are not checked (check_run).
    """
    try:
        rows, total = hugging_face.fetch_rows(
            DATASET,
            "default",
            offset,
            length,
            whole_columns={"trajectory"},
            send_token=False,
            report_truncated=True,
        )
    except hugging_face.TruncatedCellError as e:
        raise NebiusError("The run is too large to load") from e
    return [
        {"row": row, "run": read_cut_artifacts(run, truncated), "truncated": truncated}
        for row, run, truncated in rows
    ], total


def read_cut_artifacts(run: object, truncated: frozenset[str]) -> object:
    """The run with its artifact fields that Hugging Face cut short decoded to the start of
    their text (hugging_face.read_truncated_text). Other fields are left as they are."""
    if not isinstance(run, dict):
        return run
    return {
        **run,
        **{
            field: hugging_face.read_truncated_text(run.get(field))
            for field in ARTIFACT_FIELDS
            if field in truncated
        },
    }


def fetch_run(row: int) -> dict | None:
    """Fetch one run as fetch_rows returns it ({"row", "run", "truncated"}), or None if the
    row doesn't exist. Raises like fetch_rows."""
    rows, _ = fetch_rows(row, 1)
    return rows[0] if rows else None


def is_text(value: object) -> bool:
    """Whether value is text PostgreSQL can store: a string without half of a UTF-16 pair."""
    if not isinstance(value, str):
        return False
    try:
        value.encode()
    except UnicodeEncodeError:
        return False
    return True


def drop_bad_artifacts(run: object, row: int) -> object:
    """A dataset run with each artifact field (ARTIFACT_FIELDS) that isn't valid text set to
    null, so it is stored and shown as missing, with a warning naming the row. Artifacts are
    only shown, so a bad one never stops a dataset run's import. A run file's are checked by
    check_run instead. Other fields are left as they are, for check_run."""
    if not isinstance(run, dict):
        return run
    bad = [
        field
        for field in ARTIFACT_FIELDS
        if run.get(field) is not None and not is_text(run[field])
    ]
    for field in bad:
        logger.warning("nebius row %s: %s is not valid text, stored as null", row, field)
    return {**run, **{field: None for field in bad}}


def get_artifacts(run: dict, truncated: Collection[str] = ()) -> dict:
    """The run's artifacts as db.save_run and db.save_artifacts store them: its final patch
    and evaluation log (null if the run has none), and whether each was cut short, under
    the field's name with "_truncated" added. truncated is the columns Hugging Face cut
    short; a run file is whole. The run must have passed check_run."""
    return {
        **{field: run.get(field) for field in ARTIFACT_FIELDS},
        **{f"{field}_truncated": field in truncated for field in ARTIFACT_FIELDS},
    }


def read_run_file(data: bytes) -> dict:
    """Return the run in an uploaded file: one run in the shape of a dataset row.

    Raises NebiusError if the file isn't JSON. The run itself is not checked (check_run).
    """
    try:
        return json.loads(data)
    # RecursionError: JSON nested too deep for Python to read, such as thousands of "[".
    except (ValueError, RecursionError) as e:
        raise NebiusError("The file is not valid JSON") from e


def check_run(run: dict, check_artifacts: bool = True) -> None:
    """Raise NebiusError unless the run has every field the parser and database use. The
    artifact fields (ARTIFACT_FIELDS) are optional: missing, null or text. With
    check_artifacts=False they aren't looked at, for a dataset page that doesn't use them."""
    try:
        if not (
            isinstance(run["instance_id"], str)
            and isinstance(run["model_name"], str)
            and isinstance(run["target"], bool)
            and isinstance(run["exit_status"], (str, type(None)))
            and isinstance(run["trajectory"], list)
            and len(run["trajectory"]) >= 2
        ):
            raise NebiusError("The run is missing fields")
        artifacts = (
            [run.get(field) for field in ARTIFACT_FIELDS] if check_artifacts else []
        )
        if not all(isinstance(value, (str, type(None))) for value in artifacts):
            raise NebiusError("The run's final patch or evaluation log is not text")
        # Entry 0 is the system prompt, whose text is null; every later entry needs text.
        for entry in run["trajectory"][1:]:
            if not (isinstance(entry["role"], str) and isinstance(entry["text"], str)):
                raise NebiusError("A trajectory entry is missing its role or text")
        # JSON can hold half of a UTF-16 pair, such as "\ud800", which PostgreSQL can't store.
        for text in (
            run["instance_id"],
            run["model_name"],
            run["exit_status"] or "",
            *(value or "" for value in artifacts),
            *(entry["text"] for entry in run["trajectory"][1:]),
        ):
            text.encode()
    # A run that isn't an object, or an entry that isn't one, or a missing key.
    except (KeyError, TypeError) as e:
        raise NebiusError("The run is missing fields") from e
    except UnicodeEncodeError as e:
        raise NebiusError("The run has text that is not valid Unicode") from e
