---
name: mosaic
description: Upload this session's Claude Code transcript to Mosaic and print the link to its run
disable-model-invocation: true
---

Upload the current Claude Code transcript to Mosaic by running exactly this command with the Bash tool:

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/mosaic_upload.py" --session-id "${CLAUDE_SESSION_ID}"
```

Then, depending on how it exits:

- **Exit code 0:** show the script's output word for word. Its last line is the run link.
- **Exit code 3:** the Mosaic it would upload to is not local, so the run would be readable by anyone. Show the script's warning word for word, then ask the user with AskUserQuestion whether to upload, with the options "Upload" and "Cancel". Only if they choose "Upload", run the same command again with `--public-ok` added, and show its output word for word. If they choose "Cancel", say that nothing was uploaded.
- **Any other exit code:** show the script's message word for word.

Rules:

- Don't summarise, rephrase or retry the script's output on your own.
- Never print, echo or ask for `MOSAIC_LOGIN_KEY` or any other secret.
- Don't run any other command for this request.
