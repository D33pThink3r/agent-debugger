"""The path not found detector (#24, flags.py), on hand-made steps, and through the flag
and outcome endpoints with the database faked."""

import pytest

import db
from conftest import client, stored_run
from flags import (
    PATH_NOT_FOUND,
    Finding,
    detect_paths_not_found,
    find_flags,
    path_arguments,
)
from parse import get_kind


def recorded(*records: tuple[str, str | None]) -> list[dict]:
    """Steps with these commands and outputs, as the detectors get them."""
    return [
        {
            "position": position,
            "kind": get_kind(command),
            "command": command,
            "output": output,
            "result": None,
        }
        for position, (command, output) in enumerate(records)
    ]


def paths_not_found(steps: list[dict], task: str = "") -> list[Finding]:
    return [f for f in find_flags(steps, task) if f.detector == PATH_NOT_FOUND]


def test_opening_a_file_no_output_showed_is_flagged_with_the_tool_error():
    steps = recorded(
        ("ls", "README.md\nsetup.py\nwidgets"),
        (
            "open src/widget.py",
            "awk: cannot open src/widget.py (No such file or directory)\n"
            "File src/widget.py not found",
        ),
    )

    assert paths_not_found(steps) == [
        Finding(
            PATH_NOT_FOUND,
            [1],
            "Step 2 used the path `src/widget.py`, which no earlier output showed, and the "
            "tool reported it doesn't exist: File src/widget.py not found",
        )
    ]


def test_a_path_an_earlier_ls_showed_is_not_flagged():
    steps = recorded(
        ("ls src", "widget.py\n__init__.py"),
        ("cd /repo && ls", "README.md"),
        ("cat widget.py", "cat: widget.py: No such file or directory"),
    )

    assert paths_not_found(steps) == []


def test_a_path_an_earlier_file_header_showed_is_not_flagged():
    # The header names the longer path; it ends with the path the later step used.
    steps = recorded(
        ("open src/widget.py", "[File: /repo/src/widget.py (120 lines total)]\n1:import os"),
        ("cd /tmp", ""),
        ("open src/widget.py", "File src/widget.py not found"),
    )

    assert paths_not_found(steps) == []


def test_a_file_the_run_created_is_not_flagged():
    # create's output was not recorded, so only the create command says the file was made.
    steps = recorded(
        ("create reproduce.py", None),
        ("cd /tmp && python reproduce.py",
         "python: can't open file '/tmp/reproduce.py': [Errno 2] No such file or directory"),
    )

    assert paths_not_found(steps) == []


def test_a_file_an_applied_edit_showed_is_not_flagged():
    steps = recorded(
        ("edit 1:1\nprint(1)\nend_of_edit",
         "[File: /repo/check.py (1 lines total)]\n1:print(1)\nFile updated."),
        ("python /elsewhere/check.py",
         "python: can't open file '/elsewhere/check.py': [Errno 2] No such file or directory"),
    )

    # /elsewhere/check.py isn't the file the header showed: only check.py is.
    assert [f.step_positions for f in paths_not_found(steps)] == [[1]]
    steps[1]["command"] = "python check.py"
    assert paths_not_found(steps) == []


def test_a_search_with_no_matches_is_not_a_missing_path():
    steps = recorded(
        ('search_dir "parse_widget" src', 'No matches found for "parse_widget" in /repo/src'),
        ('find_file "widget_v2.py"', 'No matches found for "widget_v2.py" in /repo'),
    )

    assert paths_not_found(steps) == []


def test_a_command_split_at_double_ampersand_with_quotes_checks_its_right_part():
    steps = recorded(
        (
            'cd "/repo/my app" && python "check widget.py" 2>&1 | tail -n 5',
            "python: can't open file '/repo/my app/check widget.py': "
            "[Errno 2] No such file or directory",
        ),
    )

    (finding,) = paths_not_found(steps)

    assert finding.summary.startswith("Step 1 used the path `check widget.py`,")
    assert path_arguments(steps[0]) == ["/repo/my app", "check widget.py"]


def test_a_command_shlex_cannot_read_falls_back_to_whitespace():
    steps = recorded(
        ("cat notes.txt; echo 'unclosed", "cat: notes.txt: No such file or directory"),
    )

    assert path_arguments(steps[0]) == ["notes.txt", "unclosed"]
    assert [f.step_positions for f in paths_not_found(steps)] == [[0]]


