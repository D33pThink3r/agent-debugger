import re

SYNTAX_ERROR = "Your proposed edit has introduced new syntax error(s)"

# With MULTILINE, ^ and $ match at the start and end of every line. "not found" only
# counts in such a line, because search results can contain those words in code.
# "No such file or directory" counts only as a tool reports it, at the end of a line
# ("cat: a.py: No such file or directory", "awk: cannot open a.py (No such file or
# directory)"), so a file shown by open or cat that mentions it isn't an error.
NO_SUCH_FILE = r"(?:: |\()No such file or directory\)?$"
# Keep in sync with KEY_LINE_KINDS and TOOL_ERROR_PATTERNS in frontend/src/aenDetails.ts:
# they mark the line that made a step an error.
FUNCTION_CALL_ERROR = re.compile(
    r"^Usage: |^Error: |^No matches found"
    r"|^(?:File|Directory) .*not found$"
    r"|" + NO_SUCH_FILE,
    re.MULTILINE,
)
COMMAND_ERROR = re.compile(
    r"^Usage: |^Error: |^ERROR: "
    r"|Traceback \(most recent call last\)"
    r"|command not found"
    r"|" + NO_SUCH_FILE,
    re.MULTILINE,
)


def get_result(kind: str, output: str | None, is_error: bool | None = None) -> str:
    """Return a step's result: "success", "error" or, if the output can't tell, "unknown".

    is_error is what the source said about the step (steps.is_error), or None if it doesn't
    say, like nebius. When it says, it wins over the output's rules: an error is an error,
    and a function call it didn't mark is a success, even if its output (a file, say) holds
    a line like "Error: ". A command it didn't mark still goes through the rules below,
    because a command can print an error and still exit with 0 (a pipe, say).
    """
    if is_error is True:
        return "error"
    if is_error is False and kind == "function_call":
        return "success"
    if output is None:
        return "unknown"
    if kind == "edit":
        if SYNTAX_ERROR in output:
            return "error"
        return "success" if "File updated" in output else "unknown"
    if kind == "function_call":
        return "error" if FUNCTION_CALL_ERROR.search(output) else "success"
    if kind == "command":
        # A normal-looking output can still be wrong, so a command is never a "success".
        return "error" if COMMAND_ERROR.search(output) else "unknown"
    return "unknown"
