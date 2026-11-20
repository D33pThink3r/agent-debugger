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

**Implementing:** use `/implement <number>` in a fresh session, on a branch for the ticket (never `main`). Use `/clear` between tickets.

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
