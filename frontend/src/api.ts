export type StepKind = "edit" | "function_call" | "command" | "message";

export type StepResult = "success" | "error" | "unknown";

export interface Step {
  position: number;
  kind: StepKind;
  text: string;
  command: string | null;
  output: string | null;
  stderr?: string | null; // only from sources that record it (#31); nebius doesn't
  duration_ms?: number | null;
  exit_code?: number | null;
  result?: StepResult | null;
}

export interface Run {
  id: number;
  instance_id: string;
  task: string; // the user input: the issue text the agent was given
  model_name: string;
  solved: boolean;
  exit_status: string | null;
  imported_at: string; // ISO 8601 with time zone
  steps: Step[];
}

// One row of the run library: a run without its task text and steps.
export type RunSummary = Pick<
  Run,
  "id" | "instance_id" | "solved" | "imported_at"
> & {
  task_title: string | null; // getTaskSummary's line, from the backend; null if there is none
  step_count: number;
};

// One run of the nebius dataset, as the import popup lists it.
export type DatasetRun = Pick<
  RunSummary,
  "instance_id" | "task_title" | "solved"
> & {
  row: number; // the dataset row, counted from 0
  run_id: number | null; // the stored run if this row was imported, else null
};

export interface DatasetPage {
  total: number; // how many runs the dataset has
  runs: DatasetRun[];
}

// What happened to one uploaded file: either its run was imported, with the new run's id, or
// it wasn't, and error says why. retry: the database couldn't be reached, so sending the file
// again may work. The backend also sends the file's name, which the popup doesn't need.
export type UploadResult =
  | { id: number; error: null; retry: false }
  | { id: null; error: string; retry: boolean };

// The most files one upload request may hold. Keep in sync with MAX_UPLOAD_FILES in
// backend/main.py.
export const MAX_UPLOAD_FILES = 20;

// The backend answered with an error (STATUS below names the ones the frontend tells apart).
// A backend that can't be reached throws a TypeError instead.
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Request failed with status ${status}`);
    this.status = status;
  }
}

// The status codes the frontend tells apart, as backend/main.py sends them.
const STATUS = {
  notFound: 404, // no run with this id
  invalid: 422, // an id the backend doesn't accept, such as one too large
  huggingFace: 502, // Hugging Face couldn't be reached or sent something unexpected
} as const;

function hasStatus(error: unknown, ...statuses: number[]): boolean {
  return error instanceof ApiError && statuses.includes(error.status);
}

// The backend has no run with the asked id: it doesn't exist, or isn't a valid id.
export function isMissingRun(error: unknown): boolean {
  return hasStatus(error, STATUS.notFound, STATUS.invalid);
}

// The backend works, but Hugging Face didn't send what it needed.
export function isHuggingFaceError(error: unknown): boolean {
  return hasStatus(error, STATUS.huggingFace);
}

const API_URL = import.meta.env.DEV
  ? "http://localhost:8000"
  : `https://be.${window.location.hostname}`;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, options);
  if (!response.ok) throw new ApiError(response.status);
  return (await response.json()) as T;
}

export async function importNebiusRun(row: number): Promise<number> {
  const result = await request<{ id: number }>(
    `/api/runs/import/nebius/${row}`,
    { method: "POST" },
  );
  return result.id;
}

// Newest first. An empty list means nothing has been imported yet.
export function listRuns(): Promise<RunSummary[]> {
  return request<RunSummary[]>("/api/runs");
}

export function getRun(id: number): Promise<Run> {
  return request<Run>(`/api/runs/${id}`);
}

// One page of the dataset's runs, from row `offset` on.
export function listDatasetRuns(
  offset: number,
  limit: number,
): Promise<DatasetPage> {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
  });
  return request<DatasetPage>(`/api/datasets/nebius/runs?${params}`);
}

// Up to MAX_UPLOAD_FILES run files in one request, with one result per file, in their order.
export function importRunFiles(files: File[]): Promise<UploadResult[]> {
  const body = new FormData();
  for (const file of files) body.append("files", file);
  return request<UploadResult[]>("/api/runs/import/files", {
    method: "POST",
    body,
  });
}
