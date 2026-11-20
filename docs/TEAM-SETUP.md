# Team setup: skills, tracker and roles

This guide gets a new teammate from a fresh laptop to working on Mosaic (Agent Run Debugger) with the shared skills.

## Team and roles

| Person | Area |
| --- | --- |
| Demir Aydınoğlu | Frontend and deployment |
| Can | Frontend |
| Yiğit | Backend |

Frontend work is shared between Demir and Can. Work is claimed by assigning the GitLab issue to yourself.

## 1. Install Claude Code

Install Claude Code from https://claude.com/claude-code and sign in.

## 2. Install the matt-pocock skills (user level, once per laptop)

Run this in a terminal:

```bash
claude plugin install mattpocock-skills@claude-plugins-official
```

Open Claude Code and check that `/grill-with-docs`, `/to-tickets`, `/tdd` and `/triage` appear in the slash command list. The plugin updates itself. Source: https://github.com/mattpocock/skills

## 3. Install develop-with-guidance (once per project, from GitHub)

The guided-learning skill is not stored in this repo. Download it from https://github.com/ZDega/develop-with-guidance and copy the Claude Code version into the project:

```bash
git clone https://github.com/ZDega/develop-with-guidance.git ~/develop-with-guidance
mkdir -p .claude/skills
cp -R ~/develop-with-guidance/.claude/skills/develop-with-guidance .claude/skills/
```

Run this from the root of your Mosaic clone. Then, in Claude Code, run:

```
/develop-with-guidance
```

To update later, run `git -C ~/develop-with-guidance pull` and copy the folder again. Review the `SKILL.md` before copying an update.

## 4. Install and log in to glab (GitLab CLI, once per laptop)

The project is on `gitlab.inf.ethz.ch`, not gitlab.com. Install `glab` from https://gitlab.com/gitlab-org/cli, then:

1. Create a personal access token at https://gitlab.inf.ethz.ch/-/user_settings/personal_access_tokens. This token is a fine-grained one, so add these permissions:
   - **Group and project** tab, Mosaic project:
     - **Project**: Read
     - **Repository**: Read
     - **Work Item**: Create, Read, Update (this covers issues)
     - **Label**: Create, Read, Update
   - **User** tab: **User**: Read
   - Do not add **Vulnerability Issue Link**.
2. Log in from a terminal:

   ```bash
   glab auth login --hostname gitlab.inf.ethz.ch --git-protocol ssh
   ```

   Choose **Token** and paste the token. Don't paste it into a chat or commit it.

3. Check it works from inside the repo:

   ```bash
   glab issue list
   glab label list
   ```

Your SSH key from your laptop handles `git push`/`pull`. It does not authorize `glab`, which needs the token above.

## 5. Clone the repo

```bash
git clone git@gitlab.inf.ethz.ch:ou-ivia-courses/webdev/2026/Mosaic.git
cd Mosaic
```

## 6. Read the design principles before any UI work

**You need to read this yourself.** Open `docs/design-principles.md` and read it before you design or build a screen, component or chart. It covers accessibility, UI and UX, visualization and browser performance, with the rules that apply to our run screen.

Claude also shows you a summary at the start of each session in this repo, because `CLAUDE.md` tells it to. It asks you to confirm you've read the file before it starts design work. If it doesn't do that, paste this into a new session:

```
Print the section headings and the "Applied to the run screen" list from docs/design-principles.md for me to read, and ask me to confirm I've read the full file before we start design work.
```

## How the repo is set up

- `CLAUDE.md`: project summary and the links below. Claude Code reads it automatically.
- `docs/agents/issue-tracker.md`: how issues work on GitLab (`glab` commands).
- `docs/agents/triage-labels.md`: the five triage labels and what they mean.
- `docs/agents/domain.md`: where the glossary and decision records (ADRs) go.
- `.claude/skills/develop-with-guidance/`: not in this repo. Install it from GitHub (step 3).

## Labels

| Label | Meaning |
| --- | --- |
| `to-review` | New, nobody has looked at it yet |
| `waiting-for-info` | Missing something; waiting for the reporter |
| `ready-for-claude` | Fully described; Claude can build it without asking |
| `needs-a-human` | Needs a person (accounts, cluster access, choices) |
| `wont-do` | Will not be done |

## Working on a ticket

All implementation tickets are GitLab issues #2 to #32, labelled `needs-a-human`. Each one has a **Blocked by** section listing the issues that must be finished first. Work through them in dependency order.

1. **Pick a ticket whose blockers are all closed.** Right now only #2 (Mantine setup) and #3 (import one run) can start. Check each blocker before you start:
   ```bash
   glab issue view <blocker-number>
   ```
   If a blocker is still open, pick a different ticket.
2. **Assign it to yourself:** `glab issue update <number> --assignee @me`.
3. **Create a branch** for the ticket, for example `feature/2-mantine-setup`. Never commit to `main`.
4. **Start a fresh Claude Code session** in the repo, then run:
   ```
   /implement <number>
   ```
   `/implement` fetches the ticket, builds it test-first with `/tdd`, and runs `/code-review` at the end. It commits to the branch you're on.
5. **Finish the ticket.** Check the acceptance criteria in the issue.
6. **Open a merge request** with `glab mr create`, and link the issue in the description.
7. **Update the blocked tickets.** When the ticket is done and merged, edit the **Blocked by** section of every open ticket that lists it, as described in CLAUDE.md.
8. **Run `/clear`** before you start your next ticket, so each ticket begins in a fresh context.

Use `/tdd` on its own only when you want to build a single behaviour without a ticket.

## Troubleshooting

- `403 insufficient_granular_scope` in a `glab` command: the token is missing the permission named in the error. Add it to the token, or create a new token.
- `glab` talks to gitlab.com instead of ETH: run commands inside the repo folder, or add `--hostname gitlab.inf.ethz.ch`.
- Skill commands don't show up: check step 2 and restart Claude Code.
