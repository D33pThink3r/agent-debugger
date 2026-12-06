import type { Run, Step } from "./api";

// The task is shown as the first AEN, but it is not a step.
export interface TaskAen {
  kind: "user_input";
  text: string;
}

export type Aen = TaskAen | Step;

export type AenKind = Aen["kind"];

export function getAens(run: Run): Aen[] {
  const task: TaskAen = { kind: "user_input", text: run.task };
  return [task, ...run.steps];
}

export function isTask(aen: Aen): aen is TaskAen {
  return aen.kind === "user_input";
}

export function getAenTitle(aen: Aen): string {
  if (isTask(aen)) return "Task";
  return `Step ${aen.position + 1}`;
}

// The first line after "ISSUE:", or of the whole text without that marker.
// Keep in sync with get_task_title in backend/parse.py, so both pages show the same title.
export function getTaskSummary(text: string): string {
  const lines = text.split("\n").map((line) => line.trim());
  const marker = lines.findIndex((line) => line === "ISSUE:");
  // Without a marker, -1 + 1 starts the search at line 0.
  const summary = lines.slice(marker + 1).find((line) => line !== "");
  return summary ?? "";
}
