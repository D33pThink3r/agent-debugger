# Mosaic: Agent Run Debugger (A5)

Team project for Fundamentals of Web Engineering, FS 2026. Three students: Demir Aydınoğlu (frontend and deployment), Can (frontend), Yiğit (backend).

Goal: a visual debugger that imports AI agent trajectories, shows a run as a provenance graph synced with a timeline, locates the failing step, and compares a solved and a failed run. Background research lives in `Agent Run Debugger Existing Tools and Open Gaps.md` and `Agent Run Debugger_ Existing Tools and Gaps for Coding-Agent Trajectory Analysis (November 2026).md`.

The current code in `frontend/` and `backend/` is the "Here Be Dragons" seed demo. It shows the build and deploy pattern, and we replace it with the Agent Run Debugger.

## Agent skills

### Issue tracker

GitLab Issues on `gitlab.inf.ethz.ch`, accessed with `glab`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five triage labels: `to-review`, `waiting-for-info`, `ready-for-claude`, `needs-a-human`, `wont-do`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
