import type { Analysis, Phase, RunAnalysis, RunPhases } from "./api";
import type { LoginState } from "./loginStore";
import { PHASE_KIND_LABELS } from "./clusters";
import { plural } from "./text";

// What the analysis panel shows in place of the analysis, for each state of the analysis.
export type AnalysisView =
  | { kind: "loading"; text: "Loading analysis …" }
  | { kind: "no-reference"; text: "No reference fix, so no analysis" }
  | { kind: "logged-out"; text: "Log in to analyse this run" }
  // text explains phases first when the run has none yet; null otherwise
  | { kind: "ready"; text: string | null }
  | { kind: "running"; text: string }
  | { kind: "failed"; text: string }
  | {
      kind: "done";
      analysis: Analysis;
      status: string | null;
      failed: boolean;
      running: boolean;
    };

// Everything the analysis panel knows when it decides what to show.
export interface AnalysisInput {
  analysis: RunAnalysis | null; // the last GET or POST answer, null before the first one
  phases: RunPhases | null; // the last GET or POST phases answer, null before the first one
  noReference: boolean; // the analysis GET answered 404: no reference fix
  requestError: string | null; // a request failed: a plain-language reason
  login: LoginState;
  chained: boolean; // the person pressed Analyse run with no phases: phases first, then the analysis
  starting: boolean; // the analysis POST was sent and its answer hasn't come back yet
  now: number; // Date.now(), for the elapsed time
}

export const NEEDS_PHASES_TEXT =
  "This run has no phases yet. Analyse run finds the phases first, then analyses the run.";

