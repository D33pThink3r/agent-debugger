"""Error cascade detector (#26): one failure, and the later failures that repeat it.

The NLP is in two steps, both local and deterministic:

1. Information extraction: from each failed step's output, the key error line (pytest's last
   "FAILED test - message" line, a traceback's last "SomeError: message" line, or a
   "... not found" line), its error type, and its identity: the fields that say which thing
   failed, such as quoted names, an HTTP status, a URL, a path, a test or the function that
   raised it.
2. Text similarity: the key error lines become vectors of character 3- to 5-gram counts,
   compared by cosine similarity. Character n-grams tolerate a changed line number or
   wording, where whole words would not.

Two key error lines match when they have the same error type, the same identity, and a
similarity of at least CASCADE_SIMILARITY. The identity is compared exactly, because many
errors are one fixed sentence around a name: "No module named 'numpy'" and "'pandas'", or
"403 Forbidden" and "404 Not Found" on one URL, are similar text but different problems.
Similarity only covers the wording around the identity. An error with no identity matches
nothing, and one named only by the frame that raised it matches only the same line word for
word. A failure joins the chain whose first
failure it matches best, or starts a new chain; comparing with the first failure, never the
latest, keeps a chain from drifting. When unsure, the detector abstains: a wrong flag costs
more trust than a missed one.

Rejected edits aren't considered: rejected_edits (#23) flags those, and an editor's message
says nothing about the error the agent is chasing.
"""

import re
from typing import NamedTuple

from sklearn.feature_extraction.text import CountVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# The least number of failures in a chain, the first included: the first failure and two
# repeats, so one retry of a failed command isn't a cascade yet.
CASCADE_MIN = 3
# The least cosine similarity of two key error lines in one chain. It depends only on the two
# lines, never on the run's other failures. Chosen on nebius runs: see "Error cascade
# decisions (#26)" in docs/design-principles.md.
CASCADE_SIMILARITY = 0.6
# The longest key error line a summary quotes, and the most repeats it lists by number.
QUOTE_MAX = 100
# Each output line is cut to this many characters before it is read: no error line is longer,
# and it bounds the work any pattern below can do on one line.
LINE_MAX = 1000
LIST_MAX = 5

# Terminal colours, which hide a line's start from the patterns below.
ANSI = re.compile(r"\x1b\[[0-9;]*m")
# An exception's type: a dotted name whose last part starts with a capital and ends in
# Error, Exception, Exit or Interrupt ("Error" alone, or "onExit", is no type).
EXCEPTION_TYPE = r"(?:\w+\.)*[A-Z]\w*(?:Error|Exception|Exit|Interrupt)"
# The patterns end in a greedy .*: a lazy one before $ backtracks once for every space of a
# long line. The lines are stripped afterwards. Every pattern below starts a match only at the
# start of a line or a token, never inside a long token, so reading an output takes linear time.
#
# "requests.exceptions.HTTPError: 403 Client Error" at the start of a line, or after pytest's
# "E   " in a failed test's report.
EXCEPTION_LINE = re.compile(rf"^(?:E[ \t]+)?({EXCEPTION_TYPE})(?::.*)?$", re.MULTILINE)
# pytest's short summary: "FAILED tests/test_a.py::test_b - AssertionError: assert 1 == 2",
# or "ERROR tests/test_a.py - ImportError: ..." for a test file that can't be collected. It
# must name a test, or a test file: unittest's "FAILED (errors=1)" says nothing.
TEST_FAILED_LINE = re.compile(
    rf"^(?:FAILED (?=\S*::)|ERROR (?=\S*test)(?=\S*\.py))\S+(?: - (?:({EXCEPTION_TYPE})\b)?.*)?$",
    re.MULTILINE,
)
TEST_FAILED = "TestFailure"
NOT_FOUND_LINE = re.compile(
    r"^.*(?:not found|No such file or directory).*$", re.MULTILINE | re.IGNORECASE
)
NOT_FOUND = "NotFound"

# Parts that differ between two runs of the same failing command: memory addresses, temporary
# directories and long numbers. Replaced before anything is compared.
VOLATILE = [
    (re.compile(r"0x[0-9a-fA-F]+"), "0x…"),
    (re.compile(r"/tmp/[\w.-]+"), "/tmp/…"),
    (re.compile(r"\b\d{5,}\b"), "…"),
]
# The identity fields of a key error line. A quote counts only where it isn't part of a word,
# so the apostrophe in "can't" opens no name.
QUOTED = re.compile(r"""(?<![\w'"])(['"])([^'"\n]{0,200})\1(?!\w)""")
URL = re.compile(r"https?://[^\s?#'\"]+")  # without its query, which can vary per call
HTTP_STATUS = re.compile(r"\b([1-5]\d\d) (?=[A-Z])")  # "403 Client Error", "404 Not Found"
TEST_ID = re.compile(r"(?<!\S)(?=\S*::)\S+")
PATH = re.compile(
    r"(?<![\w/.-])(?:[\w.-]+/)+[\w.-]+|(?<![\w-])[\w-]+\.(?:py|json|toml|cfg|ya?ml|txt)\b"
)
# What a "not found" line says is missing, where it isn't quoted or a path.
MISSING = re.compile(r"(?:Directory|File|file) (\S+) not found|(?<!\S)([^\s:]+): command not found")
# The innermost frame of a traceback: the file and the function that raised the error. The
# line number is left out, so an edit above it doesn't make a new error. [ \t]*, not \s*, which
# would cross blank lines and try each of them again.
FRAME = re.compile(r'^[ \t]*File "([^"]+)", line \d+, in (\S+)', re.MULTILINE)


