"""Error cascade detector (#26): one failure, and the later failures that repeat it.

The NLP is in two steps, both local and deterministic:

1. Information extraction: from each failed step's output, the key error line (the last
   "SomeError: message" line of a traceback, or a "... not found" line) and its error type.
2. Text similarity: the key lines become TF-IDF vectors of character n-grams, compared by
   cosine similarity. Character n-grams match "lexicon.config" with "lexicon/config.py" and
   ignore a changed line number, where whole words would not.

A failure joins the chain of the first earlier failure it matches: same error type, and a
similarity of at least CASCADE_SIMILARITY with that chain's first failure. Comparing with the
first failure, never the latest, keeps a chain from drifting to a different problem. When
unsure, the detector abstains: a wrong flag costs more trust than a missed one.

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
# The least cosine similarity of two key lines in one chain, chosen on real runs: repeats of
# one error score above 0.8, different errors of the same type below 0.5.
CASCADE_SIMILARITY = 0.6
# The longest key line a summary quotes.
QUOTE_MAX = 100

# "requests.exceptions.HTTPError: 403 Client Error": a dotted name ending in Error,
# Exception, Exit or Interrupt, at the start of a line, then a colon.
EXCEPTION_LINE = re.compile(
    r"^((?:\w+\.)*\w*(?:Error|Exception|Exit|Interrupt))(?::[ \t]*(.*?))?[ \t]*\r?$",
    re.MULTILINE,
)
NOT_FOUND_LINE = re.compile(
    r"^.*(?:not found|No such file or directory).*?[ \t]*\r?$", re.MULTILINE | re.IGNORECASE
)
NOT_FOUND = "NotFound"


class ExtractedError(NamedTuple):
    """A failed step's extracted error."""

    position: int
    error_type: str  # "ImportError", "requests.exceptions.HTTPError" or NOT_FOUND
    line: str  # the key line, as the output has it


def extract_error(step: dict) -> ExtractedError | None:
    """The key error of a failed step, or None if its output names none."""
    if step["result"] != "error" or step.get("kind") == "edit":
        return None
    output = step.get("output") or ""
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
    """The cosine similarity of every pair of key lines, from TF-IDF over character 3- to
    5-grams within word boundaries. The vectorizer is fitted on this run's lines only, so a
    fragment every failure shares (such as "Error") weighs little."""
    vectors = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5)).fit_transform(lines)
    return cosine_similarity(vectors).tolist()


def quote(line: str) -> str:
    return line if len(line) <= QUOTE_MAX else line[: QUOTE_MAX - 1] + "…"


def describe_list(numbers: list[int]) -> str:
    """'12', '12 and 15', '12, 15 and 20'."""
    words = [str(n) for n in numbers]
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


class Cascade(NamedTuple):
    step_positions: list[int]  # the first failure's position, then its repeats'
    summary: str


def find_cascades(steps: list[dict]) -> list[Cascade]:
    """Each failure that CASCADE_MIN - 1 or more later failures repeat, with its repeats."""
    errors = [error for step in steps if (error := extract_error(step))]
    if len(errors) < CASCADE_MIN:
        return []
    similarity = similarities([error.line for error in errors])

    chains: list[list[int]] = []  # indexes into errors, the first failure first
    for i, error in enumerate(errors):
        matches = [
            chain
            for chain in chains
            if errors[chain[0]].error_type == error.error_type
            and similarity[chain[0]][i] >= CASCADE_SIMILARITY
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
                [error.position for error in (first, *repeats)],
                f"The error first seen at Step {first.position + 1} came back at Steps "
                f"{describe_list([e.position + 1 for e in repeats])}: {quote(first.line)}",
            )
        )
    return cascades
