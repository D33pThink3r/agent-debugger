"""What every dataset adapter needs from Hugging Face: a page of a dataset's rows, a file of
a dataset's repository, and the token that opens gated datasets (HF_TOKEN).

Only requests for a gated dataset send the token. A public dataset's requests never do, so
a wrong or expired token can't break them. Each adapter says which kind its dataset is."""

import os
from collections.abc import Collection

import httpx

ROWS_URL = "https://datasets-server.huggingface.co/rows"
# The same rows, only those a where clause keeps, each with its row number in the dataset.
FILTER_URL = "https://datasets-server.huggingface.co/filter"
ROWS_TIMEOUT_SECONDS = 30
# Longer: a file can be a few MB, where a page of rows is one JSON answer.
DOWNLOAD_TIMEOUT_SECONDS = 60
# The 502's message when Hugging Face refuses a request that carries the token (401 or 403).
ACCESS_MESSAGE = "The Hugging Face token is missing or has no access to this dataset"
# The 502's message when Hugging Face answers, but not in the shape we expect.
UNEXPECTED_ANSWER_MESSAGE = "Unexpected answer from Hugging Face"


class HuggingFaceAccessError(Exception):
    """Hugging Face refused the request: no token, a wrong one, or no access to the dataset."""

    def __init__(self) -> None:
        super().__init__(ACCESS_MESSAGE)


class UnexpectedAnswerError(Exception):
    """Hugging Face answered, but not in the shape we expect."""

    def __init__(self) -> None:
        super().__init__(UNEXPECTED_ANSWER_MESSAGE)


class TruncatedCellError(UnexpectedAnswerError):
    """A row has a cell its caller needs whole, but Hugging Face cut it short."""


class FileTooLargeError(Exception):
    """A file is larger than the caller's limit. Raised before more than that is read."""


def auth_headers() -> dict[str, str]:
    """The Authorization header when HF_TOKEN is set, else none. Read on every request, so
    the token never sits in a module variable and the tests can set or unset it."""
    token = os.getenv("HF_TOKEN")
    return {"Authorization": f"Bearer {token}"} if token else {}


def check_status(response: httpx.Response, token_sent: bool) -> None:
    """Raise httpx.HTTPStatusError if Hugging Face answered with an error. A 401 or 403 to a
    request meant to carry the token is a HuggingFaceAccessError instead: the token is
    missing or wrong. Without the token, a 401 or 403 is an error like any other."""
    if token_sent and response.status_code in (401, 403):
        raise HuggingFaceAccessError()
    response.raise_for_status()


def fetch_rows(
    dataset: str,
    config: str,
    offset: int,
    length: int,
    *,
    whole_columns: Collection[str],
    send_token: bool,
    where: str | None = None,
) -> tuple[list[tuple[int, object]], int]:
    """Fetch up to `length` rows of the dataset's train split in one request, from row
    `offset` on. Returns each row as (its row number, its values) with the dataset's
    number of rows. Past the last row, the list is empty. The values are not checked.

    whole_columns are the columns the caller needs whole: Hugging Face cuts very large
    cells short. send_token says whether the request carries HF_TOKEN: only for a gated
    dataset. where (SQL, as Hugging Face's /filter takes it) keeps only the rows it
    matches: then offset counts those rows, the total is their number, and each row still
    has its row number in the whole dataset.

    Raises httpx.HTTPError if Hugging Face can't be reached or answers with an error,
    HuggingFaceAccessError if it refuses the token, TruncatedCellError if a cell in
    whole_columns was cut short, and UnexpectedAnswerError if the answer has another shape.
    """
    params: dict[str, str | int] = {"dataset": dataset, "config": config, "split": "train"}
    if where is not None:
        params["where"] = where
    response = httpx.get(
        ROWS_URL if where is None else FILTER_URL,
        params={**params, "offset": offset, "length": length},
        headers=auth_headers() if send_token else {},
        timeout=ROWS_TIMEOUT_SECONDS,
    )
    check_status(response, token_sent=send_token)

    try:
        body = response.json()
        total = body["num_rows_total"]
        if not isinstance(total, int):
            raise TypeError("num_rows_total is not a number")
        rows = []
        for item in body["rows"]:
            truncated = item["truncated_cells"]
            if any(column in truncated for column in whole_columns):
                raise TruncatedCellError()
            rows.append((item["row_idx"], item["row"]))
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise UnexpectedAnswerError() from e
    return rows, total


def download(url: str, max_bytes: int) -> bytes:
    """Download a file of a gated dataset's repository, streamed, with the token, and return
    its bytes.

    Raises FileTooLargeError as soon as the file is known to be larger than max_bytes: from
    its Content-Length before reading it, or while reading it if that is missing or wrong.
    Raises httpx.HTTPError and HuggingFaceAccessError like fetch_rows otherwise.
    """
    # The repository redirects large files to a CDN. httpx drops the Authorization header
    # when a redirect goes to another host, so the token only goes to Hugging Face.
    with httpx.stream(
        "GET",
        url,
        headers=auth_headers(),
        timeout=DOWNLOAD_TIMEOUT_SECONDS,
        follow_redirects=True,
    ) as response:
        check_status(response, token_sent=True)
        length = response.headers.get("Content-Length")
        if length is not None and length.isdigit() and int(length) > max_bytes:
            raise FileTooLargeError()
        chunks, size = [], 0
        for chunk in response.iter_bytes():
            size += len(chunk)
            if size > max_bytes:
                raise FileTooLargeError()
            chunks.append(chunk)
    return b"".join(chunks)
