"""strip_nul_json (db.py): NUL characters are removed from every string in JSON data, keys
included, so the data can be stored in a jsonb column, which rejects \\u0000."""

import db


def test_strip_nul_json_removes_nul_from_nested_strings_and_keys():
    phases = [
        {
            "summary": "Read\x00 the code",
            "files": ["src/\x00a.py", "b.py"],
            "meta": {"k\x00ey": {"deep": ["x\x00", 1, None, True]}},
        }
    ]

    assert db.strip_nul_json(phases) == [
        {
            "summary": "Read the code",
            "files": ["src/a.py", "b.py"],
            "meta": {"key": {"deep": ["x", 1, None, True]}},
        }
    ]


def test_strip_nul_json_keeps_numbers_and_leaves_the_input_alone():
    original = {"n": 3, "s": "a\x00b"}

    assert db.strip_nul_json(original) == {"n": 3, "s": "ab"}
    assert original == {"n": 3, "s": "a\x00b"}