// "m:ss" for a time in milliseconds. A negative time counts as 0.
export function formatElapsed(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

// The time since the analysis started, or 0:00 when the start is not known.
export function elapsedSince(startedAt: string | null, now: number): string {
  if (startedAt === null) return "0:00";
  return formatElapsed(now - Date.parse(startedAt));
}

// Whether the run has phases stored, whatever the phase search does now.
export function hasPhases(phases: RunPhases | null): boolean {
  return phases?.phases != null;
}

// The progress of a running analysis, with the given start of the line ("Analysing" or
// "Analysing again"). Once claims are written, it counts them.
function analysingLine(
  answer: RunAnalysis,
  start: string,
  now: number,
): string {
  const line = `${start} … ${elapsedSince(answer.started_at, now)}`;
  if (answer.answer_state === "writing") {
    return `${line} · ${plural(answer.progress, "claim")} written`;
  }
  return line;
}

// The two parts of Analyse run with no phases. "Process", not "Step": a step is one thing the
// agent did (GLOSSARY.md), and the panel's step buttons use that word.
const PROCESS_1 = "Process 1 of 2: finding phases";
const PROCESS_2 = "Process 2 of 2: analysing";

// The progress of the phase search that runs before the analysis.
function phasesLine(phases: RunPhases): string {
  if (phases.answer_state === "writing") {
    return `${PROCESS_1} … step ${phases.progress} of ${phases.step_count}`;
  }
  return `${PROCESS_1} … the AI is reading the run`;
}

// Decides what the analysis panel shows. The rules are checked in order.
export function getAnalysisView(input: AnalysisInput): AnalysisView {
  const {
    analysis,
    phases,
    noReference,
    requestError,
    login,
    chained,
    starting,
    now,
  } = input;

  // The run has no reference fix, so there is nothing to analyse.
  if (noReference) {
    return {
      kind: "no-reference",
      text: "No reference fix, so no analysis",
    };
  }

  // An analysis is stored: show it. A rerun or a failed rerun adds a line.
  if (analysis?.analysis != null) {
    const stored = analysis.analysis;
    if (requestError !== null) {
      return {
        kind: "done",
        analysis: stored,
        status: requestError,
        failed: true,
        running: false,
      };
    }
    // The POST was sent, so a rerun starts even before its answer shows it running.
    if (starting && analysis.status !== "running") {
      return {
        kind: "done",
        analysis: stored,
        status: "Analysing again …",
        failed: false,
        running: true,
      };
    }
    if (analysis.status === "running") {
      return {
        kind: "done",
        analysis: stored,
        status: analysingLine(analysis, "Analysing again", now),
        failed: false,
        running: true,
      };
    }
    if (analysis.status === "failed") {
      return {
        kind: "done",
        analysis: stored,
        status: `Analysing again failed: ${analysis.error ?? "no reason given"}`,
        failed: true,
        running: false,
      };
    }
    return {
      kind: "done",
      analysis: stored,
      status: null,
      failed: false,
      running: false,
    };
  }

  // No analysis stored, and the request failed.
  if (requestError !== null) return { kind: "failed", text: requestError };

  // No answer yet, the login is still being checked, or the phases are not known yet.
  if (
    analysis === null ||
    (login === "checking" && analysis.status === null) ||
    (phases === null && analysis.status === null)
  ) {
    return { kind: "loading", text: "Loading analysis …" };
  }

  // An analysis runs for this run.
  if (analysis.status === "running") {
    return {
      kind: "running",
      text: analysingLine(analysis, chained ? PROCESS_2 : "Analysing", now),
    };
  }

  // The POST was sent and its answer hasn't come back yet.
  if (starting) {
    return {
      kind: "running",
      text: chained ? `${PROCESS_2} …` : "Analysing …",
    };
  }

  // The person pressed Analyse run with no phases yet, so the phases come first.
  if (chained && !hasPhases(phases)) {
    if (phases?.status === "failed") {
      return {
        kind: "failed",
        text: `Finding phases failed: ${phases.error ?? "no reason given"}`,
      };
    }
    if (phases?.status === "running") {
      return { kind: "running", text: phasesLine(phases) };
    }
    return { kind: "running", text: `${PROCESS_1} …` };
  }

  // Nothing stored, and the person is logged out: logging in is needed to start one. This
  // comes before a failure, since Try again can't start an analysis without a login.
  if (login === "logged-out") {
    return { kind: "logged-out", text: "Log in to analyse this run" };
  }

  // The last analysis failed and none is stored.
  if (analysis.status === "failed") {
    return { kind: "failed", text: analysis.error ?? "The analysis failed" };
  }

  // Ready to start. The button needs phases, so the text says they come first when there are none.
  return {
    kind: "ready",
    text: hasPhases(phases) ? null : NEEDS_PHASES_TEXT,
  };
}

// Whether an analysis runs for this run, according to the last answer.
export function isAnalysisRunning(answer: RunAnalysis | null): boolean {
  return answer?.status === "running";
}

// Where the off-track steps sit in the phases: the link text for the panel.
export interface OffTrack {
  firstStep: number;
  label: string; // e.g. "Phase 4 · Verify · steps 15–16", or only the steps when no phase matches
  concern: string | null; // the matched phase's concern, trimmed; null when none or no phase matches
}

// The phase the analysis points at, found by its first and last step. Null for a solved run.
export function getOffTrack(
  analysis: Analysis,
  phases: Phase[] | null,
): OffTrack | null {
  if (analysis.off_track_steps === null) return null;
  const [first, last] = analysis.off_track_steps;
  const stepsText = first === last ? `step ${first}` : `steps ${first}–${last}`;

  const index =
    phases?.findIndex(
      (phase) => phase.first_step === first && phase.last_step === last,
    ) ?? -1;
  if (phases === null || index === -1) {
    return { firstStep: first, label: stepsText, concern: null };
  }
  const phase = phases[index];
  return {
    firstStep: first,
    label: `Phase ${index + 1} · ${PHASE_KIND_LABELS[phase.kind]} · ${stepsText}`,
    // Whitespace only counts as no concern, as clusters.ts treats it.
    concern: phase.concern?.trim() || null,
  };
}
