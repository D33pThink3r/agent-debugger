"""The hidden tests' results, read from a run's evaluation log (A2). Computed on every request
from the stored log, never stored, so the rules can change without importing runs again.

A nebius evaluation log holds setup lines (among them `Checking patch <path>...` for each
file a patch changes), then pytest's output between the lines ___TESTS_SECTION___ and
___TESTS_SECTION_END___. Run with -rA, pytest lists one line per test, `PASSED <id>` or
`FAILED <id> - <reason>`, and ends with a summary line such as
`=== 1 failed, 7 passed, 7 warnings in 1.74s ===`. Other runners print other reports; of
those only unittest's (`Ran N tests in …s`, then `OK` or `FAILED (failures=1)`) is read.
"""

import re

SECTION_START = "___TESTS_SECTION___"
SECTION_END = "___TESTS_SECTION_END___"

# Colour and cursor codes (CSI sequences such as "\x1b[31m", and two-character escapes).
ANSI_CODE = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])")

# One test's line in pytest's -rA list: its status, then its id. A test id never starts
# with "(", so unittest's result line ("FAILED (failures=1, errors=2)") isn't one.
TEST_LINE = re.compile(r"^(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS) (?!\()(\S.*)$")
# A skip pytest reports by place, not by test: "SKIPPED [2] tests/test_a.py:12: reason".
SKIP_BY_PLACE = re.compile(r"^\[\d+\] ")

# pytest's summary line, without the "=" around it: "1 failed, 7 passed, 7 warnings in
# 1.74s", "no tests ran in 0.01s", "5 deselected, no tests ran in 0.01s", with newer
# versions "… in 61.20s (0:01:01)", with older ones "… in 0.10 seconds".
PYTEST_SUMMARY = re.compile(
    r"^(?:(?P<parts>\d+ [a-z]+(?:, \d+ [a-z]+)*)(?:, no tests ran)?|no tests ran)"
    r" in \d+(?:\.\d+)?(?:s| seconds)(?: \([^)]*\))?$"
)
# Which counts each word of a pytest summary adds to. Others (warnings, deselected,
# xfailed, xpassed, rerun) aren't counted.
PYTEST_COUNT_WORDS = {
    "passed": "passed",
    "failed": "failed",
    "error": "errors",
    "errors": "errors",
    "skipped": "skipped",
}

# unittest's report: "Ran 8 tests in 0.012s", then after a blank line "OK",
# "OK (skipped=1)" or "FAILED (failures=1, errors=2)".
UNITTEST_RAN = re.compile(r"^Ran (\d+) tests? in \d+(?:\.\d+)?s$")
UNITTEST_RESULT = re.compile(r"^(?:OK|FAILED)(?: \((?P<details>[^)]*)\))?$")

# `Checking patch <path>...`, printed by `git apply -v` for each file a patch changes.
CHECKING_PATCH = re.compile(r"^Checking patch (.+)\.\.\.$")
# The `git apply` command that a group of `Checking patch` lines belongs to.
GIT_APPLY = re.compile(r"\bgit apply\b")


def strip_ansi(text: str) -> str:
    return ANSI_CODE.sub("", text)


def parse_evaluation(eval_log: str | None, truncated: bool) -> dict | None:
    """What the hidden tests in an evaluation log reported, or None without a log (None or
    only whitespace). `truncated` says Hugging Face cut the log short.

    {"parsed", "complete", "counts": {"passed", "failed", "errors", "skipped"} | None,
    "counts_from_summary", "summary_line", "tests": [{"id", "status", "log_line"}],
    "test_files": [paths]}:

    - parsed: false when no test results could be read: no listed test and no summary.
      Without a test section, the whole log is read, but only a pytest summary line or a
      unittest report makes it a test log.
    - complete: false when the log was cut short at the source, or its test section has no
      end marker (cut inside the section).
    - counts: from the last summary line (counts_from_summary true), or else counted from
      the listed tests. summary_line is that line as the log has it, without its "=".
    - tests: one per test id, in the order of the line that gives its status; a test listed
      twice keeps its last status. log_line counts from 1 in the whole log.
    - test_files: the files the evaluator's test patch adds or changes (its
      `Checking patch <path>...` lines), not those of the final patch.
    """
    if eval_log is None or not eval_log.strip():
        return None
    lines = [line.rstrip("\r") for line in strip_ansi(eval_log).split("\n")]
    start, end = find_test_section(lines)
    if start is None:
        # No test section: read the whole log, but only as a test log if it has a summary.
        first, last, has_end = 0, len(lines), True
    else:
        first, last, has_end = start + 1, (end if end is not None else len(lines)), end is not None
    tests = list_tests(lines, first, last)
    summary = find_summary(lines, first, last)
    if start is None and summary is None:
        tests = []
    parsed = bool(tests) or summary is not None
    if summary is not None:
        summary_line, counts = summary
    elif tests:
        summary_line, counts = None, count_tests(tests)
    else:
        summary_line, counts = None, None
    return {
        "parsed": parsed,
        "complete": not truncated and has_end,
        "counts": counts,
        "counts_from_summary": summary is not None,
        "summary_line": summary_line,
        "tests": tests,
        "test_files": list_test_files(lines),
    }


