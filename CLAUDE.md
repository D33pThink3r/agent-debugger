# Mosaic: Agent Run Debugger (A5)

Team project for Fundamentals of Web Engineering, FS 2026. Three students: Demir Aydınoğlu (frontend and deployment), Can (frontend), Yiğit (backend).

Goal: a visual debugger that imports AI agent trajectories, shows a run as a provenance graph synced with a timeline, locates the failing step, and compares a solved and a failed run. Background research lives in `Agent Run Debugger Existing Tools and Open Gaps.md` and `Agent Run Debugger_ Existing Tools and Gaps for Coding-Agent Trajectory Analysis (November 2026).md`.

`frontend/` is the React app (Vite, Mantine), `backend/` the FastAPI API, with PostgreSQL for storage.

## Always first: before developing an issue or feature

**Every issue and every new feature is developed on its own branch, never on `main`.** Whenever someone wants to start or continue one, including through `/develop-with-guidance` or `/implement`, do this before you plan, teach or write any code:

1. **Remind them of the commands, every time.** Print both steps from "Starting an issue" below (claim and branch, then start developing) with the number and branch name filled in, and say which are already done. For a feature without an issue, leave out the claim command, use `feature/<short-name>`, and describe the feature in place of the issue number.
2. **Check the branch** with `git status -sb` and tell them which branch they're on.
3. **Don't start until they're on that work's branch.** If they're on `main` or another ticket's branch, help them switch first, following "Branches" below. This also applies when they write the code themselves.

## Local development

Run the backend and the frontend in separate terminals, each starting from the repo root. All commands are the same in bash and PowerShell.

**Backend and PostgreSQL** (needs Docker; no local Python or PostgreSQL needed):

The first time, copy `.env.example` to `.env` and set `POSTGRES_PASSWORD` to any letters and digits. `.env` is git-ignored. Never write a password into `compose.yaml` or any other tracked file.

```
cp .env.example .env
docker compose up --build
```

`.env` also has `DEMO_LOGIN_KEY`, the shared key that logs a browser in. Imports need a login, so set it to any value (`.env.example` shows how to make a random one) and type it on the login page. Never commit it.

`.env` also has `HF_TOKEN`, a Hugging Face access token. It is optional and only needed to import from SWE-chat, which is gated. To get one, sign in on huggingface.co, open https://huggingface.co/datasets/SALT-NLP/SWE-chat and accept the dataset's conditions. Then, under Settings → Access Tokens, create a token of type **Fine-grained**, choose the **Custom** preset, and under **Repositories** tick only **Read contents of gated repos you can access**. Set `HF_TOKEN=hf_...` in `.env`, and run `docker compose up` again. Never commit the token, print it, or write it into a tracked file.

`.env` also has `SWISSAI_API_KEYS`, the Swiss AI inference API keys (`backend/swiss_ai.py`), comma-separated. It is optional; without it the LLM features answer 503. Each key may send 15 requests a minute, and requests take turns between the keys. `SWISSAI_MODEL` picks the model (empty means the default in `swiss_ai.py`); check its id with `GET https://api.swissai.svc.cscs.ch/v1/models`. `SWISSAI_PHASES_MODEL` picks the model that finds a run's phases (empty means the default in `phases.py`). `SWISSAI_ANALYSIS_MODEL` picks the model that writes a run's analysis (empty means the default in `analysis.py`). `SWISSAI_HINTS_MODEL` picks the model that says where to look in a step's output (empty means the default in `hints.py`). To check the keys, log in and call `POST /api/llm/ping` from http://localhost:8000/docs. Never commit a key, print it, or write it into a tracked file.

Open http://localhost:8000/docs for the API, or http://localhost:8000/healthz for a health check. Port 8000 must be free: if an old `docker run` backend is still running, find it with `docker ps` and stop it with `docker stop <container>` first, or pick another port (see "Ports" below).

- **When to use `--build`:** the first time, and after changing `backend/requirements.txt` or `backend/Dockerfile`. Otherwise `docker compose up` is enough. Saving a Python file reloads the backend. Restart it after adding a table to `backend/schema.sql`. If you change an existing table, reset the local database (below), because `CREATE TABLE IF NOT EXISTS` won't change a table that already exists.
- **Stop:** Ctrl+C, or `docker compose down`. Both keep the local data.
- **Reset the local database:** `docker compose down -v`. This deletes all local data.