def test_a_file_written_by_a_redirect_is_not_an_argument():
    step = recorded(("python check.py > out.txt 2>&1", None))[0]

    assert path_arguments(step) == ["check.py"]


def test_two_steps_trying_the_same_missing_path_are_one_finding():
    steps = recorded(
        ("cd /repo/lib", "bash: cd: /repo/lib: No such file or directory"),
        ("ls", "README.md\nsrc"),
        ("cd /repo/lib/", "/bin/bash: line 1: cd: /repo/lib/: No such file or directory"),
        ('find_file "x.py" /repo/missing', "Directory /repo/missing not found"),
    )

    assert paths_not_found(steps) == [
        Finding(
            PATH_NOT_FOUND,
            [0, 2],
            "Steps 1 and 3 used the path `/repo/lib`, which no earlier output showed, and "
            "the tool reported it doesn't exist: bash: cd: /repo/lib: No such file or "
            "directory",
        ),
        Finding(
            PATH_NOT_FOUND,
            [3],
            "Step 4 used the path `/repo/missing`, which no earlier output showed, and the "
            "tool reported it doesn't exist: Directory /repo/missing not found",
        ),
    ]


def test_a_path_the_task_names_is_not_flagged():
    steps = recorded(("find_file \"memset.py\" lexicon/providers",
                      "Directory lexicon/providers not found"))
    task = "The memset provider in lexicon/providers/memset.py ignores the TTL."

    assert detect_paths_not_found(steps, task) == []
    assert paths_not_found(steps, task) == []
    # Without the task the same step is flagged: the task is what made it known.
    assert [f.step_positions for f in paths_not_found(steps)] == [[0]]


def test_a_path_inside_a_longer_name_does_not_count_as_shown():
    steps = recorded(
        ("ls", "mysrc\nsrc.py\nREADME.md"),
        ("search_dir foo src", "Directory src not found"),
    )

    assert [f.step_positions for f in paths_not_found(steps)] == [[1]]


def test_a_path_that_was_shown_before_its_second_try_ends_the_finding_there():
    steps = recorded(
        ("open docs/notes.md", "File docs/notes.md not found"),
        ("create docs/notes.md", "[File: /repo/docs/notes.md (1 lines total)]"),
        ("cd / && open docs/notes.md", "File docs/notes.md not found"),
    )

    assert [f.step_positions for f in paths_not_found(steps)] == [[0]]


def test_a_long_error_line_is_cut_to_100_characters():
    path = "a/" + "b" * 120 + ".py"
    steps = recorded((f"open {path}", f"File {path} not found"))

    (finding,) = paths_not_found(steps)

    error = finding.summary.split("doesn't exist: ")[1]
    assert len(error) == 100 and error.endswith("…")


def test_paths_missing_in_the_same_steps_share_one_finding():
    # The flags table keeps one flag per detector and steps: two findings would collide.
    steps = recorded(
        (
            "cat a.txt b.txt",
            "cat: a.txt: No such file or directory\ncat: b.txt: No such file or directory",
        ),
        ("cat c.txt", "cat: c.txt: No such file or directory"),
    )

    assert paths_not_found(steps) == [
        Finding(
            PATH_NOT_FOUND,
            [0],
            "Step 1 used the paths `a.txt` and `b.txt`, which no earlier output showed, and "
            "the tool reported they don't exist: cat: a.txt: No such file or directory",
        ),
        Finding(
            PATH_NOT_FOUND,
            [1],
            "Step 2 used the path `c.txt`, which no earlier output showed, and the tool "
            "reported it doesn't exist: cat: c.txt: No such file or directory",
        ),
    ]


def test_a_file_the_shell_wrote_or_made_is_not_flagged():
    steps = recorded(
        ("cat > repro.py << 'EOF'\nprint(1)\nEOF", ""),
        ("touch notes.txt && mkdir -p out/logs", ""),
        ("cp setup.py backup/setup.py", ""),
        ("cd /repo && python repro.py",
         "python: can't open file '/repo/repro.py': [Errno 2] No such file or directory"),
        ("cat notes.txt", "cat: notes.txt: No such file or directory"),
        ("ls out/logs", "ls: cannot access 'out/logs': No such file or directory"),
        ("cat backup/setup.py", "cat: backup/setup.py: No such file or directory"),
    )

    assert paths_not_found(steps) == []


