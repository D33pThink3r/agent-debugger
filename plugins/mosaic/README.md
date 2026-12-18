# /mosaic: open your Claude Code transcript in Mosaic

A Claude Code plugin. Type `/mosaic` while working in Claude Code, and it uploads the current Claude Code transcript to Mosaic and prints a link to the run:

```
> /mosaic
Uploaded 8a47cffc-879c-4d13-a59c-947230de69da.jsonl to Mosaic.
Run: http://localhost:3000/runs/13
```

There you can replay it step by step, see its failure flags (such as an error cascade) and compare it with another run.

## Install

In Claude Code, add this repo as a plugin marketplace, then install the plugin. Use the path of your own clone:

```
/plugin marketplace add /absolute/path/to/Mosaic
/plugin install mosaic@mosaic-tools
```

Or add it from GitLab, with your existing git login:

```
/plugin marketplace add https://gitlab.inf.ethz.ch/ou-ivia-courses/webdev/2026/Mosaic.git
/plugin install mosaic@mosaic-tools
```

Then restart Claude Code, or run `/reload-plugins`. The plugin works in every project, not only in this repo.

## Configure

The plugin reads three environment variables. Never write them into a file in a repo.

| Variable | Default | Meaning |
|---|---|---|
| `MOSAIC_LOGIN_KEY` | none (required) | Mosaic's login key: for a local Mosaic, `DEMO_LOGIN_KEY` from your `.env` |
| `MOSAIC_URL` | `http://localhost:3000` | Mosaic's frontend; the run link points there |
| `MOSAIC_API_URL` | `http://localhost:8000` for a local Mosaic, otherwise `https://be.<MOSAIC_URL's host>` | Mosaic's backend |

For a local Mosaic, `MOSAIC_LOGIN_KEY` is enough. Set it in your user settings, `~/.claude/settings.json`:

```json
{
  "env": {
    "MOSAIC_LOGIN_KEY": "your-local-key"
  }
}
```

or with `export MOSAIC_LOGIN_KEY=...` in `~/.zshrc` or `~/.bashrc` before you start `claude`. If you run Mosaic on other ports (`VITE_FRONTEND_PORT`, `VITE_BACKEND_PORT` in its `.env`), set `MOSAIC_URL` and `MOSAIC_API_URL` to match: the plugin doesn't read Mosaic's `.env`.

## Privacy

Anyone can read the runs on a Mosaic without logging in. A Claude Code transcript holds every prompt you wrote, the files Claude read and the output of its commands, which can include secrets. So before uploading to a Mosaic that isn't on your computer (either address), the script stops and `/mosaic` shows a warning and asks you first; only your "Upload" adds `--public-ok`. A script run by Claude can't prove that a person agreed, so the last safeguard is Claude Code's own permission prompt: check the command before you allow it, and don't choose "always allow" for a command with `--public-ok`. A non-local `http://` address is refused, so the login key never travels unencrypted.

The script logs out after each upload, and it never prints the login key. It follows no redirect and, for a local Mosaic, ignores any proxy in your environment, so the key and the transcript only go to the address you configured.

## Limits

- **5 MB per transcript**, Mosaic's upload limit. A longer transcript is refused before anything is sent.
- **The last moments may be missing.** Claude Code writes the transcript slightly after the fact, so the `/mosaic` call itself, and sometimes the last reply, may not be in the upload.
- **Each upload is a new run.** Uploading the same transcript twice stores two runs.
- After `/clear`, `/mosaic` uploads the new transcript only.

## Troubleshooting

| Message | What to do |
|---|---|
| Set MOSAIC_LOGIN_KEY … | Set the variables above and restart Claude Code |
| Mosaic can't be reached at … | Start Mosaic (`docker compose up`), or check `MOSAIC_API_URL` |
| Mosaic refused the login key | Check `MOSAIC_LOGIN_KEY` against `DEMO_LOGIN_KEY` in Mosaic's `.env` |
| This Claude Code transcript is … MB | The transcript is too long for Mosaic; upload a shorter one |
| The upload didn't finish … | Open the runs page it names: the run may be there already, so check before trying again |

To upload another Claude Code transcript by hand (not a sub-agent's, which Mosaic can't import), run the script yourself:

```
python3 plugins/mosaic/scripts/mosaic_upload.py --transcript ~/.claude/projects/<project>/<session-id>.jsonl
```

## Develop

The script is standard-library Python 3.9 (the `python3` macOS ships). Run the tests from the repo root:

```
python3 -m unittest discover plugins/mosaic/tests
```

Try a change without installing: `claude --plugin-dir ./plugins/mosaic`.
