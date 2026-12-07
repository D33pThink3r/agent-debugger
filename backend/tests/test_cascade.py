"""The error cascade detector (#26): key error extraction, and chains matched by TF-IDF."""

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