class ExtractedError(NamedTuple):
    """A failed step's extracted error."""

    position: int
    error_type: str  # "ImportError", "requests.exceptions.HTTPError", TEST_FAILED or NOT_FOUND
    line: str  # the key error line, volatile parts replaced
    identity: frozenset[str]  # the fields that say which thing failed


def normalize(text: str) -> str:
    text = "\n".join(line[:LINE_MAX] for line in text.split("\n"))
    for pattern, placeholder in VOLATILE:
        text = pattern.sub(placeholder, text)
    return text


def identify(line: str, output: str) -> frozenset[str]:
    """The identity of a key error line: what it quotes and names, and where it was raised."""
    fields = {f"quote:{match[2]}" for match in QUOTED.finditer(line)}
    unquoted = QUOTED.sub(" ", line)
    fields |= {f"url:{url}" for url in URL.findall(unquoted)}
    fields |= {f"status:{status}" for status in HTTP_STATUS.findall(unquoted)}
    fields |= {f"test:{test}" for test in TEST_ID.findall(unquoted)}
    unquoted = TEST_ID.sub(" ", URL.sub(" ", unquoted))
    fields |= {f"path:{path}" for path in PATH.findall(unquoted)}
    fields |= {f"missing:{a or b}" for a, b in MISSING.findall(unquoted)}
    frames = FRAME.findall(output)
    if frames:
        file, function = frames[-1]
        fields.add(f"raised:{file}:{function}")
    return frozenset(fields)


def extract_error(step: dict) -> ExtractedError | None:
    """The key error of a failed step, or None if its output names none."""
    if step["result"] != "error" or step.get("kind") == "edit":
        return None
    output = normalize(ANSI.sub("", step.get("output") or ""))

    def found(error_type: str, line: str) -> ExtractedError:
        line = line.strip()
        return ExtractedError(step["position"], error_type, line, identify(line, output))

    # pytest's summary names the failed test, so it says the most.
    if failed_tests := list(TEST_FAILED_LINE.finditer(output)):
        return found(failed_tests[-1][1] or TEST_FAILED, failed_tests[-1][0])
    # The last exception line: a traceback ends with the error that stopped the program.
    if exceptions := list(EXCEPTION_LINE.finditer(output)):
        return found(exceptions[-1][1], exceptions[-1][0])
    if not_found := list(NOT_FOUND_LINE.finditer(output)):
        return found(NOT_FOUND, not_found[-1][0])
    return None


def similarities(lines: list[str]) -> list[list[float]]:
    """The pairwise matrix of the key error lines' cosine similarities, from counts of
    character 3- to 5-grams within word boundaries. Counts, not TF-IDF: an IDF fitted on the
    run's own failures would let an unrelated failure change the score of a pair."""
    vectors = CountVectorizer(analyzer="char_wb", ngram_range=(3, 5)).fit_transform(lines)
    return cosine_similarity(vectors).tolist()


def quote(line: str) -> str:
    return line if len(line) <= QUOTE_MAX else line[: QUOTE_MAX - 1] + "…"


def describe_list(numbers: list[int]) -> str:
    """'12', '12 and 15', '12, 15 and 20', or past LIST_MAX numbers '12, 15, … and 9 more'."""
    words = [str(n) for n in numbers[:LIST_MAX]]
    if len(numbers) > LIST_MAX:
        words.append(f"{len(numbers) - LIST_MAX} more")
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def named(identity: frozenset[str]) -> bool:
    """Whether the key error line itself names what failed: the frame that raised it doesn't
    count, since one test function or one parser raises many different errors."""
    return any(not field.startswith("raised:") for field in identity)


def same_error(first: ExtractedError, later: ExtractedError, similarity: float) -> bool:
    """Same type, same identity and similar text. An error whose line names nothing needs
    more: with no identity it matches nothing, since similar wording alone (two bare
    "AssertionError: assert 3 == 4" lines) is no evidence of the same problem; with only the
    frame that raised it, the lines must be identical and say more than the error's type."""
    if not first.identity:
        return False
    if not named(first.identity) and (first.line != later.line or ":" not in first.line):
        return False
    return (
        first.error_type == later.error_type
        and first.identity == later.identity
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
            # The best match; on a tie, the earliest chain.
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
