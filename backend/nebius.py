import httpx

ROWS_URL = "https://datasets-server.huggingface.co/rows"


def fetch_run(row: int) -> dict | None:
    """Fetch one run from nebius/SWE-agent-trajectories, or None if the row doesn't exist."""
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

    rows = response.json()["rows"]
    if not rows:
        return None
    return rows[0]["row"]
