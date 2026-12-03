import re

SYNTAX_ERROR = "Your proposed edit has introduced new syntax error(s)"

# With MULTILINE, ^ and $ match at the start and end of every line. "not found" only
# counts in such a line, because search results can contain those words in code.
# Keep in sync with the error patterns in KEY_LINE_KINDS in frontend/src/aenDetails.ts:
# they mark the line that made a function call an error.
FUNCTION_CALL_ERROR = re.compile(
    r"^Usage: |^Error: |^No matches found"
    r"|^(?:File|Directory) .*not found$"
    r"|No such file or directory",
    re.MULTILINE,
)
COMMAND_ERROR = re.compile(
    r"^Usage: |^Error: |^ERROR: "
    r"|Traceback \(most recent call last\)"
    r"|command not found"
    r"|No such file or directory",
    re.MULTILINE,
)


def get_result(kind: str, output: str | None) -> str:
    """Return a step's result: "success", "error" or, if the output can't tell, "unknown"."""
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
