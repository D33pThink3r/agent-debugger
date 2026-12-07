"""Error cascade detector (#26): one failure, and the later failures that repeat it.

The NLP is in two steps, both local and deterministic:

1. Information extraction: from each failed step's output, the key error line (pytest's last
   "FAILED test - message" line, a traceback's last "SomeError: message" line, or a
   "... not found" line), its error type, and the names it quotes.
2. Text similarity: the key lines become TF-IDF vectors of character n-grams, compared by
   cosine similarity. Character n-grams match "lexicon.config" with "lexicon/config.py" and
   ignore a changed line number, where whole words would not.

Two key error lines match when they have the same error type, quote the same names, and have
a similarity of at least CASCADE_SIMILARITY. A failure joins the chain whose first failure it
matches best, or starts a new chain. Comparing with the first failure, never the latest, keeps
a chain from drifting to a different problem. The names matter because many errors are one
fixed sentence around a name: "No module named 'numpy'" and "No module named 'pandas'" are
similar text but different problems. When unsure, the detector abstains: a wrong flag costs
more trust than a missed one.

Rejected edits aren't considered: rejected_edits (#23) flags those, and an editor's message
says nothing about the error the agent is chasing.
"""

import re
from typing import NamedTuple

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# The least number of failures in a chain, the first included: the first failure and two
# repeats, so one retry of a failed command isn't a cascade yet.
CASCADE_MIN = 3
# The least cosine similarity of two key error lines in one chain. On nebius row 0, repeats
# of one error score 0.86 to 1.0, different errors of one type 0.15, other types at most
# 0.41. Checked on 80 nebius runs (rows 0-39 and 1000-1039): see docs/design-principles.md.
CASCADE_SIMILARITY = 0.6
# The longest key error line a summary quotes, and the most repeats it lists by number.
QUOTE_MAX = 100
LIST_MAX = 5

# An exception's type: a dotted name ending in Error, Exception, Exit or Interrupt, with at
# least one character before that ending ("Error" alone is no type).
EXCEPTION_TYPE = r"(?:\w+\.)*\w+(?:Error|Exception|Exit|Interrupt)"
# "requests.exceptions.HTTPError: 403 Client Error" at the start of a line, or after pytest's
# "E   " in a failed test's report.
EXCEPTION_LINE = re.compile(
    rf"^(?:E[ \t]+)?({EXCEPTION_TYPE})(?::[ \t]*.*?)?[ \t]*\r?$", re.MULTILINE
)
# pytest's short summary: "FAILED tests/test_a.py::test_b - AssertionError: assert 1 == 2".
# It must name a test file: unittest's "FAILED (errors=1)" says nothing about the error.
TEST_FAILED_LINE = re.compile(
    rf"^(?:FAILED|ERROR) \S+\.py\S*(?: - (?:({EXCEPTION_TYPE})\b)?.*?)?[ \t]*\r?$",
    re.MULTILINE,
)
TEST_FAILED = "TestFailure"
NOT_FOUND_LINE = re.compile(
    r"^.*(?:not found|No such file or directory).*?[ \t]*\r?$", re.MULTILINE | re.IGNORECASE
)
NOT_FOUND = "NotFound"
# What a key error line names: quoted names such as 'Config', and pytest ids such as
# tests/test_a.py::test_b.
NAME = re.compile(r"'([^'\n]*)'|\"([^\"\n]*)\"|(\S+::\S+)")


class ExtractedError(NamedTuple):
    """A failed step's extracted error."""

    position: int
    error_type: str  # "ImportError", "requests.exceptions.HTTPError" or NOT_FOUND
    line: str  # the key error line, as the output has it

    @property
    def names(self) -> set[str]:
        return {
            next(part for part in match.groups() if part is not None)
            for match in NAME.finditer(self.line)
        }


def extract_error(step: dict) -> ExtractedError | None:
    """The key error of a failed step, or None if its output names none."""
    if step["result"] != "error" or step.get("kind") == "edit":
        return None
    output = step.get("output") or ""
    # pytest's summary names the failed test, so it says the most.
    failed_tests = list(TEST_FAILED_LINE.finditer(output))
    if failed_tests:
        match = failed_tests[-1]
        return ExtractedError(step["position"], match[1] or TEST_FAILED, match[0].strip())
    # The last exception line: a traceback ends with the error that stopped the program.
    exceptions = list(EXCEPTION_LINE.finditer(output))
    if exceptions:
        match = exceptions[-1]
        return ExtractedError(step["position"], match[1], match[0].strip())
    not_found = list(NOT_FOUND_LINE.finditer(output))
    if not_found:
        return ExtractedError(step["position"], NOT_FOUND, not_found[-1][0].strip())
    return None


def similarities(lines: list[str]) -> list[list[float]]:
    """The pairwise matrix of key error lines' cosine similarities, from TF-IDF over character 3- to
    5-grams within word boundaries. The vectorizer is fitted on this run's lines only, so a
    fragment every failure shares (such as "Error") weighs little."""
    vectors = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5)).fit_transform(lines)
    return cosine_similarity(vectors).tolist()


def quote(line: str) -> str:
    return line if len(line) <= QUOTE_MAX else line[: QUOTE_MAX - 1] + "…"


def describe_list(numbers: list[int]) -> str:
    """'12', '12 and 15', '12, 15 and 20', or past LIST_MAX numbers '12, 15, … and 9 more'."""
    words = [str(n) for n in numbers[:LIST_MAX]]
    if len(numbers) > LIST_MAX:
        words.append(f"{len(numbers) - LIST_MAX} more")
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def same_error(first: ExtractedError, later: ExtractedError, similarity: float) -> bool:
    return (
        first.error_type == later.error_type
        and first.names == later.names
        and similarity >= CASCADE_SIMILARITY
    )


class Cascade(NamedTuple):
    step_positions: list[int]  # the first failure's position, then its repeats'
    summary: str


def find_cascades(steps: list[dict]) -> list[Cascade]:
    """Each failure that CASCADE_MIN - 1 or more later failures repeat, with its repeats."""
    errors = [error for step in steps if (error := extract_error(step))]
    if len(errors) < CASCADE_MIN:
        return []
    similarity = similarities([error.line for error in errors])  # [i][j]: errors i and j

    chains: list[list[int]] = []  # indexes into errors, the first failure first
    for i, error in enumerate(errors):
        matches = [
            chain
            for chain in chains
            if same_error(errors[chain[0]], error, similarity[chain[0]][i])
        ]
        if matches:
            max(matches, key=lambda chain: similarity[chain[0]][i]).append(i)
        else:
            chains.append([i])

    cascades = []
    for chain in chains:
        if len(chain) < CASCADE_MIN:
            continue
        first, *repeats = (errors[i] for i in chain)
        cascades.append(
            Cascade(
                step_positions=[error.position for error in (first, *repeats)],
                summary=f"The error first seen at Step {first.position + 1} came back at Steps "
                f"{describe_list([e.position + 1 for e in repeats])}: {quote(first.line)}",
            )
        )
    return cascades
