# Mosaic: Agent Run Debugger (A5)

Team project for Fundamentals of Web Engineering, FS 2026. Three students: Demir Aydınoğlu (frontend and deployment), Can (frontend), Yiğit (backend).

Goal: a visual debugger that imports AI agent trajectories, shows a run as a provenance graph synced with a timeline, locates the failing step, and compares a solved and a failed run. Background research lives in `Agent Run Debugger Existing Tools and Open Gaps.md` and `Agent Run Debugger_ Existing Tools and Gaps for Coding-Agent Trajectory Analysis (November 2026).md`.

The current code in `frontend/` and `backend/` is the "Here Be Dragons" seed demo. It shows the build and deploy pattern, and we replace it with the Agent Run Debugger.

## Deployment

The course requires four deployments: frontend, backend, PostgreSQL (we use it), and an optional microservice (we skip it for now). Frontend and backend deploy to the ETH student cluster through GitLab CI and the course Helm chart.

How it works, from `.gitlab-ci.yml` and `helm/values.yaml`:

1. Push to `main`. Only `main` deploys.
2. CI builds one image each for `frontend/` and `backend/` with Buildah and pushes them to the GitLab registry.
3. CI runs one `helm upgrade --install` for the whole app. The release name comes from the project name.
4. The frontend is served at `<project>.<BASE_URL>`, the backend at `be.<project>.<BASE_URL>`.

Setup before the first deploy (done once in GitLab under Settings → CI/CD → Variables):

- `BASE_URL`: the cluster's DNS suffix (ask the course staff).
- `KUBECONFIG_B64`: base64 of the cluster kubeconfig.
- `K8S_NAMESPACE`: our namespace.
- `CI_REGISTRY_USER` and `CI_REGISTRY_PWD`: GitLab registry login.

To add PostgreSQL, add it as a component in `helm/values.yaml` and pass its connection string to the backend as an environment variable. Don't put passwords in the repo.

Open points: `README.md` says the Helm chart is version 4.1.4, but `.gitlab-ci.yml` uses 4.10.0. CI is the source of truth until someone checks. The course page (courses.ivia.ch, assignment 4) returned HTTP 503 when we tried to read it, so check its deployment rules by hand.

## Design rules (show to the person at the start of every session)

At the start of every session in this repo, read `docs/design-principles.md`, then print its five section headings and the "Applied to the run screen" list to the person you are working with. Tell them the full file is at `docs/design-principles.md` and that they should read it themselves before designing anything. Ask them to confirm they've read it before you start design work.

For every screen, component or chart, follow the rules in that file, and say which rule you applied when you make a design choice. The file summarises the course lectures in `lecture-slides/` on accessibility (WCAG 2.1 AA), UI and UX design, visualization and browser performance.

## Tickets

The implementation tickets are GitLab issues #2 to #32 (labelled `needs-a-human`). Each has a **Blocked by** section.

**Before implementing any ticket:**
- Read its **Blocked by** section.
- For each blocker, run `glab issue view <number>` and confirm the issue is closed.
- If any blocker is still open, stop and tell the person which blockers are open. Don't start the ticket.

**Branches:**
- Issues and new features are developed on their own branch, never on `main`. Docs and setup edits that aren't part of an issue or feature can be made on `main`.
- Before changing a file for an issue or feature, run `git status -sb`. If you aren't on that work's branch, create it from an up-to-date `main`: `feature/<number>-<short-name>`, or `feature/<short-name>` when there is no issue.
- If there are uncommitted changes to tracked files before you switch, stop and ask the person what to do with them.
- Don't merge into `main` or push to it unless the person asks. A push or merge to `main` deploys.

**Developing:** one ticket per session, with `/clear` between tickets. The team is learning, so guided development is the default.
- **Guided (default):** the person types `/develop-with-guidance GitLab issue #<number>. I write the code, you guide me one stage at a time.` You can't start this skill yourself, so give them that line. They write the code. You teach one stage at a time and review when they say "check my code".
- **Agent-written (only when the person asks):** they type `/mattpocock-skills:implement <number>`. Don't combine it with guided development.
- **Review:** commit first, because the review only sees committed changes. Then use `/mattpocock-skills:code-review main`. Plain `/code-review` is a different built-in skill.
- **Finish:** push the branch and open the merge request on the GitLab website with `Closes #<number>` in the description.
- **Teach the workflow:** teammates may be new to it. If someone doesn't know the next step, explain what it does and why, and point them to "Working on a ticket" in `docs/TEAM-SETUP.md`.

**After implementing a ticket:**
- When the ticket is merged and closed, find every open ticket whose **Blocked by** section lists it (`glab issue list` and check each body).
- In each of those tickets, remove the closed blocker from the **Blocked by** list. If the list is now empty, write `None (can start immediately)`.
- Don't change the closed ticket's own body, and don't close or edit any other ticket except to update its blocker list.
- Tell the person which tickets you updated.

## Agent skills

### Issue tracker

GitLab Issues on `gitlab.inf.ethz.ch`, accessed with `glab`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five triage labels: `to-review`, `waiting-for-info`, `ready-for-claude`, `needs-a-human`, `wont-do`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