**Backend tests** (`backend/tests/`, pytest; they don't need the database). Run them in a throwaway backend container, from the repo root:

```
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 backend sh -c "pip install -q -r requirements-dev.txt && python -m pytest -p no:cacheprovider tests"
```

**Frontend** (needs Node.js and npm; CI builds with Node 24):

```
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. It updates when you save, and Ctrl+C stops it. In dev mode the frontend calls the backend at http://localhost:8000.

**Ports:** if 3000 or 8000 is already taken, set `VITE_FRONTEND_PORT` and `VITE_BACKEND_PORT` in `.env` (for example 3001 and 8001), run `docker compose up` again and open the new frontend port. Docker Compose and Vite both read them, and empty means 3000 and 8000. Vite stops on a taken port instead of moving to another one, because the backend only accepts the frontend port set in `.env`.

## Deployment

The course requires four deployments: frontend, backend, PostgreSQL (we use it), and an optional microservice (we skip it for now). Frontend and backend deploy to the ETH student cluster through GitLab CI and the course Helm chart.

How it works, from `.gitlab-ci.yml` and `helm/values.yaml`:

1. Push to `main`. Only `main` deploys, and every push to `main` rebuilds and redeploys, even if it only changes docs.
2. CI builds one image each for `frontend/` and `backend/` with Buildah and pushes them to the GitLab registry.
3. CI runs one `helm upgrade --install` for the whole app. The release name comes from the project name.
4. The frontend is served at `<project>.<BASE_URL>`, the backend at `be.<project>.<BASE_URL>`.

Setup before the first deploy (done once in GitLab under Settings → CI/CD → Variables):

- `BASE_URL`: the cluster's DNS suffix (ask the course staff).
- `KUBECONFIG_B64`: base64 of the cluster kubeconfig.
- `K8S_NAMESPACE`: our namespace.
- `CI_REGISTRY_USER` and `CI_REGISTRY_PWD`: GitLab registry login.

PostgreSQL is enabled under `infrastructure` in `helm/values.yaml`. The backend reads its secrets from Kubernetes secrets in our namespace: `mosaic-pg-app` (database), `mosaic-login` (`DEMO_LOGIN_KEY`), `mosaic-hf` (`HF_TOKEN`) and `mosaic-swissai` (`SWISSAI_API_KEYS`, optionally `SWISSAI_MODEL`, `SWISSAI_PHASES_MODEL`, `SWISSAI_ANALYSIS_MODEL` and `SWISSAI_HINTS_MODEL`). CI doesn't create `mosaic-login`, `mosaic-hf` or `mosaic-swissai`; they are made by hand in the namespace, and the backend doesn't start while one is missing. Don't put passwords in the repo.

## Design rules

Before design work, read `docs/design-principles.md`. Tell the person you are working with that the full file is there and that they should read it themselves before designing anything. Ask them to confirm they've read it before you start design work.

For every screen, component or chart, follow the rules in that file, and say which rule you applied when you make a design choice. The file summarises the course lectures in `lecture-slides/` on accessibility (WCAG 2.1 AA), UI and UX design, visualization and browser performance.

## Tickets

The implementation tickets are the open GitLab issues labelled `needs-a-human` (`glab issue list`). Each has a **Blocked by** section.

**Before implementing any ticket:**
- Read its **Blocked by** section.
- For each blocker, run `glab issue view <number>` and confirm the issue is closed.
- If any blocker is still open, stop and tell the person which blockers are open. Don't start the ticket.

**Starting an issue (show these two steps to anyone who wants to start one, with the placeholders filled in):**

1. Claim it and branch, in a terminal at the repo root:

   ```bash
   glab issue update <number> --assignee @me
   git switch main
   git pull --ff-only
   git switch -c feature/<number>-<short-name>
   ```

2. Start developing, in Claude Code. Run `/clear` first, then send:

   ```
   /develop-with-guidance GitLab issue #<number>. I write the code, you guide me one stage at a time.
   ```

   The person says "check my code" after each stage. If they're stuck, "show me the code" gives a snippet without editing their files.

**Branches:**
- Issues and new features are developed on their own branch, never on `main`. Docs and setup edits that aren't part of an issue or feature can be made on `main`.
- Before changing a file for an issue or feature, run `git status -sb`. If you aren't on that work's branch, create it from an up-to-date `main`: `feature/<number>-<short-name>`, or `feature/<short-name>` when there is no issue.
- If there are uncommitted changes to tracked files before you switch, stop and ask the person what to do with them.
- Don't merge into `main` or push to it unless the person asks. A push or merge to `main` deploys.
- Docs changed as part of an issue go on that issue's branch. Standalone doc edits go straight to `main`, and a push that only changes docs skips CI: `git push -o ci.skip` (or `[skip ci]` in the commit message). Never skip CI for a push that changes `frontend/`, `backend/`, `helm/` or `.gitlab-ci.yml`.

**Developing:** one ticket per session, with `/clear` between tickets. The team is learning, so guided development is the default.
- **Guided (default):** step 2 of "Starting an issue". You can't start this skill yourself, so give the person that line. They write the code, and you teach and review.
- **Agent-written (only when the person asks):** they type `/mattpocock-skills:implement <number>`. Don't combine it with guided development.
- **Homepage:** if the ticket adds, removes, renames or moves a feature users can see, check the homepage and update it on the same branch, before the commit, the design audit and the review, so they cover it too. Update its words, its feature drawings or the sample run. A ticket that changes nothing users see skips this. The homepage lives mainly in four files, plus their `.module.css` files and the labels it takes from `frontend/src/text.ts`:
  - `frontend/src/Home.tsx`: the words and the order of the features
  - `frontend/src/HomeDrawings.tsx`: the feature drawings
  - `frontend/src/HeroWave.tsx`: the hero's timeline picture and its callouts
  - `frontend/src/homeSample.ts`: the one sample run every drawing uses
- **Design audit:** when a ticket changes `frontend/`, remind the person to run unslop after committing and before the review. The prompt is in step 4 of "Working on a ticket" in `docs/TEAM-SETUP.md`. It audits only, the person applies the fixes, and `docs/design-principles.md` wins where the two conflict.
- **Review:** commit first, because the review only sees committed changes. Then use `/mattpocock-skills:code-review main`. Plain `/code-review` is a different built-in skill.
- **Finish:** push the branch and open the merge request on the GitLab website with `Closes #<number>` in the description.
- **Teach the workflow:** teammates may be new to it. If someone doesn't know the next step, explain what it does and why, and point them to "Working on a ticket" in `docs/TEAM-SETUP.md`.

**After implementing a ticket:**
- The homepage check belongs before the merge request, not after it: see **Homepage** under "Developing" above.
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

Single-context: `GLOSSARY.md` at the repo root. There are no ADRs in `docs/adr/` yet; design decisions so far are the decision tables in `docs/design-principles.md`. See `docs/agents/domain.md`.
