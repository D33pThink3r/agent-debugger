export type StepKind = "edit" | "function_call" | "command" | "message";

export type StepResult = "success" | "error" | "unknown";

export interface Step {
  position: number;
  kind: StepKind;
  text: string;
  command: string | null;
  output: string | null;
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
  imported_at: string;
  steps: Step[];
}

// One row of the run library: a run without its task text and steps.
export interface RunSummary {
  id: number;
  instance_id: string;
  task_title: string | null; // the issue's first line; null if the task has no "ISSUE:" line
  model_name: string;
  solved: boolean;
  imported_at: string; // ISO 8601 with time zone
  step_count: number;
}

const API_URL = import.meta.env.DEV
  ? "http://localhost:8000"
  : `https://be.${window.location.hostname}`;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, options);
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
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
