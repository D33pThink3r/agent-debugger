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
  return getStepTitle(aen.position);
}

// A step's title by its position (from 0), as people count: "Step 1" first.
export function getStepTitle(position: number): string {
  return `Step ${stepNumber(position)}`;
}

// The task occupies AEN 0, so the displayed step number is also its AEN index.
export function stepNumber(position: number): number {
  return position + 1;
}

// A step in one line, to recognise it at a glance: a command's first line, or the first
// line of the text for a step without a command. A centre card shows it for a command (and
// any kind without its own summary), and the comparison (#20) shows it on every card.
export function getStepSummary(step: Step): string {
  return (step.command ?? step.text).trim().split("\n")[0];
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
