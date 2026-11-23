import re

CODE_BLOCK = re.compile(r"```[^\n]*\n(.*?)\n?```", re.DOTALL)
FOOTER = re.compile(
    r"\n?\(Open file: [^\n]*\)\s*\(Current directory: [^\n]*\)\s*bash-\$\s*$"
)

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
    """Choose the AEN kind from the first word of the command."""
    if command is None:
        return "message"
    words = command.split()
    if words and words[0] == "edit":
        return "edit"
    if words and words[0] in FUNCTION_CALLS:
        return "function_call"
    return "command"


def parse_aens(trajectory: list[dict]) -> list[dict]:
    """Turn the entries of one nebius run into an ordered list of AENs."""
    # The first two entries are the system prompt and the issue text.
    entries = trajectory[2:]
    aens = []
    for i, entry in enumerate(entries):
        if entry["role"] != "ai":
            continue

        # The user entry after an ai entry is the command's output, not a person.
        output = None
        if i + 1 < len(entries) and entries[i + 1]["role"] == "user":
            output = FOOTER.sub("", entries[i + 1]["text"]).rstrip()

        command = get_command(entry["text"])
        aens.append(
            {
                "position": len(aens),
                "kind": get_kind(command),
                "text": entry["text"],
                "command": command,
                "output": output,
            }
        )
    return aens
