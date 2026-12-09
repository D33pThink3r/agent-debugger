import type { RunPhases } from "./api";
import type { LoginState } from "./loginStore";
import { NO_PHASES_YET } from "./text";

// What the graph page shows in place of the clusters, for each state of the phases.
export type PhasesView =
  | { kind: "loading"; text: "Loading phases …" }
  | { kind: "logged-out"; text: "Log in to find phases" }
  // Logged in, no phases, and the visitor hasn't said "Find phases" yet (#64): the page asks.
  | { kind: "unstarted"; text: typeof NO_PHASES_YET }
  | { kind: "starting"; text: "Finding phases …" }
  | { kind: "waiting"; text: string }
  | {
      kind: "stopped";
      text: "Stopped waiting. The phases are still being found.";
    }
  | { kind: "failed"; text: string }
  | { kind: "done"; status: string | null };

// The note in the history entry that the run screen's "Graph" button sends once the visitor
// said "Find phases" there, so the graph page starts the search without asking again (#64).
export const FIND_PHASES_STATE = { findPhases: true } as const;

export function hasFindPhasesNote(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    "findPhases" in state &&
    state.findPhases === true
  );
}

// Whether the answer says the run has no phases and no search is running or failed: the case
// in which opening the graph page asks before a search (#64).
export function hasNoPhasesYet(answer: RunPhases | null): boolean {
  return answer !== null && answer.phases == null && answer.status === null;
}

// Everything the graph page knows about the phases when it decides what to show.
export interface PhasesInput {
  answer: RunPhases | null; // the last GET or POST answer, null before the first one
  requestError: string | null; // the request itself failed: a plain-language reason
  login: LoginState;
  stopped: boolean; // the person pressed Cancel while waiting
  // The visitor said "Find phases" (#64): a search costs a minute or more of the AI model, so
  // it never starts by itself.
  confirmed: boolean;
}

// The progress of a running search, with the given start of the line ("Finding phases" or
// "Finding phases again").
function progressLine(answer: RunPhases, start: string): string {
  if (answer.answer_state === "writing") {
    return `${start} … step ${answer.progress} of ${answer.step_count}`;
  }
  return `${start} … the AI is reading the run`;
}

// The progress text of a running search that has no phases yet.
export function getProgressText(answer: RunPhases): string {
  return progressLine(answer, "Finding phases");
}

// Decides what the graph page shows for the phases. The rules are checked in order.
export function getPhasesView(input: PhasesInput): PhasesView {
  const { answer, requestError, login, stopped, confirmed } = input;

  // Phases are stored: show them. A search that runs again or fails again adds a line.
  if (answer?.phases != null) {
    if (requestError !== null) return { kind: "done", status: requestError };
    if (answer.status === "running" && !stopped) {
      return {
        kind: "done",
        status: progressLine(answer, "Finding phases again"),
      };
    }
    if (answer.status === "failed") {
      return {
        kind: "done",
        status: `Finding phases again failed: ${answer.error ?? "no reason given"}`,
      };
    }
    return { kind: "done", status: null };
  }

  // No phases, and the request failed.
  if (requestError !== null) return { kind: "failed", text: requestError };

  // No answer yet, or the login is still being checked.
  if (answer === null || (login === "checking" && answer.status === null)) {
    return { kind: "loading", text: "Loading phases …" };
  }

  // No search has run and no phases are stored.
  if (answer.status === null) {
    if (login === "logged-out")
      return { kind: "logged-out", text: "Log in to find phases" };
    if (!confirmed) return { kind: "unstarted", text: NO_PHASES_YET };
    return { kind: "starting", text: "Finding phases …" };
  }

  // A search runs and there are no phases yet.
  if (answer.status === "running") {
    if (stopped) {
      return {
        kind: "stopped",
        text: "Stopped waiting. The phases are still being found.",
      };
    }
    return { kind: "waiting", text: getProgressText(answer) };
  }

  // The search failed and there are no phases.
  if (answer.status === "failed") {
    return { kind: "failed", text: answer.error ?? "Finding phases failed" };
  }

  // The search says done, but holds no phases. This shouldn't happen.
  return { kind: "failed", text: "No phases were found" };
}

// Whether the page should start a search now. Logged out must never start one, because that
// would send a request to Swiss AI, and nor may a visitor who hasn't said "Find phases" (#64).
export function shouldStartSearch(
  input: PhasesInput,
  alreadyStarted: boolean,
): boolean {
  const { answer, requestError, login, confirmed } = input;
  return (
    answer !== null &&
    answer.status === null &&
    requestError === null &&
    login === "logged-in" &&
    confirmed &&
    !alreadyStarted
  );
}

// Whether a phase search runs for this run, according to the last answer.
export function isSearchRunning(answer: RunPhases | null): boolean {
  return answer?.status === "running";
}
