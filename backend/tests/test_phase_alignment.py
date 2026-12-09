"""The alignment of two runs' phases (#63): phases_match and compare_phases in align.py."""

import pytest

from align import compare_phases, phases_match, same_file


def phase(kind: str, *files: str) -> dict:
    """A phase as phases.check_phases gives it, with only the fields the alignment reads."""
    return {"kind": kind, "files": list(files)}


def row(a: int | None, b: int | None, match: str) -> dict:
    """One pair of GET /api/runs/compare/phases."""
    return {"a": a, "b": b, "match": match}


def test_same_kind_with_a_shared_file_matches():
    assert phases_match(phase("change", "a.py", "b.py"), phase("change", "b.py"))


def test_same_kind_without_a_shared_file_does_not_match():
    assert not phases_match(phase("change", "a.py"), phase("change", "b.py"))


def test_different_kinds_do_not_match_even_with_a_shared_file():
    assert not phases_match(phase("explore", "a.py"), phase("change", "a.py"))


def test_kind_alone_decides_when_a_phase_has_no_files():
    assert phases_match(phase("verify"), phase("verify"))
    assert phases_match(phase("verify"), phase("verify", "tests/test_a.py"))
    assert not phases_match(phase("verify"), phase("wrap_up"))


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("astropy/io/fits.py", "astropy/io/fits.py"),
        ("/testbed/astropy/io/fits.py", "astropy/io/fits.py"),
        ("./astropy/io/fits.py", "astropy//io/fits.py"),
        ("fits.py", "/testbed/astropy/io/fits.py"),
    ],
)
def test_the_same_file_written_two_ways_is_the_same_file(a, b):
    assert same_file(a, b)
    assert same_file(b, a)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("astropy/io/fits.py", "astropy/io/ascii.py"),
        ("s.py", "astropy/io/fits.py"),  # whole parts only
        ("io/fits.py", "astropy/other/fits.py"),
        ("", "fits.py"),
    ],
)
def test_different_files_are_not_the_same_file(a, b):
    assert not same_file(a, b)


def test_phases_match_on_a_file_written_from_another_root():
    assert phases_match(
        phase("change", "/testbed/astropy/io/fits.py"),
        phase("change", "astropy/io/fits.py"),
    )


def test_runs_with_matching_phases_have_no_first_divergence():
    a = [phase("explore", "a.py"), phase("change", "a.py"), phase("verify")]
    b = [phase("explore", "a.py", "b.py"), phase("change", "a.py"), phase("verify")]
    assert compare_phases(a, b) == {
        "pairs": [row(0, 0, "same"), row(1, 1, "same"), row(2, 2, "same")],
        "first_divergence": None,
    }


def test_a_phase_that_does_not_match_is_different_and_the_first_divergence():
    a = [phase("explore", "a.py"), phase("change", "a.py"), phase("verify")]
    b = [phase("explore", "a.py"), phase("change", "b.py"), phase("verify")]
    assert compare_phases(a, b) == {
        "pairs": [row(0, 0, "same"), row(1, 1, "different"), row(2, 2, "same")],
        "first_divergence": 1,
    }


def test_an_extra_phase_is_only_in_its_run():
    a = [phase("explore"), phase("reproduce"), phase("change", "a.py")]
    b = [phase("explore"), phase("change", "a.py")]
    assert compare_phases(a, b)["pairs"] == [
        row(0, 0, "same"),
        row(1, None, "only_a"),
        row(2, 1, "same"),
    ]
    assert compare_phases(b, a)["pairs"] == [
        row(0, 0, "same"),
        row(None, 1, "only_b"),
        row(1, 2, "same"),
    ]


def test_leftover_phases_pair_up_as_different_then_the_rest_is_only_in_one_run():
    a = [phase("explore"), phase("change", "a.py"), phase("verify"), phase("wrap_up")]
    b = [phase("explore"), phase("change", "b.py")]
    assert compare_phases(a, b)["pairs"] == [
        row(0, 0, "same"),
        row(1, 1, "different"),
        row(2, None, "only_a"),
        row(3, None, "only_a"),
    ]


def test_matching_is_not_an_equality_and_still_finds_the_most_pairs():
    # b's phase 0 matches a's 0 (x.py) and a's 1 (y.py), and a's 0 and 1 don't match each
    # other. The most pairs is two: a0 with b0, a1 with b1.
    a = [phase("change", "x.py"), phase("change", "y.py")]
    b = [phase("change", "x.py", "y.py"), phase("change", "y.py")]
    assert compare_phases(a, b)["pairs"] == [row(0, 0, "same"), row(1, 1, "same")]


def test_runs_without_phases():
    assert compare_phases([], []) == {"pairs": [], "first_divergence": None}
    assert compare_phases([phase("explore")], []) == {
        "pairs": [row(0, None, "only_a")],
        "first_divergence": 0,
    }
