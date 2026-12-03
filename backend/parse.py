import re

CODE_BLOCK = re.compile(r"```[^\n]*\n(.*?)\n?```", re.DOTALL)
FOOTER = re.compile(
    r"\n?\(Open file: [^\n]*\)\s*\(Current directory: [^\n]*\)\s*bash-\$\s*$"
)

# The characters JavaScript's trim() removes. Python's str.strip() differs: it keeps "\ufeff"
# (a byte order mark) and also removes "\x1c" to "\x1f" and "\x85".
JS_WHITESPACE = (
    "\t\n\v\f\r \xa0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000\ufeff"
)

# The kind of a step without a command: the AI only printed text.
MESSAGE_KIND = "message"

# Keep in sync with PARAMS in frontend/src/functionCall.ts: the popup names each tool's arguments.
FUNCTION_CALLS = {
    "open",
    "goto",
    "scroll_up",
    "scroll_down",
    "search_dir",
    "search_file",
    "find_file",
    "create",
    "submit",
}


def get_command(text: str) -> str | None:
    """Return the last code block in the text, or None if there is none."""
    blocks = CODE_BLOCK.findall(text)
    if not blocks:
        return None
    return blocks[-1]


def get_kind(command: str | None) -> str:
    """Choose the step kind from the first word of the command."""
    if command is None:
        return MESSAGE_KIND
    words = command.split()
    if words and words[0] == "edit":
        return "edit"
    if words and words[0] in FUNCTION_CALLS:
        return "function_call"
    return "command"


def get_task(entries: list[dict]) -> str:
    """Return the issue text the agent was given: the second entry of a nebius run."""
    return entries[1]["text"]


def get_task_title(task: str) -> str | None:
    """Return the task's title: the first non-empty line after the line "ISSUE:", or the
    first non-empty line of the task when there is no such line. None if there is none."""
    # Keep in sync with getTaskSummary in frontend/src/aens.ts: the run page shows that line,
    # and both pages must show the same one. Like it, split on "\n" only (splitlines() would
    # also split on characters such as "\r" alone) and strip what trim() strips.
    lines = [line.strip(JS_WHITESPACE) for line in task.split("\n")]
    start = lines.index("ISSUE:") + 1 if "ISSUE:" in lines else 0
    return next((line for line in lines[start:] if line), None)


def parse_steps(entries: list[dict]) -> list[dict]:
    """Turn the entries of one nebius run into an ordered list of steps."""
    # The first two entries are the system prompt and the task (see get_task).
    agent_entries = entries[2:]
    steps = []
    for i, entry in enumerate(agent_entries):
        if entry["role"] != "ai":
            continue

        # The user entry after an ai entry is the command's output, not a person.
        output = None
        if i + 1 < len(agent_entries) and agent_entries[i + 1]["role"] == "user":
            output = FOOTER.sub("", agent_entries[i + 1]["text"]).rstrip()

        command = get_command(entry["text"])
        steps.append(
            {
                "position": len(steps),
                "kind": get_kind(command),
                "text": entry["text"],
                "command": command,
                "output": output,
            }
        )
    return steps