@pytest.mark.parametrize(
    "making, path",
    [("mv old.py new.py", "new.py"), ("echo started >> run.log", "run.log")],
)
def test_mv_and_an_appending_redirect_count_as_made(making, path):
    steps = recorded(
        (making, ""),
        (f"cd /tmp && cat {path}", f"cat: {path}: No such file or directory"),
    )

    assert paths_not_found(steps) == []


def test_each_line_of_a_command_is_its_own_command():
    # setup.py is cat's argument on the next line, not a path mkdir made.
    steps = recorded(
        ("mkdir out\ncat setup.py", ""),
        ("cat setup.py", "cat: setup.py: No such file or directory"),
    )

    assert path_arguments(steps[0]) == ["out", "setup.py"]
    assert [f.step_positions for f in paths_not_found(steps)] == [[1]]


def test_a_here_document_body_is_no_command():
    # The body's "cp a.py b.py" is the file's text: it neither names nor makes b.py.
    steps = recorded(
        ("cat > notes.md << 'EOF'\ncp a.py b.py\nEOF\nls docs", ""),
        ("python b.py",
         "python: can't open file '/repo/b.py': [Errno 2] No such file or directory"),
    )

    assert path_arguments(steps[0]) == ["docs"]
    assert [f.step_positions for f in paths_not_found(steps)] == [[1]]


def test_a_missing_source_of_cp_is_not_counted_as_made():
    steps = recorded(
        ("cp conf.ini conf.bak", "cp: cannot stat 'conf.ini': No such file or directory"),
        ("cat conf.ini", "cat: conf.ini: No such file or directory"),
    )

    assert [f.step_positions for f in paths_not_found(steps)] == [[0, 1]]


def test_files_of_the_same_name_in_other_folders_are_other_paths():
    steps = recorded(
        ("cat __init__.py", "cat: __init__.py: No such file or directory"),
        ("cat pkg_a/__init__.py", "cat: pkg_a/__init__.py: No such file or directory"),
        ("cat pkg_b/__init__.py", "cat: pkg_b/__init__.py: No such file or directory"),
    )

    assert [f.summary.split("`")[1] for f in paths_not_found(steps)] == [
        "__init__.py",
        "pkg_a/__init__.py",
        "pkg_b/__init__.py",
    ]


def test_a_made_file_does_not_hide_one_of_the_same_name_elsewhere():
    steps = recorded(
        ("create tests/conftest.py", None),
        ("cat src/conftest.py", "cat: src/conftest.py: No such file or directory"),
    )

    assert [f.step_positions for f in paths_not_found(steps)] == [[1]]


def test_a_file_a_listing_of_its_folder_printed_is_not_flagged():
    steps = recorded(
        ("ls -la src/", "total 8\nwidget.py\n__init__.py"),
        ("cd /tmp && cat src/widget.py", "cat: src/widget.py: No such file or directory"),
    )

    assert paths_not_found(steps) == []


@pytest.mark.parametrize("listing", ["ls lib", "ls"])
def test_a_listing_of_another_folder_or_of_none_does_not_show_the_file(listing):
    steps = recorded(
        (listing, "widget_tests\nwidget.py"),
        ("cat src/widget.py", "cat: src/widget.py: No such file or directory"),
    )

    assert [f.step_positions for f in paths_not_found(steps)] == [[1]]


@pytest.mark.parametrize(
    "command, error",
    [
        ("head -n 50 src/a.py", "head: cannot open 'src/a.py' for reading"),
        ("tail src/a.py", "tail: cannot open 'src/a.py' for reading"),
        ("rm src/a.py", "rm: cannot remove 'src/a.py'"),
        ("touch src/a.py", "touch: cannot touch 'src/a.py'"),
        ("mkdir src/a.py", "mkdir: cannot create directory 'src/a.py'"),
    ],
)
def test_shell_tools_reporting_a_missing_path_with_a_verb_are_read(command, error):
    output = error + ": No such file or directory"

    (finding,) = paths_not_found(recorded((command, output)))

    assert finding.summary.split("`")[1] == "src/a.py"


