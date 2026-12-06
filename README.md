# Mosaic: Agent Run Debugger

A visual debugger for AI agent runs, with a **React** (Vite, Mantine) frontend, a **FastAPI** backend and **PostgreSQL**, built in GitLab CI and deployed with the [generic helm chart](https://gitlab.inf.ethz.ch/ou-ivia/generic-helm-chart) published as OCI at `harbor.ivia.ch`.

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
