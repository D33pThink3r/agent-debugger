# Issue tracker: GitLab

Issues and specs for this repo live as GitLab issues on `gitlab.inf.ethz.ch`. Use the [`glab`](https://gitlab.com/gitlab-org/cli) CLI for all operations.

Because this GitLab is not gitlab.com, `glab` must know the host. Inside a clone of this repo, `glab` reads the host from `git remote -v` and needs no extra flags. Run `glab auth login --hostname gitlab.inf.ethz.ch` once per machine (see `docs/TEAM-SETUP.md`).

## Conventions

- **Create an issue**: `glab issue create --title "..." --description "..."`. Use a heredoc for multi-line descriptions. Pass `--description -` to open an editor.
- **Read an issue**: `glab issue view <number> --comments`. Use `-F json` for machine-readable output.
- **List issues**: `glab issue list -O json` with appropriate `--label` filters.
- **Comment on an issue**: `glab issue note <number> --message "..."`. GitLab calls comments "notes".
- **Apply / remove labels**: `glab issue update <number> --label "..."` / `--unlabel "..."`. Multiple labels can be comma-separated or by repeating the flag.
- **Assign**: `glab issue update <number> --assignee @me` to claim a ticket.
- **Close**: `glab issue close <number>`. `glab issue close` does not accept a closing comment, so post the explanation first with `glab issue note <number> --message "..."`, then close.
- **Merge requests**: GitLab calls PRs "merge requests". Use `glab mr create`, `glab mr view`, `glab mr note`, etc.

## Merge requests as a triage surface

**MRs as a request surface: no.** Team merge requests are our own work, not external feature requests, so `/triage` does not read MRs.

## When a skill says "publish to the issue tracker"

Create a GitLab issue.

## When a skill says "fetch the relevant ticket"

Run `glab issue view <number> --comments`.

## Blocking links

Use GitLab's native blocking link where the tier supports it: post `/blocked_by #<n>` as a note on the blocked issue. If the native link is unavailable, add a `Blocked by: #<n>, #<n>` line at the top of the issue description. A ticket is unblocked when every blocker is closed.