def test_three_consecutive_tries_of_a_path_name_a_range_as_the_timeline_does():
    steps = recorded(*[("open src/a.py", "File src/a.py not found")] * 3)

    (finding,) = paths_not_found(steps)

    assert finding.summary.startswith("Steps 1 to 3 used the path `src/a.py`,")


def test_one_path_written_two_ways_is_one_finding():
    steps = recorded(
        ("cat x.py", "cat: x.py: No such file or directory"),
        ("cat /repo/x.py", "cat: /repo/x.py: No such file or directory"),
    )

    assert [f.step_positions for f in paths_not_found(steps)] == [[0, 1]]


def test_a_very_long_line_is_not_read_as_an_error():
    path = "x" * 1200
    steps = recorded((f"cat {path}", f"cat: {path}: No such file or directory"))

    assert paths_not_found(steps) == []


def missing_folders(*folders: str) -> list[dict]:
    """Steps that each search a folder SWE-agent reports missing."""
    return recorded(
        *((f'search_dir "form" {folder}', f"Directory {folder} not found") for folder in folders)
    )


def test_up_to_three_missing_paths_are_one_finding_each():
    steps = missing_folders("app/emails", "app/utils", "app/models")

    assert [f.step_positions for f in paths_not_found(steps)] == [[0], [1], [2]]


def test_more_than_three_missing_paths_are_one_finding_for_all():
    steps = missing_folders("app/emails", "app/utils", "app/models", "app/utils", "app/history")

    assert paths_not_found(steps) == [
        Finding(
            PATH_NOT_FOUND,
            [0, 1, 2, 3, 4],
            "Steps 1 to 5 used 4 paths that no earlier output showed, and the tool reported "
            "each missing (first: `app/emails`, `app/utils`, `app/models`)",
        )
    ]


def test_more_than_three_missing_paths_with_gaps_list_their_steps():
    folders = [f"app/f{i}" for i in range(7)]
    steps = recorded(
        *(
            record
            for folder in folders
            for record in (
                (f'search_dir "form" {folder}', f"Directory {folder} not found"),
                ("ls", "README.md"),
            )
        )
    )

    (finding,) = paths_not_found(steps)

    assert finding.step_positions == [0, 2, 4, 6, 8, 10, 12]
    assert finding.summary == (
        "Steps 1, 3, 5, 7, 9 and 2 more used 7 paths that no earlier output showed, and the "
        "tool reported each missing (first: `app/f0`, `app/f1`, `app/f2`)"
    )


def test_edits_and_messages_name_no_path():
    steps = recorded(("edit 3:4\nx = 1\nend_of_edit", "File x not found"), (None, None))

    assert [path_arguments(step) for step in steps] == [[], []]


# A stored run whose task names lib/ but not docs/: both are tried and reported missing.
TASK_NAMING_LIB = "Importing from lib/loader.py fails on Windows."
STEPS_TRYING_PATHS = [
    {"position": 0, "kind": "command", "text": "", "command": "cd lib",
     "output": "bash: cd: lib: No such file or directory", "is_error": None},
    {"position": 1, "kind": "command", "text": "", "command": "cat docs/usage.md",
     "output": "cat: docs/usage.md: No such file or directory", "is_error": None},
]


def test_the_outcome_and_the_flags_list_give_the_same_path_flags(database, monkeypatch):
    database["runs"][7] = stored_run(
        7, exit_status="submitted", generated_patch=None, task=TASK_NAMING_LIB
    )
    database["steps"][7] = [dict(s) for s in STEPS_TRYING_PATHS]
    # The fake db.get_run gives every run the same task; this run's is its own.
    monkeypatch.setattr(
        db,
        "get_run",
        lambda run_id: {
            **database["runs"][run_id],
            "steps": [dict(s) for s in database["steps"][run_id]],
        },
    )

    evidence = client.get("/api/runs/7/outcome").json()["summary"]["evidence"]
    saved_by_outcome = [f["summary"] for f in database["flags"][7]]
    listed = client.get("/api/runs/7/flags").json()

    expected = (
        "Step 2 used the path `docs/usage.md`, which no earlier output showed, and the tool "
        "reported it doesn't exist: cat: docs/usage.md: No such file or directory"
    )
    assert [f["summary"] for f in listed if f["detector"] == PATH_NOT_FOUND] == [expected]
    assert saved_by_outcome == [expected]
    assert [line["text"] for line in evidence] == ["Failure flag: " + expected]
