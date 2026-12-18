# Agent Debugger (Mosaic)

**A web-based debugger for coding-agent runs.** Mosaic imports recorded runs of coding agents (such as SWE-agent or Claude Code), replays them step by step, flags the steps where things went wrong, and shows *why* a run failed, with evidence you can click.

### 👉 Try it live: **[mosaic.ivia.isginf.ch](https://mosaic.ivia.isginf.ch)**

No account is needed to browse runs. API documentation: [be.mosaic.ivia.isginf.ch/docs](https://be.mosaic.ivia.isginf.ch/docs).

*Team project (A5, "Agent Run Debugger") for Fundamentals of Web Engineering, ETH Zürich, 2026.*

## Quick start: how to use it

**1. Open a run.** Go to the **[run library](https://mosaic.ivia.isginf.ch/runs)** and click any run. A good first one is **[run 13](https://mosaic.ivia.isginf.ch/runs/13)**, a failed SWE-agent run of 36 steps (the worked example below).

**2. Read the run.** The run screen shows one step as a large card in the centre, with its neighbours at the sides.
- Move through the steps with the **← / → arrow keys**, or by clicking or dragging the **timeline** below the cards. Green segments are successful steps, red ones errors, and flags mark suspicious steps.
- Click **Start here** to jump straight to the step that wrote the code in the agent's final patch.
- Use **Next flag / Previous flag** to go through the problems Mosaic found. The **Flags** panel explains each one with its evidence, e.g. *"The error first seen at Step 1 came back at Steps 29, 32 and 41"*.
- Click **Full content** on a card to see a step's whole command and output.
- The address keeps the step (`?step=N`), so you can copy the link to share exactly what you're looking at.

**3. See why it failed.** For benchmark runs, the evidence sections show which hidden test failed, which hunk of the patch came from which step, and how far that change was from the correct fix.

**4. See the big picture.** Open the **Graph** page of a run to see it grouped into phases (explore, reproduce, change, verify), with loops and returns to earlier work.

**5. Compare two runs.** Open **[Comparison](https://mosaic.ivia.isginf.ch/compare)** in the navbar and pick two runs of the same task, or open **[run 13 vs. run 14](https://mosaic.ivia.isginf.ch/compare/13/14)** directly: the failed run next to a solved one. **Jump to divergence** shows where they first went different ways, and the **Phases** view compares them phase by phase.

> **Importing new runs, confirming or rejecting flags, and AI features** (phases, "Where should I look?", AI analysis) need a login with the team's demo key. Browsing the runs already imported, and every rule-based flag, works without one.

## Debug your own Claude Code sessions with `/mosaic`

Type **`/mosaic`** in any Claude Code session, and you get a link to that session in Mosaic: step by step, with its timeline, failed commands and failure flags, including the NLP error-cascade detector.

```
> /mosaic
Uploaded 8a47cffc-879c-4d13-a59c-947230de69da.jsonl to Mosaic.
Run: http://localhost:3000/runs/13
```

**Set it up once.** It runs privately on your own computer:

1. Start Mosaic locally (see [Local development](#local-development) below).
2. In Claude Code, install the plugin from this repo:
   ```
   /plugin marketplace add D33pThink3r/agent-debugger
   /plugin install mosaic@mosaic-tools
   ```
3. Put your local login key (`DEMO_LOGIN_KEY` from `.env`) into `~/.claude/settings.json`, then restart Claude Code:
   ```json
   { "env": { "MOSAIC_LOGIN_KEY": "your-local-key" } }
   ```

It then works in every project. Settings, privacy and limits (5 MB per transcript) are in [plugins/mosaic/README.md](plugins/mosaic/README.md).

You can also upload a transcript by hand: Claude Code keeps them in `~/.claude/projects/<project>/<session-id>.jsonl`. Use **Import runs → Upload files**, and in the file dialog press **Cmd+Shift+G** and type `~/.claude/projects` to reach the hidden folder.

> **Privacy:** on the [live app](https://mosaic.ivia.isginf.ch), anyone can read imported runs without logging in, and uploading needs the team's login key. Use your own local Mosaic for your sessions: `/mosaic` warns and asks before it uploads anywhere that isn't your computer.

## The problem

Coding agents are evaluated on benchmarks like SWE-bench: the agent gets a GitHub issue, explores a repository, edits files and submits a patch, which hidden tests then judge. One run easily spans dozens to hundreds of steps of reasoning, shell commands, tool calls and edits. When it fails, the raw log shows *what* the agent did, but not *which step mattered*: a command can succeed while editing the wrong code, and an agent can hit errors, recover and still solve the task. Today, finding the culprit means scrolling through raw JSON.

Mosaic is for agent developers who need to see why their agent fails, researchers who evaluate agents across many runs, and teams who review changes made by agents.

## What it answers

Open a failed run, and within a few clicks Mosaic answers four questions, each with a clickable citation:

1. **Which hidden test failed?** The evaluation log is parsed into test results.
2. **What reached the final patch, and which step wrote it?** Each hunk of the submitted patch is linked to the edit that wrote it, and **Start here** jumps to that step.
3. **Was that change where the fix belongs?** Each changed file is placed against the task's reference fix: "same region" or "about N lines apart".
4. **What did a solved run do differently?** A failed run and a solved run of the same task are aligned side by side, and Mosaic names their first divergence.

## Features

| Feature | What it does |
|---|---|
| **Import** | Runs from [nebius/SWE-agent-trajectories](https://huggingface.co/datasets/nebius/SWE-agent-trajectories) (80,036 SWE-agent runs), Claude Code sessions from [SALT-NLP/SWE-chat](https://huggingface.co/datasets/SALT-NLP/SWE-chat), uploaded run files, and **your own Claude Code transcripts** (`.jsonl`), all mapped onto one schema |
| **Run screen and timeline** | One step at a time as a large card (edits with word-level diffs, commands with highlighted key lines, tool calls with their arguments), a timeline coloured by result, keyboard navigation, and shareable `?step=N` links |
| **Failure flags** | Four rule-based detectors: **error cascades** (NLP, below), rejected edits, path not found, and reverted edits. Flags that several sources agree on are merged and ranked first, and each can be confirmed or rejected |
| **AI phases and cluster graph** | An LLM on the Swiss AI inference service (CSCS) splits a run into phases (explore, reproduce, change, verify), marks loops and returns, and raises concerns, always labelled as the AI's |
| **Where should I look?** | For long command output, the LLM points at the line worth reading, and the answer is checked against the output |
| **Run comparison** | Step-by-step alignment of two runs of one task, with the first divergence, plus a comparison by phases |
| **File state** | Reconstructs files at any step, labelling each region as recorded, reconstructed or unknown |
| **Accessibility** | Colour is never the only signal, every control works with the keyboard, and the target is WCAG 2.1 AA |

## NLP: the error-cascade detector

A failing agent often hits the **same error again and again**, with other steps in between, and never fixes it. Existing tools only count failures in a row. Mosaic compares the error messages themselves ([`backend/cascade.py`](backend/cascade.py)), in two local, deterministic steps:

1. **Information extraction:** from each failed step, take the key error line, its type (e.g. `ImportError`) and its *identity*: quoted names, URL, HTTP status, file paths, test id, and the function that raised it.
2. **Text similarity:** turn the key error lines into vectors of character 3- to 5-gram counts and compare them by cosine similarity.

Failures join one chain only with the same type, the same identity and a similarity of at least 0.6. That way `No module named 'numpy'` and `'pandas'` stay apart even though their text is alike. This approach was chosen over TF-IDF, sentence embeddings and an LLM, which would blur the names that tell errors apart, or be slow and non-deterministic.

**Results:** on 200 runs, the detector found 32 cascades linking 363 steps, 214 of which no other flag caught. Linear-time extraction cut the worst case from 36 seconds to milliseconds.

## Comparing runs by phases

Two runs' AI phases are lined up side by side without a new AI request. Phases match when they have the same kind and share a file, a **longest-common-subsequence** alignment pairs them, and the page marks the **first phase divergence**.

## Worked example

Task `ppizarror__pygame-menu-357` asks the agent to stop a `RangeSlider` assertion error. The failed run (36 steps) is compared with a solved one (12 steps):

- **Q1:** the target test `test_invalid_range` failed, 7 others passed.
- **Q2:** the patch's hunk in `rangeslider.py` was written at **Step 13**, where the agent overwrote the module's docstring instead of the code under test.
- **Q3:** the change sits about **800 lines** from where the reference fix belongs.
- **Q4:** the runs diverge at **Step 7**, and 26 of 36 aligned rows differ.
- **Flags:** 20 consecutive edits (Steps 16–35) were rejected for a syntax error. The AI phases independently marked the same stretch as a loop, so the merged flag is "found by 2 sources".

## Tech stack

**Frontend:** React, Vite, Mantine, React Flow + ELK · **Backend:** FastAPI, Python, scikit-learn · **Database:** PostgreSQL · **Deployment:** Docker, Kubernetes (Helm), GitLab CI · **AI:** Swiss AI inference service (CSCS) · **Tests:** 945 backend (pytest) and 454 frontend (Vitest)

## Team

- **Can Yörükçüoğlu:** NLP error-cascade detector, comparison by phases, failure flags, step cards
- **Yiğit Uyanık:** data import, debugger evidence, run comparison API
- **Demir Aydınoğlu:** run screen and timeline, deployment, AI features and cluster graph

---

# Development

## Architecture

In production the browser loads the SPA from the frontend ingress host. The app calls the API on the **backend host**: same hostname as the frontend, with a `be.` prefix (see `frontend/src/api.ts`).

```
Browser ──HTTPS──▶ Frontend ingress (nginx, static React)
       └──HTTPS──▶ Backend ingress (FastAPI)  at https://be.<frontend-host>/api/...
```

There is **no** nginx reverse proxy in the frontend image; the backend is reached at its public URL.

Runs are imported from the [nebius/SWE-agent-trajectories](https://huggingface.co/datasets/nebius/SWE-agent-trajectories) and [SALT-NLP/SWE-chat](https://huggingface.co/datasets/SALT-NLP/SWE-chat) datasets, or uploaded as run files. The API is listed at `/docs` on the backend.

## Repository layout

| Path | Role |
|------|------|
| `frontend/` | Vite + React, production image serves static files with nginx |
| `backend/` | FastAPI + uvicorn on port 8000 |
| `helm/values.yaml` | Enables `components.frontend` and `components.backend` for the generic chart |
| `.gitlab-ci.yml` | Prepare → Buildah images → single `helm upgrade` deploy |
| `plugins/mosaic/` | Claude Code plugin: `/mosaic` uploads the current Claude Code transcript to Mosaic (see its [README](plugins/mosaic/README.md)) |
| `.claude-plugin/marketplace.json` | Makes this repo a Claude Code plugin marketplace: `/plugin marketplace add D33pThink3r/agent-debugger`, then `/plugin install mosaic@mosaic-tools` |

## Local development

Start the backend and PostgreSQL from the repo root (bash or PowerShell). The first time, copy `.env.example` to `.env` and set `POSTGRES_PASSWORD` to any letters and digits. `.env` is git-ignored, so the password never reaches GitLab.

```
cp .env.example .env
docker compose up --build
```

`.env` also has `DEMO_LOGIN_KEY`, the shared key that logs a browser in. Imports need a login, so set it to any value and type it on the login page. Never commit it.

`HF_TOKEN` is a Hugging Face access token. It is optional: only importing from SWE-chat needs it, because that dataset is gated. To get one:

1. Sign in on huggingface.co, open https://huggingface.co/datasets/SALT-NLP/SWE-chat and accept the dataset's conditions.
2. Under Settings → Access Tokens, create a token of type **Fine-grained**, choose the **Custom** preset, and under **Repositories** tick only **Read contents of gated repos you can access**.
3. Put it into `.env` as `HF_TOKEN=hf_...` and run `docker compose up` again.

Never commit the token or write it into a tracked file.

Start the frontend in a second terminal:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. Stopping, rebuilding and resetting the database are explained under "Local development" in `CLAUDE.md`.

If port 3000 or 8000 is already taken, set other ports in `.env`, for example `VITE_FRONTEND_PORT=3001` and `VITE_BACKEND_PORT=8001`, and open http://localhost:3001. Docker Compose and Vite both read them. If a port is taken, Vite stops instead of moving to another one, because the backend only accepts requests from the configured frontend port.

## GitLab CI/CD pipeline

Stages and jobs match `.gitlab-ci.yml`:

1. **prepare** — `export-environment` derives shortened project name, `RELEASE_NAME`, registry image path, and ingress hostnames (`URL_FRONTEND`, `URL_BACKEND`).
2. **build** — `build:buildah` matrix builds and pushes `frontend` and `backend` images (`Dockerfile` in each directory). Uses tag `ivialab-student-cluster`.
3. **deploy** — `deploy-app` runs one `helm upgrade --install` for release `${RELEASE_NAME}` using chart `oci://harbor.ivia.ch/ivia-generic-helm-chart/ivia-generic-helm-chart` at version `HELM_CHART_VERSION` (currently `4.10.0`), values file `helm/values.yaml`, plus `--set` overrides for image repositories, ingress URLs, and backend `CORS_ORIGINS`.

**Deployment rules:** jobs that extend `.deployment-trigger-rules` run only on branch `main`.

**Default job tags:** `runner-shared` (build overrides with `ivialab-student-cluster`).

### CI/CD variables

| Variable | Description |
|----------|-------------|
| `BASE_URL` | DNS suffix for public URLs (e.g. `xaiml26.ivia.isginf.ch`). Frontend host: `<short-project>.${BASE_URL}`; backend: `be.<short-project>.${BASE_URL}`. |
| `KUBECONFIG_B64` | Base64-encoded kubeconfig for the deploy job |
| `K8S_NAMESPACE` | Target Kubernetes namespace |
| `CI_REGISTRY_USER` / `CI_REGISTRY_PWD` | GitLab container registry (Buildah login and `helm registry login`) |

Helm sets `components.backend.extraEnv.CORS_ORIGINS` to `https://${URL_FRONTEND}` so the browser may call the backend from the frontend origin.

### Helm

- **Single release** — both frontend and backend are subcomponents of one install (`components.frontend` / `components.backend` in `helm/values.yaml`).
- **CI overrides** — image repositories and `ingress.url` values are supplied with `helm upgrade ... --set` in `deploy-app`.
