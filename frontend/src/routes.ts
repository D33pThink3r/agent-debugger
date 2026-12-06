import { generatePath, matchPath } from "react-router";

export const ROUTES = {
  home: "/",
  runs: "/runs",
  run: "/runs/:runId",
  graph: "/runs/:runId/graph",
  // The poster's QR code opens it as /login#key=<the demo login key>.
  login: "/login",
} as const;

// A run's two pages: the run screen and the graph page.
export type RunRoute = "run" | "graph";
const RUN_ROUTES: readonly RunRoute[] = ["run", "graph"];

export function runRoutePath(route: RunRoute, id: number): string {
  return generatePath(ROUTES[route], { runId: String(id) });
}

export function runPath(id: number): string {
  return runRoutePath("run", id);
}

// Which of a run's pages this address shows, for a valid run id.
export function matchRunRoute(pathname: string): RunRoute | null {
  for (const route of RUN_ROUTES) {
    const match = matchPath(ROUTES[route], pathname);
    if (match !== null && parseRunId(match.params.runId) !== null) return route;
  }
  return null;
}

// The centre AEN's index, in the address of the run screen and the graph page, so switching
// between them, a reload or a shared link opens on the same step. 0 is the task.
export const STEP_PARAM = "step";

// Digits without a leading zero, as for a run id, but 0 is the task.
const STEP = /^(0|[1-9]\d*)$/;

// Anything that isn't one of the run's AENs opens on the task.
export function readStep(value: string | null, total: number): number {
  if (value === null || !STEP.test(value)) return 0;
  const step = Number(value);
  return step < total ? step : 0;
}

export function writeStep(params: URLSearchParams, step: number) {
  const next = new URLSearchParams(params);
  next.set(STEP_PARAM, String(step));
  return next;
}

export function withStep(path: string, step: number): string {
  return `${path}?${writeStep(new URLSearchParams(), step)}`;
}

// A run id as people write it: digits without a leading zero. Number() alone would also
// read "0x10" or "1e1" as a run.
const RUN_ID = /^[1-9]\d*$/;

export function parseRunId(param: string | undefined): number | null {
  return param !== undefined && RUN_ID.test(param) ? Number(param) : null;
}
