import type { Run, Step } from "./api";

// The task the agent was given, shown as the first AEN. It is not a step (#35).
export interface TaskAen {
  kind: "user_input";
  text: string;
}

// An AEN is either the task or a step.
export type Aen = TaskAen | Step;

// Every kind an AEN can have.
export type AenKind = Aen["kind"];

// The task first, then the steps.
export function getAens(run: Run): Aen[] {
  const task: TaskAen = { kind: "user_input", text: run.task };
  return [task, ...run.steps];
}

// Whether an AEN is the task rather than a step.
export function isTask(aen: Aen): aen is TaskAen {
  return aen.kind === "user_input";
}

// The heading of an AEN. Positions start at 0, and people count from 1.
export function getAenTitle(aen: Aen): string {
  if (isTask(aen)) return "Task";
  return `Step ${aen.position + 1}`;
}

// One line to recognise the task at a glance: the first line of the issue after "ISSUE:",
// or the first line of the whole text when there is no such marker.
// Keep in sync with get_task_title in backend/parse.py: the run library shows that line as
// the task's title, and both pages must show the same one.
export function getTaskSummary(text: string): string {
  const lines = text.split("\n").map((line) => line.trim());
  const marker = lines.findIndex((line) => line === "ISSUE:");
  // Without a marker findIndex returns -1, so the search starts at line 0.
  const summary = lines.slice(marker + 1).find((line) => line !== "");
  return summary ?? "";
}