def find_test_section(lines: list[str]) -> tuple[int | None, int | None]:
    """The indexes of the section's start and end marker lines, None for each one missing.
    The end marker counts only after the start marker."""
    start = end = None
    for index, line in enumerate(lines):
        if start is None and line.strip() == SECTION_START:
            start = index
        elif start is not None and line.strip() == SECTION_END:
            end = index
            break
    return start, end


def list_tests(lines: list[str], first: int, last: int) -> list[dict]:
    """The tests listed in lines[first:last], each once, with the status of its last line."""
    tests: dict[str, dict] = {}
    for index in range(first, last):
        match = TEST_LINE.match(lines[index])
        if match is None:
            continue
        status, rest = match.groups()
        if status == "SKIPPED" and SKIP_BY_PLACE.match(rest):
            continue
        test_id = read_test_id(rest)
        # Removed first, so the test moves to the place of its last line.
        tests.pop(test_id, None)
        tests[test_id] = {"id": test_id, "status": status, "log_line": index + 1}
    return list(tests.values())


def read_test_id(rest: str) -> str:
    """The test id from the rest of a test line: the text up to " - <reason>". A " - "
    inside a parametrized test's brackets ("test_a[x - y]") is part of the id."""
    depth = 0
    for index, char in enumerate(rest):
        if char == "[":
            depth += 1
        elif char == "]":
            depth = max(0, depth - 1)
        elif depth == 0 and rest.startswith(" - ", index):
            return rest[:index].strip()
    return rest.strip()


def find_summary(lines: list[str], first: int, last: int) -> tuple[str, dict] | None:
    """The last summary in lines[first:last], a pytest summary line or a unittest report,
    as (its line, its counts), or None if there is none."""
    for index in range(last - 1, first - 1, -1):
        text = lines[index].strip().strip("=").strip()
        pytest_match = PYTEST_SUMMARY.match(text)
        if pytest_match is not None:
            return text, count_pytest_summary(pytest_match["parts"])
        unittest_counts = read_unittest_report(lines, index, last)
        if unittest_counts is not None:
            return text, unittest_counts
    return None


def count_pytest_summary(parts: str | None) -> dict:
    """The counts of a pytest summary's parts ("1 failed, 7 passed"), all zero without any
    ("no tests ran")."""
    counts = {"passed": 0, "failed": 0, "errors": 0, "skipped": 0}
    for part in parts.split(", ") if parts else []:
        number, word = part.split(" ")
        if word in PYTEST_COUNT_WORDS:
            counts[PYTEST_COUNT_WORDS[word]] += int(number)
    return counts


def read_unittest_report(lines: list[str], index: int, last: int) -> dict | None:
    """The counts of the unittest report whose `Ran N tests` line is lines[index], or None
    if that line isn't one or no OK/FAILED line follows it (after blank lines)."""
    ran = UNITTEST_RAN.match(lines[index].strip())
    if ran is None:
        return None
    following = (line.strip() for line in lines[index + 1 : last])
    result_line = next((line for line in following if line), None)
    result = UNITTEST_RESULT.match(result_line) if result_line is not None else None
    if result is None:
        return None
    details = {}
    for item in (result["details"] or "").split(","):
        name, _, value = item.strip().partition("=")
        if value.isdigit():
            details[name] = int(value)
    failed = details.get("failures", 0)
    errors = details.get("errors", 0)
    skipped = details.get("skipped", 0)
    return {
        "passed": max(0, int(ran[1]) - failed - errors - skipped),
        "failed": failed,
        "errors": errors,
        "skipped": skipped,
    }


def count_tests(tests: list[dict]) -> dict:
    """Counts from listed tests, for a log without a summary. XFAIL and XPASS aren't counted,
    as in a pytest summary."""
    counts = {"passed": 0, "failed": 0, "errors": 0, "skipped": 0}
    keys = {"PASSED": "passed", "FAILED": "failed", "ERROR": "errors", "SKIPPED": "skipped"}
    for test in tests:
        if test["status"] in keys:
            counts[keys[test["status"]]] += 1
    return counts


def list_test_files(lines: list[str]) -> list[str]:
    """The paths of the `Checking patch <path>...` lines, each once, except those under a
    `git apply` of the final patch (nebius's prediction_patch): the files the evaluator's
    test patch adds or changes. In a log that never names its patches, all of them."""
    paths: list[str] = []
    applying_final_patch = False
    for line in lines:
        if GIT_APPLY.search(line):
            applying_final_patch = "prediction_patch" in line
            continue
        match = CHECKING_PATCH.match(line.strip())
        if match is not None and not applying_final_patch and match[1] not in paths:
            paths.append(match[1])
    return paths
