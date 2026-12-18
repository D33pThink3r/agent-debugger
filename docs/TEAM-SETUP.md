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

## 2. Install the matt-pocock skills and unslop (user level, once per laptop)

Run this in a terminal:

```bash
claude plugin install mattpocock-skills@claude-plugins-official
```

Open Claude Code and check that `/grill-with-docs`, `/to-tickets`, `/tdd` and `/triage` appear in the slash command list. The plugin updates itself. Source: https://github.com/mattpocock/skills

Then install unslop, the design audit for frontend tickets (see step 4 of "Working on a ticket"):

```bash
claude plugin marketplace add heydamir/unslop
claude plugin install unslop@heydamir
```

Restart Claude Code (or run `/reload-plugins`) and check that `/unslop` appears. Update it later with `claude plugin update unslop@heydamir`. If you once copied unslop into `~/.claude/skills/` by hand, delete that copy, or `/unslop` keeps running the old one. unslop is by Damir Sokolovsky, licensed CC BY 4.0. Source: https://github.com/heydamir/unslop

## 3. Install develop-with-guidance (once per project, from GitHub)

The guided-learning skill is not stored in this repo. Download it from https://github.com/ZDega/develop-with-guidance and copy the Claude Code version into the project:

```bash
git clone https://github.com/ZDega/develop-with-guidance.git ~/develop-with-guidance
mkdir -p .claude/skills
cp -R ~/develop-with-guidance/.claude/skills/develop-with-guidance .claude/skills/
```

