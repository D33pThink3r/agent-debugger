import { generatePath, matchPath } from "react-router";
import { RUN_LETTERS, RUN_SIDES, type RunSide } from "./comparison";

export const ROUTES = {
  home: "/",
  runs: "/runs",
  run: "/runs/:runId",
  graph: "/runs/:runId/graph",
  // Two runs side by side (#20), A then B, so the address can be reloaded and shared. While
  // they are being chosen, it holds the runs chosen so far: none, or only Run A.
  compare: "/compare/:runA?/:runB?",
  // The same two runs lined up by their phases: the comparison's second view, as the graph is
  // the run's second page. Only with both runs, since phases are compared in pairs.
  comparePhases: "/compare/:runA/:runB/phases",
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

// Which of a run's pages this address shows, and its run, for a valid run id.
function matchRunPage(
  pathname: string,
): { route: RunRoute; id: number } | null {
  for (const route of RUN_ROUTES) {
    const id = parseRunId(matchPath(ROUTES[route], pathname)?.params.runId);
    if (id !== null) return { route, id };
  }
  return null;
}

// Which of a run's pages this address shows, for a valid run id.
export function matchRunRoute(pathname: string): RunRoute | null {
  return matchRunPage(pathname)?.route ?? null;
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

// The comparison of the runs chosen so far, in order: Run A, then Run B.
export function comparePath(...runs: [] | [number] | [number, number]): string {
  const [runA, runB] = runs.map(String);
  return generatePath(ROUTES.compare, { runA, runB });
}

// A comparison's two views: its steps side by side (the default, /compare/A/B) and its phases
// (/compare/A/B/phases), like a run's run screen and graph page.
export type CompareView = "steps" | "phases";

// The comparison of these runs in this view. The phases view needs both runs, so with fewer
// it is the comparison still being chosen, as comparePath gives it.
export function compareViewPath(
  view: CompareView,
  ...runs: [] | [number] | [number, number]
): string {
  if (view === "phases" && runs.length === 2) {
    const [runA, runB] = runs.map(String);
    return generatePath(ROUTES.comparePhases, { runA, runB });
  }
  return comparePath(...runs);
}

// The comparison's steps view at one run's step, as choosing a phase opens it (#63): the run's
// side as its letter and the step's number from 1, as the phase cards show it, so a reload or
// a shared link lands on the same row, as ?step= does on a run's page.
export const COMPARE_RUN_PARAM = "run";

export function compareStepPath(
  runA: number,
  runB: number,
  side: RunSide,
  step: number,
): string {
  const params = new URLSearchParams({
    [COMPARE_RUN_PARAM]: RUN_LETTERS[side],
    [STEP_PARAM]: String(step),
  });
  return `${comparePath(runA, runB)}?${params}`;
}

// The run and step a steps view's address asks for, or null without a valid pair: a side's
// letter and a step number from 1.
export function readCompareStep(
  params: URLSearchParams,
): { side: RunSide; step: number } | null {
  const letter = params.get(COMPARE_RUN_PARAM);
  const side = RUN_SIDES.find((s) => RUN_LETTERS[s] === letter);
  const step = params.get(STEP_PARAM);
  if (side === undefined || step === null || !RUN_ID.test(step)) return null;
  return { side, step: Number(step) };
}

// Which comparison view this address shows, with its route's params, or null if it isn't a
// comparison. The phases route is tried first: the steps route's ids are optional, but it
// never takes a third part, so the two can't both match.
function matchComparison(
  pathname: string,
): { view: CompareView; params: { runA?: string; runB?: string } } | null {
  const phases = matchPath(ROUTES.comparePhases, pathname);
  if (phases) return { view: "phases", params: phases.params };
  const steps = matchPath(ROUTES.compare, pathname);
  return steps ? { view: "steps", params: steps.params } : null;
}

// The comparison view this address shows: "steps" for any other page too.
export function matchCompareView(pathname: string): CompareView {
  return matchComparison(pathname)?.view ?? "steps";
}

// A run id as people write it: digits without a leading zero. Number() alone would also
// read "0x10" or "1e1" as a run.
const RUN_ID = /^[1-9]\d*$/;

export function parseRunId(param: string | undefined): number | null {
  return param !== undefined && RUN_ID.test(param) ? Number(param) : null;
}

// Every id parsed, or null if any is broken.
export function parseRunIds(params: (string | undefined)[]): number[] | null {
  const ids = params.map(parseRunId);
  return ids.every((id) => id !== null) ? ids : null;
}

// The runs a comparison's address holds, A first: none, Run A, or both. Null if an id is
// broken.
export function getChosenRuns(params: {
  runA?: string;
  runB?: string;
}): number[] | null {
  const { runA, runB } = params;
  return parseRunIds([runA, runB].filter((id) => id !== undefined));
}

// The runs a page shows, for the run sidebar: the run of a run's page (the run screen or
// the graph page), or a comparison's runs chosen so far (A first; none while its dropdowns
// are empty). Null for any other page, or an address with a broken id.
export function getPageRuns(
  pathname: string,
): { runs: number[]; comparison: boolean } | null {
  const runPage = matchRunPage(pathname);
  if (runPage !== null) return { runs: [runPage.id], comparison: false };
  const compare = matchComparison(pathname);
  const runs = compare && getChosenRuns(compare.params);
  return runs ? { runs, comparison: true } : null;
}
