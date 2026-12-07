"""What every dataset adapter needs from Hugging Face: a page of a dataset's rows, the rows
that match a condition, a file of a dataset's repository, and the token that opens gated
datasets (HF_TOKEN).

Only requests for a gated dataset send the token. A public dataset's requests never do, so
a wrong or expired token can't break them. Each adapter says which kind its dataset is."""

import json
import os
from collections.abc import Collection
from typing import Literal, overload

import httpx

ROWS_URL = "https://datasets-server.huggingface.co/rows"
ROWS_TIMEOUT_SECONDS = 30
# /filter searches a dataset's index, which Hugging Face builds some time after the dataset
# changes: until then, or while it is busy, it can be slow or answer with an error.
FILTER_URL = "https://datasets-server.huggingface.co/filter"
# Shorter than /rows: opening a run's outcome waits on it the first time (reference.py).
# 5 s to connect, then 10 s for each wait on Hugging Face (not the whole answer's time).
FILTER_TIMEOUT_SECONDS = httpx.Timeout(10, connect=5)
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


@overload
def fetch_rows(
    dataset: str,
    config: str,
    offset: int,
    length: int,
    *,
    whole_columns: Collection[str],
    send_token: bool,
    report_truncated: Literal[False] = False,
) -> tuple[list[tuple[int, object]], int]: ...


@overload
def fetch_rows(
    dataset: str,
    config: str,
    offset: int,
    length: int,
    *,
    whole_columns: Collection[str],
    send_token: bool,
    report_truncated: Literal[True],
) -> tuple[list[tuple[int, object, frozenset[str]]], int]: ...


def fetch_rows(
    dataset: str,
    config: str,
    offset: int,
    length: int,
    *,
    whole_columns: Collection[str],
    send_token: bool,
    report_truncated: bool = False,
):
    """Fetch up to `length` rows of the dataset's train split in one request, from row
    `offset` on. Returns each row as (its row number, its values) with the dataset's
    number of rows. Past the last row, the list is empty. The values are not checked.

    whole_columns are the columns the caller needs whole: Hugging Face cuts very large
    cells short. send_token says whether the request carries HF_TOKEN: only for a gated
    dataset. With report_truncated, each row is (its row number, its values, the columns
    whose cells were cut short): a cut cell holds only the start of its value.

    Raises httpx.HTTPError if Hugging Face can't be reached or answers with an error,
    HuggingFaceAccessError if it refuses the token, TruncatedCellError if a cell in
    whole_columns was cut short, and UnexpectedAnswerError if the answer has another shape.
    """
    response = httpx.get(
        ROWS_URL,
        params={
            "dataset": dataset,
            "config": config,
            "split": "train",
            "offset": offset,
            "length": length,
        },
        headers=auth_headers() if send_token else {},
        timeout=ROWS_TIMEOUT_SECONDS,
    )
    check_status(response, token_sent=send_token)
    rows, total = read_rows_answer(response, whole_columns)
    if not report_truncated:
        return [(row, values) for row, values, _ in rows], total
    return rows, total


def filter_rows(
    dataset: str,
    config: str,
    where: str,
    offset: int,
    length: int,
    *,
    send_token: bool,
    whole_columns: Collection[str] = (),
) -> tuple[list[tuple[int, object, frozenset[str]]], int, bool]:
    """Fetch up to `length` of the rows of the dataset's train split that match `where`, from
    the `offset`th match on, in one request. `where` is a condition in SQL, such as
    `"instance_id"='a__b-1'`: build its values with sql_text. Returns each row as (its row
    number, its values, the columns whose cells were cut short) with the number of rows that
    match, and whether the answer is partial. Past the last match, the list is empty. The
    values are not checked.

    partial is the answer's "partial" flag, false when it has none: true when Hugging Face
    searched only part of the dataset, so a row that isn't in the answer may still be in it.

    whole_columns and send_token as in fetch_rows. Raises like fetch_rows; an httpx error
    too while Hugging Face hasn't built the dataset's index yet.
    """
    response = httpx.get(
        FILTER_URL,
        params={
            "dataset": dataset,
            "config": config,
            "split": "train",
            "where": where,
            "offset": offset,
            "length": length,
        },
        headers=auth_headers() if send_token else {},
        timeout=FILTER_TIMEOUT_SECONDS,
    )
    check_status(response, token_sent=send_token)
    rows, total = read_rows_answer(response, whole_columns)
    # read_rows_answer has checked that the answer is a JSON object.
    partial = response.json().get("partial", False)
    if not isinstance(partial, bool):
        raise UnexpectedAnswerError()
    return rows, total, partial


def sql_text(value: str) -> str:
    """A text value for filter_rows's condition: in single quotes, with each single quote
    inside it doubled, so the value can't end the text early."""
    return "'" + value.replace("'", "''") + "'"


def read_rows_answer(
    response: httpx.Response, whole_columns: Collection[str]
) -> tuple[list[tuple[int, object, frozenset[str]]], int]:
    """The rows of a /rows or /filter answer, each as (its row number, its values, the
    columns whose cells were cut short), and its num_rows_total. Raises TruncatedCellError
    if a cell in whole_columns was cut short, UnexpectedAnswerError if the answer has
    another shape."""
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
            # frozenset: an error if the list holds something that isn't hashable.
            cut = frozenset(truncated)
            if not all(isinstance(column, str) for column in cut):
                raise TypeError("truncated_cells holds something that isn't a column")
            rows.append((item["row_idx"], item["row"], cut))
    except (ValueError, KeyError, IndexError, TypeError) as e:
        raise UnexpectedAnswerError() from e
    return rows, total


# The most characters read_truncated_text drops from the end of a cut cell: an escape cut in
# the middle, at most a 12-character pair such as "\ud83d\ude00", less one.
MAX_CUT_ESCAPE_CHARS = 11


def read_truncated_text(cell: object) -> object:
    """The start of a text cell that Hugging Face cut short, as text.

    /rows doesn't send a cut cell's value: it sends the start of the value's JSON, so a
    text starts with a quote and keeps its escapes ("\n" for a line break). This decodes
    that start, dropping an escape the cut split in two. A cell that isn't such text is
    returned as it is.
    """
    if not (isinstance(cell, str) and cell.startswith('"')):
        return cell
    for drop in range(MAX_CUT_ESCAPE_CHARS + 1):
        try:
            text = json.loads(cell[: len(cell) - drop] + '"')
            text.encode()  # half of a UTF-16 pair, cut from its other half
        except (ValueError, UnicodeEncodeError):
            continue
        return text
    return cell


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
