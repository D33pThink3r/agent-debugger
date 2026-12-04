import json

import hugging_face

DATASET = "nebius/SWE-agent-trajectories"


class NebiusError(Exception):
    """A run, from Hugging Face or an uploaded file, that we can't read."""


def fetch_rows(offset: int, length: int) -> tuple[list[dict], int]:
    """Fetch up to `length` runs of the nebius dataset in one request, from row `offset` on.
    Returns them as {"row": its row number, "run": the run} with the dataset's number of
    runs. Past the last row, the list is empty.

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
        )
    except hugging_face.TruncatedCellError as e:
        raise NebiusError("The run is too large to load") from e
    return [{"row": row, "run": run} for row, run in rows], total


def fetch_run(row: int) -> dict | None:
    """Fetch one run, or None if the row doesn't exist. Raises like fetch_rows."""
    rows, _ = fetch_rows(row, 1)
    return rows[0]["run"] if rows else None


def read_run_file(data: bytes) -> dict:
    """Return the run in an uploaded file: one run in the shape of a dataset row.

    Raises NebiusError if the file isn't JSON. The run itself is not checked (check_run).
    """
    try:
        return json.loads(data)
    # RecursionError: JSON nested too deep for Python to read, such as thousands of "[".
    except (ValueError, RecursionError) as e:
        raise NebiusError("The file is not valid JSON") from e


def check_run(run: dict) -> None:
    """Raise NebiusError unless the run has every field the parser and database use."""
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
        # Entry 0 is the system prompt, whose text is null; every later entry needs text.
        for entry in run["trajectory"][1:]:
            if not (isinstance(entry["role"], str) and isinstance(entry["text"], str)):
                raise NebiusError("A trajectory entry is missing its role or text")
        # JSON can hold half of a UTF-16 pair, such as "\ud800", which PostgreSQL can't store.
        for text in (
            run["instance_id"],
            run["model_name"],
            run["exit_status"] or "",
            *(entry["text"] for entry in run["trajectory"][1:]),
        ):
            text.encode()
    # A run that isn't an object, or an entry that isn't one, or a missing key.
    except (KeyError, TypeError) as e:
        raise NebiusError("The run is missing fields") from e
    except UnicodeEncodeError as e:
        raise NebiusError("The run has text that is not valid Unicode") from e
