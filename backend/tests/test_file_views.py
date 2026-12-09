"""The backend copy of the file-state rules (#16): the same cases as
frontend/test/fileState.test.ts, so the two stay in step."""

import pytest

from file_views import ALL_FILES, command_changes, parse_file_views

PATH = "/repo/app.py"


def test_parse_file_views_reads_the_header_and_numbered_lines():
    output = "\n".join(
        [
            "[File: /repo/app.py (5 lines total)]",
            "(1 more lines above)",
            "2:import os\r",
            "3:",
            "(2 more lines below)",
            "some other text",
            "4:not part of a view",
        ]
    )
    [view] = parse_file_views(output)
    assert view.path == PATH
    assert view.total == 5
    assert view.lines == {2: "import os", 3: ""}


@pytest.mark.parametrize(
    "command",
    [
        "sed -i 's/a/b/' app.py",
        "sed -Ei 's/a/b/' app.py",
        "sed --in-place 's/a/b/' app.py",
        "perl -pi -e 's/a/b/' app.py",
        "sed -i 's/a/b/' app.py; echo done",
        "cd /repo && sed -i 's/a/b/' ./app.py",
        "sed -i 's/a/b/' ../app.py",
        "rm app.py",
        "echo x > app.py",
        "echo x >> app.py",
        "echo x 1> app.py",
        "echo x &> app.py",
        "git checkout app.py",
        "FOO=1 sed -i 's/a/b/' app.py",
        "sudo -u bob rm app.py",
        "env FOO=1 rm app.py",
        "cat <<EOF > app.py\nprint(1)\nEOF",
        "black app.py",
        "ruff check --fix app.py",
        "python -m isort app.py",
        "dos2unix app.py",
    ],
)
def test_commands_that_change_the_named_file(command: str):
    assert command_changes(command, [PATH]) == {PATH}


def test_every_seen_file_with_the_name_and_names_without_a_dot():
    paths = ["/repo/a/__init__.py", "/repo/b/__init__.py", "/repo/Makefile"]
    assert command_changes("sed -i 's/x/y/' __init__.py", paths) == set(paths[:2])
    assert command_changes("rm Makefile", paths) == {"/repo/Makefile"}


@pytest.mark.parametrize(
    "command",
    [
        "git stash",
        "git reset --hard",
        "git checkout .",
        "patch -p1 < fix.diff",
        "sed -i 's/a/b/' *.py",
        "find . -name '*.py' | xargs sed -i 's/a/b/'",
        "find . -name '*.py' | xargs -n 1 sed -i 's/a/b/'",
        "black .",
        "python3 -m black src",
    ],
)
def test_commands_that_may_change_every_file(command: str):
    assert command_changes(command, [PATH]) is ALL_FILES


@pytest.mark.parametrize(
    "command",
    [
        "cat patch.py",
        'grep -rn "mock.patch" .',
        "pytest -k patch",
        "git stash list",
        "git stash show",
        "grep 'rm ' app.py",
        "python app.py 2>&1",
        "python app.py > out.txt",
        "ls -la",
        "sudo -u bob python app.py",
        "cat <<EOF > notes.txt\nrm app.py\ngit reset --hard\nEOF",
    ],
)
def test_commands_that_change_no_seen_file(command: str):
    assert command_changes(command, [PATH]) == set()