Run this from the root of your Mosaic clone (if you don't have one yet, do step 5 first). Then, in Claude Code, run:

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

Claude asks you to confirm you've read the file before it starts design work, because `CLAUDE.md` tells it to.

## How the repo is set up

- `CLAUDE.md`: project summary and the links below. Claude Code reads it automatically.
- `docs/agents/issue-tracker.md`: how issues work on GitLab (`glab` commands).
- `docs/agents/triage-labels.md`: the five triage labels and what they mean.
- `docs/agents/domain.md`: where the glossary and decision records (ADRs) go.
- `docs/design-principles.md`: the design rules and the decisions made in each ticket.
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

The implementation tickets are the open GitLab issues labelled `needs-a-human`. Each one has a **Blocked by** section listing the issues that must be finished first. Work through them in dependency order.

**The rule:** every issue and every new feature gets its own branch. Docs and setup edits that aren't part of an issue or feature can be made on `main`.

If Git is new to you, these are the words used below:

| Word | What it means |
| --- | --- |
| `main` | The shared version of the project. It is what gets deployed |
| Branch | Your own line of work. It doesn't affect `main` until it is merged |
| Commit | A saved snapshot of your changes, on your laptop |
| Push | Upload your commits to GitLab |
| Merge request | A request to put your branch into `main`, where teammates can review it |

The examples use ticket #2. For another ticket, replace the number, branch name, folder and commit message. Blocks marked `bash` go in a terminal. The other blocks go in Claude Code.

### 1. Pick a ticket

```bash
glab issue list --per-page 100
glab issue view 2
```

Read its **Blocked by** section and view each issue listed there. If one is still open, pick another ticket, because yours needs that work first. A ticket that can start says `None (can start immediately)` there.

### 2. Claim it and create a branch

```bash
glab issue update 2 --assignee @me
git switch main
git pull --ff-only
git switch -c feature/2-mantine-setup
```

- Assigning the issue tells the others it's taken.
- Pulling first means you start from the team's latest code.
- `git switch -c` creates the branch and moves you onto it. `git status -sb` shows which branch you're on.

### 3. Build it yourself, with guidance

Open Claude Code in the repo and clear the previous context:

```
/clear
```

Then start the guide:

```
/develop-with-guidance GitLab issue #2. I write the code, you guide me one stage at a time.
```

Claude gives you one stage, explains it, and waits while you write the code. These are useful replies:

| You type | Claude does |
| --- | --- |
| `check my code` | Reviews your saved files without changing them |
| `I don't understand <thing>` | Explains it more concretely |
| `show me the code` | Shows a snippet in the chat without editing files |
| `implement this step` | Writes that one step and explains it |
| `next` | Moves to the next stage |
| `exit mentor mode` | Stops guiding |

If you want Claude to write the whole ticket, use this in place of the guide. It writes the code, reviews it and commits to your current branch, so check the branch first. Don't use both in one session.

```
/mattpocock-skills:implement 2
```

### 4. Commit, then review

Try the app and go through the acceptance criteria in the issue.

If the ticket adds, removes, renames or moves a feature users can see, check the homepage too, and update it on the same branch, now, so the commit, the design audit and the review below cover it. Update its words, its feature drawings or the sample run. Otherwise the homepage advertises a feature that has changed. The homepage lives mainly in four files, plus their `.module.css` files and the labels it takes from `frontend/src/text.ts`:

- `frontend/src/Home.tsx`: the words and the order of the features
- `frontend/src/HomeDrawings.tsx`: the feature drawings
- `frontend/src/HeroWave.tsx`: the hero's timeline picture and its callouts
- `frontend/src/homeSample.ts`: the one sample run every drawing uses

Then save your work:

```bash
git status
git add frontend
git commit -m "Set up Mantine AppShell and theme (#2)"
```

Read the `git status` list before adding, and add only what belongs to the ticket (`backend` for backend work).

If the ticket changed `frontend/`, run the design audit next. It checks the screens for generic, AI-looking design and lists fixes with exact values, without editing files:

```
/unslop Review the screens changed for GitLab issue #2 (frontend/src). Use polish mode: keep the Mantine theme tokens in frontend/src/theme.ts and the rules in docs/design-principles.md as the brand, and where they conflict with unslop's rules, docs/design-principles.md wins. Audit only and list suggested changes with exact values; don't edit files. I'll apply them myself.
```

Apply the suggestions you agree with yourself, then commit again.

The code review only sees committed changes, so commit before you run:

```
/mattpocock-skills:code-review main
```

Use the full name, because plain `/code-review` is a different built-in skill. It reports on **Standards** (is the code written well?) and **Spec** (does it do what the issue asks?). Fix what matters and commit again.

### 5. Push and open a merge request

```bash
git push -u origin feature/2-mantine-setup
```

On the GitLab website, create a merge request from your branch into `main`. Put `Closes #2` in the description so that merging closes the issue. We use the website because the token from step 4 of the setup has no merge request permission.

**Merging to `main` triggers a deploy**, so merge only working code, and check the pipeline afterwards.

### 6. After it is merged

```bash
git switch main
git pull --ff-only
```

Then ask Claude:

```
#2 is merged. Check that it is closed, then remove it from the Blocked by list of every open ticket, as CLAUDE.md describes.
```

This shows the team which tickets can start now. Run `/clear` before your next ticket.

Use `/tdd` on its own only when you want to build a single behaviour test-first without a ticket. A new feature still gets its own branch, for example `feature/export-run`.

## Optional: open your Claude Code transcripts in Mosaic (`/mosaic`)

The repo has a Claude Code plugin: `/mosaic`, typed while you work in Claude Code, uploads the current Claude Code transcript to Mosaic and prints a link to the run. Install it once per laptop, from the root of your clone:

```
/plugin marketplace add /absolute/path/to/your/Mosaic/clone
/plugin install mosaic@mosaic-tools
```

Set `MOSAIC_LOGIN_KEY` (your local `DEMO_LOGIN_KEY`) in `~/.claude/settings.json` under `"env"`, restart Claude Code, start Mosaic, and type `/mosaic`. Configuration, privacy and limits are in `plugins/mosaic/README.md`.

## Troubleshooting

- `403 insufficient_granular_scope` in a `glab` command: the token is missing the permission named in the error. Add it to the token, or create a new token.
- `glab` talks to gitlab.com instead of ETH: run commands inside the repo folder, or add `--hostname gitlab.inf.ethz.ch`.
- Skill commands don't show up: check step 2 and restart Claude Code.
