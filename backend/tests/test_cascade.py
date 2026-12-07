"""The error cascade detector (#26): key error extraction, and chains matched by identity and similarity."""

import time

from cascade import NOT_FOUND, extract_error, find_cascades
from flags import ERROR_CASCADE, detect_error_cascades

# Key lines from nebius row 0 (lexicon), the run the threshold was chosen on.
FORBIDDEN = (
    "Traceback (most recent call last):\n"
    '  File "/lexicon/lexicon/providers/memset.py", line {line}, in _request\n'
    "    r.raise_for_status()\n"
    "requests.exceptions.HTTPError: 403 Client Error: Forbidden for url: "
    "https://api.memset.com/v1/json/dns.zone_domain_info{query}\n"
)
IMPORT = (
    "Traceback (most recent call last):\n"
    '  File "/lexicon/reproduce.py", line 2, in <module>\n'
    "    from lexicon.config import Config\n"
    "ImportError: cannot import name 'Config' from 'lexicon.config' "
    "(/lexicon/lexicon/config.py)\n"
)
ATTRIBUTE = "AttributeError: 'ConfigResolver' object has no attribute 'get'\n"


def forbidden(line=144, query=""):
    return FORBIDDEN.format(line=line, query=query)


def steps(*outputs: str | None) -> list[dict]:
    """Command steps with these outputs: an output is an error, None a success."""
    return [
        {
            "position": i,
            "kind": "command",
            "output": output or "ok",
            "result": "error" if output else "success",
        }
        for i, output in enumerate(outputs)
    ]


def test_the_key_line_is_a_tracebacks_last_exception():
    error = extract_error(steps(forbidden())[0])

    assert error.error_type == "requests.exceptions.HTTPError"
    assert error.line.startswith("requests.exceptions.HTTPError: 403 Client Error")


def test_a_not_found_line_is_a_key_line():
    error = extract_error(steps("Directory src not found\n")[0])

    assert (error.error_type, error.line) == (NOT_FOUND, "Directory src not found")


def test_successes_edits_and_errors_without_a_key_line_are_skipped():
    success, plain_error = steps(None, "something went wrong")
    edit = {**steps(forbidden())[0], "kind": "edit"}

    assert [extract_error(s) for s in (success, plain_error, edit)] == [None, None, None]


def test_an_error_and_two_repeats_are_a_cascade_with_successes_between():
    run = steps(
        forbidden(query="?domain=example.com"),
        None,
        IMPORT,
        None,
        forbidden(line=145),
        ATTRIBUTE,
        forbidden(line=145),
    )

    assert detect_error_cascades(run) == [
        (
            ERROR_CASCADE,
            [0, 4, 6],
            "The error first seen at Step 1 came back at Steps 5 and 7: "
            "requests.exceptions.HTTPError: 403 Client Error: Forbidden for url: "
            "https://api.memset.com/v1/json/…",
        )
    ]


def test_one_repeat_is_not_a_cascade():
    assert find_cascades(steps(IMPORT, forbidden(), IMPORT)) == []


def test_different_errors_of_one_type_are_not_chained():
    # All "not found", but about different things: their similarity is low.
    run = steps(
        "Directory src not found",
        "File lexicon/providers/memset.py not found",
        "Pattern test_login not found",
    )

    assert find_cascades(run) == []


def test_similar_text_of_a_different_type_is_not_chained():
    attribute = "AttributeError: cannot import name 'Config' from 'lexicon.config'"

    assert find_cascades(steps(IMPORT, attribute, IMPORT)) == []


def test_each_error_joins_the_chain_of_its_own_first_failure():
    run = steps(IMPORT, forbidden(), IMPORT, forbidden(), IMPORT, forbidden())

    assert [c.step_positions for c in find_cascades(run)] == [[0, 2, 4], [1, 3, 5]]


def test_the_same_sentence_about_different_names_is_not_chained():
    # Similar text (cosine above the threshold), but three different missing modules.
    modules = [
        f"ModuleNotFoundError: No module named '{name}'" for name in ("numpy", "pandas", "scipy")
    ]
    attributes = [
        f"AttributeError: 'ConfigResolver' object has no attribute '{name}'"
        for name in ("get", "set", "resolve")
    ]

    assert find_cascades(steps(*modules)) == []
    assert find_cascades(steps(*attributes)) == []


def test_pytest_failures_are_key_error_lines():
    report = (
        "E       AssertionError: assert 0 == 1\n"
        "tests/test_slider.py:12: AssertionError\n"
        "=========================== short test summary info ===========================\n"
        "FAILED tests/test_slider.py::test_invalid_range - AssertionError: assert 0 == 1\n"
        "========================= 1 failed, 7 passed in 0.31s =========================\n"
    )
    other_test = report.replace("test_invalid_range", "test_value")

    error = extract_error(steps(report)[0])
    assert error.error_type == "AssertionError"
    assert error.line.startswith("FAILED tests/test_slider.py::test_invalid_range")
    assert extract_error(steps("E   ValueError: bad value\n")[0]).error_type == "ValueError"
    # The same failed test three times is a cascade; another test failing isn't part of it.
    assert [c.step_positions for c in find_cascades(steps(report, other_test, report, report))] == [
        [0, 2, 3]
    ]


