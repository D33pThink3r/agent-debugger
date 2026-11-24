import httpx

ROWS_URL = "https://datasets-server.huggingface.co/rows"


class NebiusError(Exception):
    """Hugging Face answered, but not with a run we can read."""


def fetch_run(row: int) -> dict | None:
    """Fetch one run from nebius/SWE-agent-trajectories, or None if the row doesn't exist.

    Raises httpx.HTTPError if Hugging Face can't be reached, and NebiusError if its
    answer doesn't have the shape the parser expects.
    """
    response = httpx.get(
        ROWS_URL,
        params={
            "dataset": "nebius/SWE-agent-trajectories",
            "config": "default",
            "split": "train",
            "offset": row,
            "length": 1,
        },
        timeout=30,
    )
    response.raise_for_status()

    try:
        rows = response.json()["rows"]
        if not rows:
            return None
        # Hugging Face cuts very large values short and lists them here.
        if "trajectory" in rows[0]["truncated_cells"]:
            raise NebiusError("The run is too large to load")
        run = rows[0]["row"]
        check_run(run)
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise NebiusError("Unexpected answer from Hugging Face") from e
    return run


def check_run(run: dict) -> None:
    """Raise NebiusError unless the run has every field the parser and database use."""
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