def test_error_alone_and_unittests_summary_are_no_key_error_lines():
    assert extract_error(steps("Error: boom\n")[0]) is None
    assert extract_error(steps("Ran 3 tests in 0.1s\n\nFAILED (errors=1)\n")[0]) is None


def test_a_long_chain_lists_five_repeats_and_counts_the_rest():
    [cascade] = find_cascades(steps(*[IMPORT] * 9))

    assert "came back at Steps 2, 3, 4, 5, 6 and 3 more: ImportError" in cascade.summary
    assert cascade.step_positions == list(range(9))


def http(status: str, path: str = "dns.zone_domain_info", query: str = "") -> str:
    return (
        f"requests.exceptions.HTTPError: {status} for url: "
        f"https://api.memset.com/v1/json/{path}{query}\n"
    )


def test_identity_fields_tell_apart_errors_with_similar_text():
    # Each pair is similar text about a different thing: a status, an endpoint, a path, a
    # quoted name after an apostrophe, or the function that raised it.
    def raised_in(function):
        return (
            f'  File "/a/{function}.py", line 3, in {function}\n'
            "IndexError: list index out of range\n"
        )

    pairs = [
        (http("403 Client Error: Forbidden"), http("404 Client Error: Not Found")),
        (
            http("403 Client Error: Forbidden"),
            http("403 Client Error: Forbidden", "dns.zone_delete"),
        ),
        (
            "FileNotFoundError: No such file or directory: src/config-alpha.json",
            "FileNotFoundError: No such file or directory: src/config-beta.json",
        ),
        ("ValueError: can't convert 'abc' to int", "ValueError: can't convert 'xyz' to int"),
        ("Error: File name pkg/run.py not found.", "Error: File name pkg/hook.py not found."),
        (raised_in("load"), raised_in("save")),
    ]

    for first, other in pairs:
        assert find_cascades(steps(first, other, other)) == [], first


def test_volatile_parts_and_a_query_string_are_still_one_error():
    query = http("403 Client Error: Forbidden", query="?domain=example.com")
    plain = http("403 Client Error: Forbidden")
    temp = [f"OSError: cannot open '/tmp/{name}/out.json'" for name in ("tmpa1", "tmpz9", "tmpq4")]

    assert [c.step_positions for c in find_cascades(steps(query, plain, plain))] == [[0, 1, 2]]
    assert [c.step_positions for c in find_cascades(steps(*temp))] == [[0, 1, 2]]


def test_an_error_with_no_identity_is_never_chained():
    assert find_cascades(steps(*["E   AssertionError: assert 3 == 4"] * 3)) == []


def test_an_error_named_only_by_the_frame_that_raised_it_must_repeat_word_for_word():
    # One test function fails its asserts for different reasons, and a bare type says nothing.
    def raised(line):
        return f'  File "/a/test_x.py", line 13, in test_x\n{line}\n'

    same, other, bare = (
        raised("AssertionError: assert 3 == 4"),
        raised("AssertionError: assert 3 == 5"),
        raised("AssertionError"),
    )

    assert [c.step_positions for c in find_cascades(steps(same, same, same))] == [[0, 1, 2]]
    assert find_cascades(steps(same, other, other)) == []
    assert find_cascades(steps(bare, bare, bare)) == []


def test_terminal_colours_and_windows_line_ends_are_read():
    coloured = "\x1b[31mFAILED\x1b[0m tests/a.py::test_b - AssertionError: x\r\n"

    error = extract_error(steps(coloured)[0])
    assert (error.error_type, error.line) == (
        "AssertionError",
        "FAILED tests/a.py::test_b - AssertionError: x",
    )


def test_the_last_failed_test_and_a_collection_error_are_key_error_lines():
    two_failed = "FAILED tests/a.py::test_one - ValueError: x\nFAILED tests/a.py::test_two\n"
    collection = "ERROR tests/test_a.py - ModuleNotFoundError: No module named 'b'\n"

    assert extract_error(steps(two_failed)[0]).line == "FAILED tests/a.py::test_two"
    assert extract_error(steps(collection)[0]).error_type == "ModuleNotFoundError"
    assert extract_error(steps("ERROR setup.py - something broke\n")[0]) is None
    assert extract_error(steps("onExit\n")[0]) is None


def test_exactly_five_repeats_are_all_listed():
    [cascade] = find_cascades(steps(*[IMPORT] * 6))

    assert "came back at Steps 2, 3, 4, 5 and 6: ImportError" in cascade.summary


def test_long_lines_and_many_lines_are_read_quickly():
    # Each would make a pattern that can start inside a long token, or cross blank lines,
    # take seconds.
    n = 50_000
    outputs = [
        f"ValueError: a{' ' * n}x",
        f"not found{' ' * n}x",
        f"FAILED a.py::t - {' ' * n}x",
        f"AssertionError: assert '{'ab' * n}' == 'x'",
        f"{'a' * 2 * n} not found",
        f"{'a' * 2 * n}: command not found",
        f"ValueError: bad slug {'ab-' * n}",
        f"FAILED {'::' * n} x",
        f"ERROR {'test.py' * n} x",
        "ValueError: x\n" + "\n" * 2 * n,
        "ValueError: x\n" + " \n" * n,
    ]

    for output in outputs:
        start = time.perf_counter()
        extract_error(steps(output)[0])
        assert time.perf_counter() - start < 0.1, output[:40]
